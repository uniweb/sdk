/**
 * Writing an entry's items: made, rewritten, moved and deleted, one op or several taken all or
 * nothing. No React.
 */
import { CONFLICT_ITEM, CONFLICT_TOKEN, ENTRIES, ITEM, KIND, OP, PARAM, POSITIONS, READ } from './engine.js'
import { requireClient, send } from './client.js'
import { invalidate } from './cache.js'
import { definitionOf, formOf, sectionId } from './definitions.js'
import { ledgerOf } from './ledger.js'
import { checkLanguage, isLanguageMap, mergeInLanguage } from './languages.js'
import { withTypeName } from './types.js'
import { isUuid } from './uuid.js'
import { UniwebError } from './errors.js'

/**
 * Write an entry's items, as one change: every op is made, or none is.
 *
 * ```js
 * await writeItems({ schema: '@/course', uuid, ops: { kind: 'update', item: lesson.id, data } })
 * await writeItems({
 *   schema: '@/course',
 *   uuid,
 *   ops: [
 *     { kind: 'create', section: 'lessons', data: { title: 'Knots' } },
 *     { kind: 'move', item: last.id, position: 'first' },
 *     { kind: 'delete', item: old.id },
 *   ],
 * })
 * ```
 *
 * The ops, each naming an item by the `id` it has on a read:
 *
 * | op | takes |
 * |---|---|
 * | `create` | `section`, by its name or a nested one's path; `data`; a `uuid` of its own, which a later op of the same write names as its `parent`; `parent`, the item it nests under; `position`, where it lands: `'last'` by default, `'first'` or `{ after: <item id> }` |
 * | `update` | `item`, and its `data`, which replaces the item's data whole |
 * | `delete` | `item` |
 * | `move` | `item`, and its `position`: `'first'`, `'last'` or `{ after: <item id> }`; `parent`, the item it moves under, `null` for the top |
 *
 * **Never over someone else's change.** Each `update`, `delete` and `move` is guarded by the
 * version of the item the viewer was last shown, so one made after someone else changed it is a
 * `conflict`, and nothing is written. Then the next write of that item is guarded by its current
 * version: whether to write again, over their change, is the page's to decide, which usually means
 * telling the person.
 *
 * **A translated field, one language at a time.** An `update` with `language` sets the fields its
 * `data` names, each translated one in that language with the item's other languages kept, and
 * keeps every field it leaves out: pass what changed. A field holding one value for every language
 * is taken as written in `plain`, the site's default unless named. On a site with more than one
 * language, an `update` without `language` that gives a translated field one value is refused when
 * the item was read in the page's language, since that value would become every language's.
 *
 * **A reference is written by its uuid.** A read serves a reference as what it names, `{ model,
 * entity, brief }` for an entry and `{ item, brief }` for a list's item, and the engine takes only the
 * uuid (references › the pack written in French, its notes as the whole read gave it). So data a page
 * writes back from a read names each reference by its uuid. An `update` with `language` does so for
 * what the writer reads whole.
 *
 * The reads kept of the entry, and of its type's lists, are read again.
 *
 * @param {object} options
 * @param {string} options.schema - the entry's type, `@/x` for the foundation's own
 * @param {string} options.uuid - the entry
 * @param {object|object[]} options.ops
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<object>} the engine's answer: `{ entity, item_id, item_uuid, item_updated_at }`
 *   for one op, `{ entity, results }` for several, a result for each op in order
 * @throws {UniwebError} `conflict` for an item changed since the viewer read it, `disabled` on a
 *   site with no engine, and the engine's refusal otherwise
 */
export async function writeItems(options) {
  const { schema, uuid, ops, signal } = withTypeName(options, 'writeItems')
  if (!uuid) throw UniwebError.invalid('No Entry', 'writeItems needs a uuid, the entry whose items to write')
  if (!schema) throw UniwebError.invalid('No Type', "writeItems needs a schema, the entry's type")
  const list = Array.isArray(ops) ? ops : [ops]
  if (!list.length) throw UniwebError.invalid('No Ops', 'writeItems needs an op, or a list of them')
  const client = requireClient()
  const ledger = ledgerOf(client)

  await refuseOneLanguage(client, schema, list, signal)
  const merged = await inLanguages(client, schema, uuid, list, signal)
  const engineOps = []
  for (const op of list) engineOps.push(ledger.guard(await engineOp(client, schema, op, merged, signal)))

  let answer
  try {
    answer = await send(client, 'POST', ENTRIES.items(uuid), {
      query: { [PARAM.type]: schema },
      body: Array.isArray(ops) ? engineOps : engineOps[0],
      signal,
    })
  } catch (error) {
    if (error.kind === 'conflict') ledger.rebase(error.extensions[CONFLICT_ITEM], error.extensions[CONFLICT_TOKEN])
    throw error
  }
  ledger.absorb(answer, engineOps)
  invalidate(client, (spec) => spec.uuid === uuid || (spec.list === true && spec.schema === schema))
  return answer
}

const KINDS = new Set(Object.values(KIND))

/**
 * The item an item nests under, as the engine takes it: an item's id, or the uuid of an item made
 * earlier in the same write.
 */
export function parentOf(parent, caller) {
  if (parent == null) return {}
  if (Number.isInteger(parent)) return { [OP.parent]: parent }
  if (isUuid(parent)) return { [OP.parentUuid]: parent }
  throw UniwebError.invalid('No Parent', `${caller}: parent ${JSON.stringify(parent)} is neither an item's id nor the uuid of an item made in the same write`)
}

