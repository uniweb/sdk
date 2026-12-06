/**
 * A change of an entry as the agent asks for it, planned into the item ops `writeItems` takes: the
 * fields it sets and the items it adds, removes and moves, each checked against the type and
 * against the entry as it is, before anything is written. No React.
 *
 * A change names an item by its id, as an entry's text shows it (`# item 10`), and a section by its
 * name as the text sets it out: `brief`, `body.intro` for a section within a group, and under an
 * item, a section its items hold.
 */
import { ITEM, OP, READ, REFERENCE } from './engine.js'
import { checkRules, draftContext, placeItem, takes, undrafted, valueOf } from './drafts.js'
import { asWritten } from './items.js'
import { inLanguage, isLanguageMap } from './languages.js'
import { drafted, isObject, join, kindOf } from './shape.js'

/** What each kind of change takes beside its `op`. */
const TAKES = {
  set: ['item', 'section', 'under', 'fields'],
  add: ['section', 'under', 'after', 'fields'],
  remove: ['item'],
  move: ['item', 'under', 'after'],
}

const DOES = { set: 'sets', remove: 'removes', move: 'moves' }

/**
 * The ops that make a list of changes, in their order, for one `writeItems`: all of them are made,
 * or none is.
 *
 * - `{ op: 'set', item, fields }`, or `{ op: 'set', section, under?, fields }` for a section that
 *   holds one item: the fields named are written, and the rest kept; `null` clears a field, and a
 *   section the item holds is set by its name as an object, made where it has no item yet, and
 *   removed by `null`. A translated field is written in `language`, its other languages kept.
 * - `{ op: 'add', section, under?, after?, fields }`: a new item of a list, written as a draft
 *   writes it, with the items under it.
 * - `{ op: 'remove', item }`: the item, and the items under it, deepest first.
 * - `{ op: 'move', item, under?, after? }`: the item to another place, `under` another item or at
 *   the top (`null`), `after` an item of its list, or `first` or `last`.
 *
 * Each op of `update`, `delete` or `move` is guarded by the item's token, so a call changes an
 * item once: two sets of an item are one update, and an item is never also moved or removed, nor
 * an item moved or removed that another change places an item after.
 *
 * @param {{ sections: object[] }} definition - `readDefinition`'s answer
 * @param {object} read - the entry as the engine reads it, in the page's languages
 * @param {*} changes - as the agent wrote them
 * @param {object} [options]
 * @param {string|null} [options.language] - the language a translated field is written in
 * @param {import('./handles.js').Handles|null} [options.handles] - for a reference named by a handle
 * @param {Map<string, object>|null} [options.files] - the files the member attached, for a file field
 *   that names one, which the op's data holds until `uploadAttached` puts its address in its place
 * @returns {Promise<{ ops: object[], problems: string[] }>} no ops where there is a problem
 */
export async function planChanges(definition, read, changes, { language = null, handles = null, files = null } = {}) {
  const ctx = await draftContext(definition, { language, handles, files })
  if (!Array.isArray(changes) || !changes.length) {
    ctx.problems.push(`changes: ${Array.isArray(changes) ? 'names no change' : `is ${kindOf(changes)}, where a list of changes is expected`}`)
    return { ops: [], problems: ctx.problems }
  }
  const plan = new Plan(definition, read, ctx)
  changes.forEach((change, i) => plan.change(change, `changes[${i}]`))
  plan.check()
  return { ops: ctx.problems.length ? [] : plan.ops(), problems: ctx.problems }
}

class Plan {
  constructor(definition, read, ctx) {
    this.ctx = ctx
    this.shape = ctx.shape
    const sections = new Map((definition?.sections ?? []).map((section) => [section.id, section]))
    /** The entry's items by id, each `{ id, section, parent, data }`. */
    this.items = new Map()
    for (const item of read?.[READ.hydrated]?.[READ.items] ?? []) {
      const section = sections.get(item?.[ITEM.section])
      if (!section || !Number.isInteger(item[ITEM.id])) continue
      this.items.set(item[ITEM.id], { id: item[ITEM.id], section, parent: item[ITEM.parent] ?? null, data: isObject(item[OP.data]) ? item[OP.data] : {} })
    }
    /** Each item a change sets, removes or moves: `{ how, by }`, `by` the first change that did. */
    this.touched = new Map()
    /** Each item a change places an item under, and each it places one after, by the change. */
    this.parents = new Map()
    this.anchors = new Map()
    /** Each item set: the data written, what it holds then, and its fields found wrong. */
    this.updates = new Map()
    /** Each single section's item a change makes, by section and parent. */
    this.made = new Map()
    this.removed = new Set()
    /** Each item moved, and the item it is under then. */
    this.moved = new Map()
    this.steps = []
    this.by = ''
  }

