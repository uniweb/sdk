/**
 * An entry as the agent drafts it: the JSON Schema of a draft of a type, and a draft checked against
 * its type and made into the items `createEntity` takes. No React.
 *
 * A draft is set out as its type is (`shape.js`), and as an entry's text shows one (`entryText`):
 *
 * ```js
 * {
 *   brief: { title: 'Bake' },
 *   steps: [{ title: 'Plan', current: true, note: { text: 'Sketch first' } }, { title: 'Build' }],
 * }
 * ```
 *
 * A rich text is written as Markdown, a translated field in one language, the page's, a reference to
 * another entry or to a list's item by its handle or its uuid, and a file by its address, or by the
 * name of a file the member attached in the conversation. A secret is never drafted, nor yet a
 * reference that admits entries of more than one type.
 */
import { richTextLength } from '@uniweb/schemas/rich-text-length'
import { choiceOf } from './definitions.js'
import { DATE, EMAIL, isRich, matchesWhole } from './entity-form.js'
import { readLanguages } from './languages.js'
import { markdownReader } from './markdown.js'
import { drafted, holdsRichText, isObject, join, kindOf, same, shapeOf } from './shape.js'
import { isUuid, uuidv7 } from './uuid.js'

/** A file's address: on the web, or from the root of the site's own. */
const ADDRESS = /^(?:https?:\/\/|\/)\S*$/i

/** How a date is written, by its field's `format`. */
const DATE_WRITTEN = { day: 'YYYY-MM-DD', 'year-month': 'YYYY-MM', year: 'YYYY', partial: 'YYYY, YYYY-MM or YYYY-MM-DD' }

/** The values a field that takes one of a set may hold, whether or not its choices carry labels. */
const valuesOf = (field) => field.enum.map((entry) => choiceOf(entry).value)

/** The page's language, or `null` on a page with none. */
function pageLanguage() {
  return readLanguages()[0] ?? null
}

/**
 * The JSON Schema of a draft of a type, for a tool's `input_schema`: each section, each field the
 * agent writes, and what the type's rules say that a schema can, each field described in the
 * type's own words, in the page's language where the type translates them.
 *
 * ```js
 * const definition = useDefinition({ schema: '@/course' })
 * const addCourse = { ...declared, input_schema: draftSchema(definition), run }
 * ```
 *
 * What a schema can't say, `itemsOfDraft` checks: a rich text's length as it reads, a field
 * required where another holds a value, a value two items may not share.
 *
 * @param {{ sections: object[] }} definition - `readDefinition`'s answer
 * @param {{ language?: string|null }} [options] - the language a translated field is written in, the page's by default
 * @returns {object} a JSON Schema
 */
export function draftSchema(definition, { language = pageLanguage() } = {}) {
  const shape = shapeOf(definition)
  const defs = {}
  const properties = {}
  for (const [name, { section }] of shape.top) properties[name] = sectionSchema(section, shape, defs)
  const schema = { type: 'object', properties, additionalProperties: false }
  const translates = (definition?.sections ?? []).some((section) => (section.fields ?? []).some((field) => field.localized && drafted(field)))
  if (language && translates) schema.description = `Translated fields are written in ${language}.`
  if (Object.keys(defs).length) schema.$defs = defs
  return schema
}

function sectionSchema(section, shape, defs) {
  if (section.kind === 'binder') {
    const properties = {}
    for (const [name, target] of shape.keysOf(section)) if (target.section) properties[name] = sectionSchema(target.section, shape, defs)
    return described({ type: 'object', properties, additionalProperties: false }, section)
  }
  const item = itemSchema(section, shape, defs)
  if (section.kind !== 'multi') return described(item, section)
  const list = { type: 'array', items: item }
  const most = mostItems(section)
  if (most != null) list.maxItems = most
  return described(list, section)
}