/** One op in the developer's words, as the engine takes it. */
async function engineOp(client, schema, op, merged, signal) {
  if (!op || !KINDS.has(op.kind)) {
    throw UniwebError.invalid('Op', `writeItems: an op's kind is 'create', 'update', 'delete' or 'move'; got ${JSON.stringify(op?.kind)}`)
  }
  if (op.kind === KIND.create) {
    if (!op.section) throw UniwebError.invalid('No Section', "writeItems: a create names its section, { kind: 'create', section, data }")
    const out = { [OP.kind]: KIND.create, [OP.section]: await sectionId(client, schema, op.section, signal), [OP.data]: op.data ?? {} }
    if (op.uuid != null) {
      if (!isUuid(op.uuid)) throw UniwebError.invalid('Not A Uuid', `writeItems: ${JSON.stringify(op.uuid)} is not a uuid; make one with uuidv7()`)
      out[OP.uuid] = op.uuid
    }
    if (op.position !== undefined) out[OP.position] = positionOf(op.position, 'a create')
    return Object.assign(out, parentOf(op.parent, 'writeItems'))
  }
  if (!Number.isInteger(op.item)) {
    throw UniwebError.invalid('No Item', `writeItems: ${op.kind} names its item by the id it has on a read; got ${JSON.stringify(op.item)}`)
  }
  const out = { [OP.kind]: op.kind, [OP.item]: op.item }
  if (op.kind === KIND.update) out[OP.data] = merged.get(op) ?? op.data ?? {}
  if (op.kind === KIND.move) {
    out[OP.position] = positionOf(op.position, 'a move')
    if (op.parent === null) out[OP.parent] = null
    else if (op.parent !== undefined) {
      if (!Number.isInteger(op.parent)) throw UniwebError.invalid('No Parent', `writeItems: a move's parent is an item's id, or null for the top; got ${JSON.stringify(op.parent)}`)
      out[OP.parent] = op.parent
    }
  }
  return out
}

function positionOf(position, which) {
  if (POSITIONS.has(position)) return position
  if (Number.isInteger(position?.after)) return { [OP.after]: position.after }
  throw UniwebError.invalid('Position', `writeItems: ${which}'s position is 'first', 'last' or { after: <item id> }; got ${JSON.stringify(position)}`)
}

/**
 * For each `update` that names its `language`, the item's data to write: its translated fields
 * merged into the languages the item holds, read whole for it. That read guards nothing: the write
 * is guarded by the version the viewer was shown.
 */
async function inLanguages(client, schema, uuid, ops, signal) {
  const merged = new Map()
  const translating = ops.filter((op) => op?.kind === KIND.update && op.language != null)
  if (!translating.length) return merged
  for (const op of translating) {
    checkLanguage(op.language, 'writeItems')
    if (op.plain != null) checkLanguage(op.plain, 'writeItems')
  }
  const [read, definition] = await Promise.all([
    send(client, 'GET', ENTRIES.one(uuid), { query: { [PARAM.type]: schema }, signal }),
    definitionOf(client, schema, signal),
  ])
  const items = read?.[READ.hydrated]?.[READ.items] ?? []
  const { sections } = formOf(definition)
  const plain = client.website?.getDefaultLocale?.()
  for (const op of translating) {
    const item = items.find((each) => each?.[ITEM.id] === op.item)
    if (!item) throw UniwebError.invalid('No Item', `writeItems: the entry has no item ${op.item}`)
    const fields = sections.find((each) => each.id === item[ITEM.section])?.fields ?? []
    const localized = new Set(fields.filter((field) => field.localized).map((field) => field.key))
    merged.set(op, mergeInLanguage(asWritten(item[OP.data], fields), op.data ?? {}, { language: op.language, plain: op.plain ?? plain, localized }))
  }
  return merged
}

/** What a reference holds when a read serves it whole: an entry's by `entity`, a list item's by `item`. */
const REFERENCE = { entity_ref: 'entity', item_ref: 'item' }

/**
 * An item's data, read whole, as the engine takes it back: each reference by its uuid, and a field
 * of many references, each one's. The engine refuses a reference written as the read served it
 * (references › the pack written in French, its notes as the whole read gave it · the note written
 * in French, its colour as the whole read gave it).
 */
function asWritten(data, fields) {
  if (!data || typeof data !== 'object') return data
  const out = { ...data }
  for (const field of fields) {
    const key = REFERENCE[field.kind]
    if (!key || !Object.hasOwn(out, field.key)) continue
    const uuidOf = (value) => (value && typeof value === 'object' && typeof value[key] === 'string' ? value[key] : value)
    out[field.key] = Array.isArray(out[field.key]) ? out[field.key].map(uuidOf) : uuidOf(out[field.key])
  }
  return out
}

/**
 * Refuse an `update` that would make one language's value every language's: on a site with more
 * than one language, of an item the viewer read in the page's language only, giving a translated
 * field one value.
 */
async function refuseOneLanguage(client, schema, ops, signal) {
  if (!client.website?.hasMultipleLocales?.()) return
  const ledger = ledgerOf(client)
  const read = ops.filter((op) => op?.kind === KIND.update && op.language == null && ledger.readInOneLanguage(op.item))
  if (!read.length) return
  // Which fields are translated is the definition's to say; one that can't be read leaves the write to the engine.
  const definition = await definitionOf(client, schema, signal).catch(() => null)
  if (!definition) return
  const { sections } = formOf(definition)
  for (const op of read) {
    const section = sections.find((each) => each.id === ledger.sectionOf(op.item))
    const flat = (section?.fields ?? [])
      .filter((field) => field.localized && op.data?.[field.key] != null && !isLanguageMap(op.data[field.key]))
      .map((field) => field.key)
    if (flat.length) {
      throw UniwebError.invalid(
        'Read In One Language',
        `writeItems: item ${op.item} was read in the page's language, and written whole ${flat.join(', ')} would become the same in every language: name the op's language, or read the entry with languages: 'all' and write every language`,
      )
    }
  }
}