  problem(words) {
    this.ctx.problems.push(words)
  }

  change(change, where) {
    if (!isObject(change)) return this.problem(`${where}: is ${kindOf(change)}, where a change is expected`)
    const takes = TAKES[change.op]
    if (!takes) return this.problem(`${where}.op: must be one of ${Object.keys(TAKES).map((op) => JSON.stringify(op)).join(', ')}`)
    const extra = Object.keys(change).filter((key) => key !== 'op' && !takes.includes(key) && change[key] !== undefined)
    if (extra.length) return this.problem(`${where}: a ${change.op} takes ${takes.join(', ')}, not ${extra.join(', ')}`)
    this.by = where
    if (change.op === 'set') this.set(change, where)
    else if (change.op === 'add') this.add(change, where)
    else if (change.op === 'remove') this.remove(change, where)
    else this.move(change, where)
  }

  set(change, where) {
    const at = `${where}.fields`
    if (!isObject(change.fields)) return this.problem(`${at}: is ${kindOf(change.fields)}, where an object of what to set is expected`)
    if (!Object.keys(change.fields).length) return this.problem(`${at}: names nothing to set`)
    if (change.item !== undefined) {
      if (change.section !== undefined || change.under !== undefined) return this.problem(`${where}: names the item it sets, so it names no section or under`)
      const item = this.existing(change.item, `${where}.item`)
      if (item) this.setItem(item, change.fields, at)
      return
    }
    if (change.section === undefined) return this.problem(`${where}: names what it sets: an item by its id, or a section that holds one item`)
    const parent = this.parentAt(change.under, `${where}.under`)
    if (parent === false) return
    const section = this.sectionAt(change.section, parent, `${where}.section`)
    if (section) this.setSection(section, change.fields, at, parent)
  }

  add(change, where) {
    if (change.section === undefined) return this.problem(`${where}: names the list it adds to, by its section`)
    const parent = this.parentAt(change.under, `${where}.under`)
    if (parent === false) return
    const section = this.sectionAt(change.section, parent, `${where}.section`)
    if (!section) return
    if (section.kind !== 'multi') {
      return this.problem(`${where}.section: ${section.name} ${section.kind === 'binder' ? 'is a group of sections: add to one of them' : 'holds one item: set it'}`)
    }
    if (!isObject(change.fields)) return this.problem(`${where}.fields: is ${kindOf(change.fields)}, where an object of the new item's fields is expected`)
    const position = this.position(change.after, section, parent, `${where}.after`)
    if (position === false) return
    const step = this.create(section, change.fields, `${where}.fields`, parent)
    if (step && position) step.position = position
  }

  remove(change, where) {
    const item = this.existing(change.item, `${where}.item`)
    if (item) this.removeItem(item)
  }

  move(change, where) {
    const item = this.existing(change.item, `${where}.item`)
    if (!item) return
    if (change.under === undefined && change.after === undefined) return this.problem(`${where}: names where the item goes: after, under, or both`)
    let parent = this.parentOf(item.id)
    if (change.under !== undefined) {
      parent = this.parentAt(change.under, `${where}.under`)
      if (parent === false) return
      if (!this.sectionsAt(parent).has(item.section.id)) {
        return this.problem(`${where}.under: ${parent == null ? 'the top of the entry' : `item ${parent}`} holds no ${item.section.name}`)
      }
      if (parent != null && this.isWithin(parent, item.id)) {
        return this.problem(`${where}.under: item ${parent} is ${parent === item.id ? 'the item itself' : `under item ${item.id}`}`)
      }
    }
    const position = this.position(change.after ?? 'last', item.section, parent, `${where}.after`, item.id)
    if (position === false || !this.touch(item.id, 'move')) return
    this.moved.set(item.id, parent)
    const step = { kind: 'move', id: item.id, position }
    if (change.under !== undefined) step.parent = parent
    this.steps.push(step)
  }