function itemSchema(section, shape, defs) {
  const keys = shape.keysOf(section)
  const nests = [...keys.values()].some((target) => target.self)
  const name = section.path ?? section.name
  // An item whose own nest under it is described once, and referred to from within.
  if (nests && defs[name]) return { $ref: refTo(name) }
  if (nests) defs[name] = {}
  const properties = {}
  const required = []
  for (const [key, target] of keys) {
    if (target.field) {
      if (!drafted(target.field)) continue
      properties[key] = fieldSchema(target.field)
      if (target.field.required) required.push(key)
    } else if (target.self) properties[key] = { type: 'array', items: { $ref: refTo(name) } }
    else properties[key] = sectionSchema(target.section, shape, defs)
  }
  const item = { type: 'object', properties, additionalProperties: false }
  if (required.length) item.required = required
  if (!nests) return item
  defs[name] = item
  return { $ref: refTo(name) }
}

function refTo(name) {
  return `#/$defs/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`
}

function described(schema, section) {
  const words = section.description ?? section.label
  return typeof words === 'string' && words && !schema.$ref ? { description: words, ...schema } : schema
}

function fieldSchema(field) {
  const one = valueSchema(field)
  const schema = field.multi ? { type: 'array', items: one } : one
  if (!field.required) {
    if (schema.type) schema.type = [schema.type, 'null']
    if (schema.enum) schema.enum = [...schema.enum, null]
  }
  const words = [field.description ?? field.label, hintOf(field)]
    .filter((part) => typeof part === 'string' && part.trim())
    .map((part) => part.trim().replace(/\.+$/, ''))
    .join('. ')
  return words ? { description: words, ...schema } : schema
}

function valueSchema(field) {
  let schema = {}
  if (isRich(field)) schema = { type: 'string' }
  else if (field.kind === 'string' || field.kind === 'text') {
    schema = { type: 'string' }
    if (Number.isInteger(field.max_length)) schema.maxLength = field.max_length
    if (typeof field.pattern === 'string' && field.pattern) schema.pattern = `^(?:${field.pattern})$`
  } else if (field.kind === 'int' || field.kind === 'decimal') {
    schema = { type: field.kind === 'int' ? 'integer' : 'number' }
    if (typeof field.min === 'number') schema.minimum = field.min
    if (typeof field.max === 'number') schema.maximum = field.max
  } else if (field.kind === 'bool') schema = { type: 'boolean' }
  else if (field.kind === 'date') schema = { type: 'string', pattern: (DATE[field.format] ?? DATE.day).source }
  else if (['datetime', 'entity_ref', 'item_ref', 'file'].includes(field.kind)) schema = { type: 'string' }
  if (Array.isArray(field.enum)) schema.enum = valuesOf(field)
  return schema
}

/** What the agent writes for a field, where its kind says more than its JSON type. */
function hintOf(field) {
  if (isRich(field) || (field.kind === 'text' && field.format === 'markdown')) return 'Markdown'
  if (field.format === 'email') return 'An email address'
  if (field.format === 'url') return 'An address (URL)'
  if (field.kind === 'date') return `A date, ${DATE_WRITTEN[field.format] ?? DATE_WRITTEN.day}`
  if (field.kind === 'datetime') return 'A date and time, ISO 8601'
  if (field.kind === 'entity_ref') return "An entry's handle or uuid"
  if (field.kind === 'item_ref') return "A list item's handle or uuid"
  if (field.kind === 'file') return "A file's address, or the name of a file the member attached"
  return null
}

/**
 * A draft of a type, checked against it and made into the items of a new entry, as `createEntity`
 * takes them: a rich text read from its Markdown, a translated field set in `language`, a reference
 * named by its handle written by its uuid, and an item that others nest under given a uuid they
 * name as their parent. A file field that names a file the member attached holds the file, as their
 * turn shows it, `{ name, kind, file }`, until `uploadAttached` puts its address in its place.
 *
 * ```js
 * run: async ({ course }, { handles, files }) => {
 *   const { items, problems } = await itemsOfDraft(definition, course, { handles, files })
 *   if (problems.length) return `Not added. Correct these and send it again:\n${problems.join('\n')}`
 *   const uuid = uuidv7()
 *   await createEntity({ schema: '@/course', uuid, items: await uploadAttached(items) })
 *   return `Added ${handles.of(uuid)}.`
 * }
 * ```
 *
 * Each problem names where it is (`steps[1].title: is required`), in words the agent corrects the
 * draft by: what the type declares of each field, and the rules of its sections that a draft can
 * break on its own. The engine checks every write, and refuses what a draft can't show, such as a
 * reference to an entry the member may not read. Write the items only when there is no problem.
 *
 * @param {{ sections: object[] }} definition - `readDefinition`'s answer
 * @param {object} draft
 * @param {object} [options]
 * @param {string|null} [options.language] - the one a translated field is written in, the page's by default
 * @param {import('./handles.js').Handles} [options.handles] - the conversation's, for a reference named by a handle
 * @param {Map<string, { name: string, kind: string, file: Blob }>} [options.files] - the files the member
 *   attached, as a tool's `run` is given them, for a file field that names one
 * @returns {Promise<{ items: Array<{ section: string, data: object, uuid?: string, parent?: string }>, problems: string[] }>}
 */