  /** A section set as a whole: a group's sections each, or the item a single section holds. */
  setSection(section, value, where, parent) {
    if (section.kind === 'multi') return this.problem(`${where}: is ${section.name}, a list: set an item of it by its id, or add one`)
    if (section.kind === 'binder') {
      if (!isObject(value)) return this.problem(`${where}: is ${kindOf(value)}, where an object of the sections ${section.name} holds is expected`)
      const keys = this.shape.keysOf(section)
      for (const [key, given] of Object.entries(value)) {
        const target = keys.get(key)
        if (target?.section) this.setSection(target.section, given, join(where, key), parent)
        else this.problem(`${join(where, key)}: is no section of ${section.name}; it holds ${[...keys.keys()].join(', ')}`)
      }
      return
    }
    const item = [...this.items.values()].find((each) => each.section.id === section.id && this.parentOf(each.id) === parent && !this.removed.has(each.id))
    if (value === null) return item ? this.removeItem(item) : undefined
    if (!isObject(value)) return this.problem(`${where}: is ${kindOf(value)}, where an object of its fields is expected`)
    if (item) this.setItem(item, value, where)
    else this.create(section, value, where, parent)
  }

  /** An item's fields written, and the single sections it holds set. */
  setItem(item, fields, where) {
    const keys = this.shape.keysOf(item.section)
    for (const [key, given] of Object.entries(fields)) {
      const at = join(where, key)
      const target = keys.get(key)
      if (!target) this.problem(`${at}: is not a field of ${item.section.name}; it takes ${takes(keys)}`)
      else if (target.field) this.setField(item, target.field, given, at, where)
      else if (target.self || target.section.kind === 'multi') this.problem(`${at}: is ${target.section.name}, a list: add, remove or move its items one by one`)
      else if (this.useParent(item.id, at)) this.setSection(target.section, given, at, item.id)
    }
  }

  setField(item, field, given, at, where) {
    if (!drafted(field)) return this.problem(`${at}: ${undrafted(field)}`)
    const update = this.update(item, where)
    if (!update) return
    if (given === null || (field.multi && Array.isArray(given) && !given.length)) {
      if (field.required) {
        update.bad.add(field.key)
        return this.problem(`${at}: is required, so it is never cleared`)
      }
      update.data[field.key] = null
      delete update.given[field.key]
      return
    }
    const before = this.ctx.problems.length
    const stored = valueOf(field, given, at, this.ctx)
    if (this.ctx.problems.length > before || stored === undefined) {
      update.bad.add(field.key)
      return
    }
    update.data[field.key] = stored
    update.given[field.key] = stored
  }

  /** The update of an item, made the first time a change sets one of its fields. */
  update(item, where) {
    if (!this.touch(item.id, 'set')) return null
    let update = this.updates.get(item.id)
    if (!update) {
      update = { data: {}, given: givenOf(item, this.ctx.language), bad: new Set(), where }
      this.updates.set(item.id, update)
      this.steps.push({ kind: 'update', id: item.id })
    }
    return update
  }

  /** A new item, with the items under it: the step of its own create, or `null`. */
  create(section, value, where, parent) {
    if (section.kind === 'single') {
      const key = `${section.id}:${parent ?? ''}`
      const made = this.made.get(key)
      if (made) {
        this.problem(`${where}: makes ${section.name}, as ${made} does; make it once`)
        return null
      }
      this.made.set(key, this.by)
    }
    const before = this.ctx.items.length
    placeItem(section, value, where, parent, this.ctx)
    const records = this.ctx.items.slice(before)
    const steps = records.map((record) => ({ kind: 'create', record }))
    this.steps.push(...steps)
    return steps[0] ?? null
  }

  removeItem(item) {
    const doomed = [...this.under(item.id), item.id]
    if (!doomed.every((id) => this.mayTouch(id, 'remove'))) return
    for (const id of doomed) {
      this.touched.set(id, { how: 'remove', by: this.by })
      this.removed.add(id)
      this.steps.push({ kind: 'delete', id })
    }
  }

  /** The items under an item, each after those under it. */
  under(id) {
    const out = []
    for (const item of this.items.values()) {
      if (item.id !== id && this.parentOf(item.id) === id && !this.removed.has(item.id)) out.push(...this.under(item.id), item.id)
    }
    return out
  }

  /** An item the entry holds, by the id a change names it by, or `null`. */
  existing(id, where) {
    const item = Number.isInteger(id) ? this.items.get(id) : undefined
    if (item) return item
    this.problem(`${where}: ${Number.isInteger(id) ? `the entry has no item ${id}` : `is ${kindOf(id)}, where an item's id is expected, the number the entry's text shows as "# item 10"`}`)
    return null
  }

  /** The item a change names as `under`: `null` for the top, and `false` where there is none. */
  parentAt(under, where) {
    if (under == null) return null
    const item = this.existing(under, where)
    return item && this.useParent(item.id, where) ? item.id : false
  }

  /** A section by its name where a change names it: at the top, or under an item, through the groups on the way. */
  sectionAt(name, parent, where) {
    if (typeof name !== 'string' || !name) {
      this.problem(`${where}: is ${kindOf(name)}, where a section's name is expected`)
      return null
    }
    const parts = name.split(/[./]/)
    let keys = parent == null ? this.shape.top : this.shape.keysOf(this.items.get(parent).section)
    let section = null
    for (const [i, part] of parts.entries()) {
      const target = keys.get(part)
      if (!target?.section) {
        const there = [...keys].filter(([, each]) => each.section).map(([key]) => key)
        const place = i ? `in ${parts.slice(0, i).join('.')}` : parent == null ? 'at the top of the entry' : `under item ${parent}`
        this.problem(`${where}: ${JSON.stringify(part)} is no section ${place}; ${there.length ? `there are ${there.join(', ')}` : 'there are none'}`)
        return null
      }
      section = target.section
      if (i === parts.length - 1) break
      if (section.kind !== 'binder') {
        this.problem(`${where}: ${parts.slice(0, i + 1).join('.')} holds items, and a section under one of them is named with under`)
        return null
      }
      keys = this.shape.keysOf(section)
    }
    return section
  }

  /** The sections whose items may be placed at the top (`null`) or under an item, through groups. */
  sectionsAt(parent) {
    const ids = new Set()
    const walk = (keys) => {
      for (const target of keys.values()) {
        if (!target.section) continue
        if (target.section.kind === 'binder') walk(this.shape.keysOf(target.section))
        else ids.add(target.section.id)
      }
    }
    walk(parent == null ? this.shape.top : this.shape.keysOf(this.items.get(parent).section))
    return ids
  }

  /** Where a new or moved item goes among its list: `null` for where the engine puts it, `false` where it can't. */
  position(after, section, parent, where, moving = null) {
    if (after === undefined) return null
    if (after === 'first' || after === 'last') return after
    const other = this.existing(after, where)
    if (!other) return false
    if (other.id === moving) {
      this.problem(`${where}: is the item itself`)
      return false
    }
    if (other.section.id !== section.id || this.parentOf(other.id) !== parent) {
      this.problem(`${where}: item ${other.id} is not an item of ${section.name} ${parent == null ? 'at the top of the entry' : `under item ${parent}`}`)
      return false
    }
    return this.useAnchor(other.id, where) ? { after: other.id } : false
  }

  parentOf(id) {
    return this.moved.has(id) ? this.moved.get(id) : (this.items.get(id)?.parent ?? null)
  }

  /** Whether an item is the other, or under it. */
  isWithin(id, ancestor) {
    const seen = new Set()
    for (let at = id; at != null && !seen.has(at); at = this.parentOf(at)) {
      if (at === ancestor) return true
      seen.add(at)
    }
    return false
  }

  touch(id, how) {
    if (!this.mayTouch(id, how)) return false
    if (!this.touched.has(id)) this.touched.set(id, { how, by: this.by })
    return true
  }