export async function itemsOfDraft(definition, draft, { language = pageLanguage(), handles = null, files = null } = {}) {
  const ctx = await draftContext(definition, { language, handles, files })
  if (!isObject(draft)) {
    ctx.problems.push(`the entry: is ${kindOf(draft)}, where an object of its sections is expected`)
    return { items: [], problems: ctx.problems }
  }
  for (const [key, value] of Object.entries(draft)) {
    const target = ctx.shape.top.get(key)
    if (target) place(target.section, value, key, null, ctx)
    else ctx.problems.push(`${join('', key)}: is not a section of the type; it has ${[...ctx.shape.top.keys()].join(', ')}`)
  }
  checkRules(ctx)
  return { items: ctx.items, problems: ctx.problems }
}

/**
 * What checking a draft of a type keeps as it goes: the type's shape, the items made, each item
 * placed with what it holds, for the rules, and the problems found.
 *
 * @param {{ sections: object[] }} definition
 * @param {{ language: string|null, handles: import('./handles.js').Handles|null, files?: Map<string, object>|null }} options
 */
export async function draftContext(definition, { language, handles, files = null }) {
  return {
    shape: shapeOf(definition),
    language,
    handles,
    files: files instanceof Map ? files : null,
    rich: holdsRichText(definition) ? await markdownReader() : null,
    items: [],
    placed: [],
    problems: [],
  }
}

/** A section's value in a draft: an object for a single section or a binder, a list for a list section. */
function place(section, value, where, parent, ctx) {
  if (value == null) return
  const problem = (words) => ctx.problems.push(`${where}: ${words}`)
  if (section.kind === 'binder') {
    if (!isObject(value)) return problem(`is ${kindOf(value)}, where an object of the sections it holds is expected`)
    const keys = ctx.shape.keysOf(section)
    for (const [key, given] of Object.entries(value)) {
      const target = keys.get(key)
      if (target?.section) place(target.section, given, join(where, key), parent, ctx)
      else ctx.problems.push(`${join(where, key)}: is not a section of ${section.name}; it holds ${[...keys.keys()].join(', ')}`)
    }
    return
  }
  if (section.kind !== 'multi') {
    if (!isObject(value)) return problem(`is ${kindOf(value)}, where an object of its fields is expected`)
    return placeItem(section, value, where, parent, ctx)
  }
  if (!Array.isArray(value)) return problem(`is ${kindOf(value)}, where a list of its items is expected`)
  value.forEach((item, index) => {
    const at = `${where}[${index}]`
    if (isObject(item)) placeItem(section, item, at, parent, ctx)
    else ctx.problems.push(`${at}: is ${kindOf(item)}, where an object of its fields is expected`)
  })
}

/**
 * One item of a draft: its fields made into what is stored, then the items under it. `parent` is
 * the item it nests under: a new item's uuid, or the id of an item the entry holds.
 */