  /** Whether a change may set, remove or move an item, given what the changes before it did. */
  mayTouch(id, how) {
    const earlier = this.touched.get(id)
    if (earlier && !(earlier.how === 'set' && how === 'set')) {
      // An item removed is gone; one set or moved may be changed again, in another call.
      const again = earlier.how === 'remove' ? '' : '; make this change in a call of its own'
      this.problem(`${this.by}: ${DOES[how]} item ${id}, which ${earlier.by} ${DOES[earlier.how]}${again}`)
      return false
    }
    const named = how === 'remove' ? (this.parents.get(id) ?? this.anchors.get(id)) : how === 'move' ? this.anchors.get(id) : undefined
    if (named) {
      this.problem(`${this.by}: ${DOES[how]} item ${id}, which ${named} names; make this change in a call of its own`)
      return false
    }
    return true
  }

  /** An item a change places an item under, which no change removes. */
  useParent(id, where) {
    const earlier = this.touched.get(id)
    if (earlier?.how === 'remove') {
      this.problem(`${where}: names item ${id}, which ${earlier.by} removes`)
      return false
    }
    if (!this.parents.has(id)) this.parents.set(id, this.by)
    return true
  }

  /** An item a change places an item after, which no change moves or removes. */
  useAnchor(id, where) {
    const earlier = this.touched.get(id)
    if (earlier && earlier.how !== 'set') {
      this.problem(`${where}: names item ${id}, which ${earlier.by} ${DOES[earlier.how]}; make this change in a call of its own`)
      return false
    }
    if (!this.anchors.has(id)) this.anchors.set(id, this.by)
    return true
  }

  /** The rules of the type, on the entry as the changes leave it. */
  check() {
    const kept = []
    for (const item of this.items.values()) {
      if (this.removed.has(item.id)) continue
      const update = this.updates.get(item.id)
      kept.push({
        section: item.section,
        where: update?.where ?? `item ${item.id}`,
        parent: this.parentOf(item.id),
        given: update?.given ?? givenOf(item, this.ctx.language),
        bad: update?.bad ?? new Set(),
        written: this.touched.has(item.id),
      })
    }
    this.ctx.placed.unshift(...kept)
    checkRules(this.ctx)
  }

  /** The ops as `writeItems` takes them, in the order of the changes. */
  ops() {
    return this.steps.map((step) => {
      if (step.kind === 'update') {
        const { data } = this.updates.get(step.id)
        if (this.ctx.language) return { kind: 'update', item: step.id, data, language: this.ctx.language }
        return { kind: 'update', item: step.id, data: whole(this.items.get(step.id), data) }
      }
      if (step.kind === 'create') {
        const { section, data, uuid, parent } = step.record
        const op = { kind: 'create', section, data }
        if (uuid) op.uuid = uuid
        if (parent != null) op.parent = parent
        if (step.position) op.position = step.position
        return op
      }
      if (step.kind === 'delete') return { kind: 'delete', item: step.id }
      const op = { kind: 'move', item: step.id, position: step.position }
      if ('parent' in step) op.parent = step.parent
      return op
    })
  }
}

/** What an item holds, as a rule compares it: a translated field in the language, a reference by its uuid. */
function givenOf(item, language) {
  const fields = new Map((item.section.fields ?? []).map((field) => [field.key, field]))
  const given = {}
  for (const [key, value] of Object.entries(item.data)) {
    const field = fields.get(key)
    let out = field?.localized && isLanguageMap(value) ? inLanguage(value, language ? [language] : undefined) : value
    const target = field && REFERENCE[field.kind]
    if (target) out = Array.isArray(out) ? out.map((one) => uuidOf(one, target)) : uuidOf(out, target)
    if (out != null) given[key] = out
  }
  return given
}

const uuidOf = (value, key) => (isObject(value) && typeof value[key] === 'string' ? value[key] : value)

/** An item's data written whole, where no language is named: what it holds, with the fields set. */
function whole(item, data) {
  const out = { ...asWritten(item.data, item.section.fields ?? []), ...data }
  for (const [key, value] of Object.entries(out)) if (value === null) delete out[key]
  return out
}