export function placeItem(section, value, where, parent, ctx) {
  const keys = ctx.shape.keysOf(section)
  const record = { section: section.path ?? section.name, data: {} }
  if (parent != null) record.parent = parent
  ctx.items.push(record)
  const placed = { section, where, parent: parent ?? null, given: {}, bad: new Set(), written: true }
  ctx.placed.push(placed)
  const nested = []
  for (const [key, given] of Object.entries(value)) {
    const at = join(where, key)
    const target = keys.get(key)
    if (!target || (target.field && !drafted(target.field))) {
      ctx.problems.push(`${at}: ${target ? undrafted(target.field) : `is not a field of ${section.name}; it takes ${takes(keys)}`}`)
      continue
    }
    if (!target.field) {
      nested.push([target.section, given, at])
      continue
    }
    const before = ctx.problems.length
    const stored = valueOf(target.field, given, at, ctx)
    if (ctx.problems.length > before) placed.bad.add(key)
    if (stored === undefined) continue
    placed.given[key] = stored
    record.data[key] = target.field.localized && ctx.language ? { [ctx.language]: stored } : stored
  }
  for (const field of section.fields ?? []) {
    if (field.required && drafted(field) && placed.given[field.key] === undefined && !placed.bad.has(field.key)) {
      ctx.problems.push(`${join(where, field.key)}: is required`)
    }
  }
  if (nested.some(([, given]) => given != null)) record.uuid = uuidv7()
  for (const [child, given, at] of nested) place(child, given, at, record.uuid, ctx)
}

export function takes(keys) {
  return [...keys].filter(([, target]) => !target.field || drafted(target.field)).map(([key]) => key).join(', ')
}

export function undrafted(field) {
  return field.kind === 'secret'
    ? 'is a secret, which the member sets in the page and the agent never writes'
    : 'points at entries of more than one type, which a draft does not write'
}

/** A field's value as stored, or `undefined` for none; a problem is told where it is. */
export function valueOf(field, given, where, ctx) {
  if (given == null) return undefined
  if (!field.multi) return oneValue(field, given, where, ctx)
  if (!Array.isArray(given)) {
    ctx.problems.push(`${where}: is ${kindOf(given)}, where a list is expected`)
    return undefined
  }
  const out = []
  given.forEach((each, index) => {
    const stored = oneValue(field, each, `${where}[${index}]`, ctx)
    if (stored !== undefined) out.push(stored)
  })
  return out.length ? out : undefined
}

/** The files the member attached, for a problem with a name that is none of them. */
function attachedNames(files) {
  if (!files) return ''
  const names = [...files.keys()].map((name) => JSON.stringify(name))
  if (!names.length) return ', nor the name of a file the member attached: they attached none'
  return `, nor the name of a file the member attached: they attached ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`}`
}

function oneValue(field, value, where, ctx) {
  const bad = (words) => {
    ctx.problems.push(`${where}: ${words}`)
    return undefined
  }
  const wrong = (expected) => bad(`is ${kindOf(value)}, where ${expected} is expected`)
  if (value == null) return bad('is null, where a value is expected')
  if (isRich(field)) {
    if (typeof value !== 'string') return wrong('Markdown')
    const doc = ctx.rich(value)
    const length = richTextLength(doc)
    if (Number.isInteger(field.max_length) && length > field.max_length) return bad(`reads as ${length} characters, more than ${field.max_length}`)
    return doc
  }
  switch (field.kind) {
    case 'string':
    case 'text': {
      if (typeof value !== 'string') return wrong('a string')
      const length = [...value].length
      if (Number.isInteger(field.max_length) && length > field.max_length) return bad(`is ${length} characters long, more than ${field.max_length}`)
      if (typeof field.pattern === 'string' && field.pattern && !matchesWhole(field.pattern, value)) return bad(`does not match the pattern ${field.pattern}`)
      if (field.format === 'email' && !EMAIL.test(value)) return bad('is not an email address')
      break
    }
    case 'int':
    case 'decimal':
      if (field.kind === 'int' ? !Number.isInteger(value) : typeof value !== 'number' || !Number.isFinite(value)) return wrong(field.kind === 'int' ? 'an integer' : 'a number')
      if (typeof field.min === 'number' && value < field.min) return bad(`is ${value}, below the minimum ${field.min}`)
      if (typeof field.max === 'number' && value > field.max) return bad(`is ${value}, above the maximum ${field.max}`)
      break
    case 'bool':
      if (typeof value !== 'boolean') return wrong('a boolean')
      break
    case 'date':
      if (typeof value !== 'string' || !(DATE[field.format] ?? DATE.day).test(value)) return bad(`is not a date written ${DATE_WRITTEN[field.format] ?? DATE_WRITTEN.day}`)
      break
    case 'datetime':
      if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) return bad('is not a date and time, written as ISO 8601')
      break
    case 'entity_ref':
    case 'item_ref': {
      if (typeof value !== 'string') return wrong('a handle or a uuid')
      const uuid = ctx.handles ? ctx.handles.uuid(value) : isUuid(value) ? value.toLowerCase() : null
      if (!uuid) return bad(`names nothing this conversation has seen: give the handle the ${field.kind === 'entity_ref' ? 'entry' : 'item'} was named by, or its uuid`)
      value = uuid
      break
    }
    case 'file': {
      if (typeof value !== 'string') return wrong("a file's address, or the name of a file the member attached")
      const attached = ctx.files?.get(value) ?? ctx.files?.get(value.trim())
      if (attached) return attached
      if (!ADDRESS.test(value.trim())) return bad(`is no file's address${attachedNames(ctx.files)}`)
      value = value.trim()
      break
    }
  }
  if (Array.isArray(field.enum) && !valuesOf(field).some((choice) => same(choice, value))) {
    return bad(`must be one of ${valuesOf(field).map((choice) => JSON.stringify(choice)).join(', ')}`)
  }
  return value
}

/**
 * The rules of each section a write can break, as the engine checks them (backend's
 * `entity-store-design.md` §4.5): an item's rules on each item written, and a section's on every
 * item of a section written to, once the write is made. `ctx.placed` holds each item as the write
 * leaves it, `written` for those it writes.
 */
export function checkRules(ctx) {
  const bySection = new Map()
  for (const placed of ctx.placed) {
    if (!bySection.has(placed.section.id)) bySection.set(placed.section.id, [])
    bySection.get(placed.section.id).push(placed)
  }
  for (const placed of bySection.values()) {
    if (!placed.some((each) => each.written)) continue
    const section = placed[0].section
    // An entry's items of a section, wherever they nest.
    const most = mostItems(section)
    const over = most != null && placed.length > most ? placed.slice(most).find((each) => each.written) : null
    if (over) ctx.problems.push(`${over.where}: is item ${placed.indexOf(over) + 1} of ${section.path ?? section.name}, which takes at most ${most}`)
    for (const rule of section.rules ?? []) {
      if (typeof rule?.field !== 'string') continue
      if (rule.kind === 'unique_field') unique(rule, placed, ctx)
      else if (rule.kind === 'at_most_one_where') {
        const holding = placed.filter((each) => same(each.given[rule.field], rule.equals))
        for (const each of holding) {
          const other = holding.find((one) => one !== each)
          if (each.written && other && (holding.indexOf(each) > holding.indexOf(other) || !other.written)) {
            ctx.problems.push(`${join(each.where, rule.field)}: is ${JSON.stringify(rule.equals)}, as it is for ${other.where}, where only one item may be`)
          }
        }
      } else if (rule.kind === 'required_when' && isObject(rule.when)) {
        for (const each of placed) {
          if (each.written && when(rule.when, each) && each.given[rule.field] === undefined && !each.bad.has(rule.field)) {
            ctx.problems.push(`${join(each.where, rule.field)}: is required where ${rule.when.field} is ${JSON.stringify(rule.when.equals)}`)
          }
        }
      }
    }
  }
}

/** The most items an entry holds of a section, or `null` where the type sets none. */
export function mostItems(section) {
  const rule = (section.rules ?? []).find((each) => each?.kind === 'max_items' && Number.isInteger(each.value))
  return rule ? rule.value : null
}

/** A field no two items share: in the whole entry, or among the items under one parent (`scope: 'siblings'`). */
function unique(rule, placed, ctx) {
  const groups = new Map()
  for (const each of placed) {
    if (rule.when && !when(rule.when, each)) continue
    const group = rule.scope === 'siblings' ? String(each.parent ?? '') : ''
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(each)
  }
  for (const group of groups.values()) {
    const seen = []
    for (const each of group) {
      const value = each.given[rule.field]
      if (value === undefined) continue
      const first = seen.find((other) => same(other.given[rule.field], value))
      if (!first) seen.push(each)
      else if (each.written || first.written) {
        const [named, other] = each.written ? [each, first] : [first, each]
        ctx.problems.push(`${join(named.where, rule.field)}: is the same as ${other.where}'s, where each must differ`)
      }
    }
  }
}

function when(condition, placed) {
  return typeof condition.field === 'string' && same(placed.given[condition.field], condition.equals)
}
