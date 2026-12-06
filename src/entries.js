/**
 * A type's entries: listed, read, made and deleted. No React.
 *
 * An entry is what a member makes of a type the foundation defines: a course, an order, a
 * conversation. Its content is items, each in a section of its type, and its brief is the summary
 * a list shows. Each function names the type (`schema`), as the engine reads an entry by its type.
 */
import { CREATE, ENTRIES, LIST, OP, PAGE_SIZE, PARAM, READ, SECTION_ITEMS } from './engine.js'
import { readingClient, requireClient, send } from './client.js'
import { invalidate } from './cache.js'
import { definitionOf, labelItems } from './definitions.js'
import { parentOf } from './items.js'
import { ledgerOf } from './ledger.js'
import { readLanguages } from './languages.js'
import { withTypeName } from './types.js'
import { isUuid } from './uuid.js'
import { UniwebError } from './errors.js'

const SCOPES = new Set(['accessible', 'mine', 'all'])

/**
 * The languages a read asks for: the page's, then the site's others, or none to have each
 * translated field whole (`languages: 'all'`).
 */
export function localeOf(client, languages, caller) {
  if (languages === 'all') return undefined
  if (languages != null) {
    throw UniwebError.invalid('Languages', `${caller}: languages is 'all', or left out for the page's languages; got ${JSON.stringify(languages)}`)
  }
  const tags = readLanguages(client.website)
  return tags.length ? tags.join(',') : undefined
}

function needs(value, caller, what, title) {
  if (!value) throw UniwebError.invalid(title, `${caller} needs ${what}`)
}

/**
 * A type's entries that the viewer may read, newest first, a page at a time.
 *
 * ```js
 * const { entities, hasMore } = await listEntities({ schema: '@/course', limit: 20 })
 * const next = await listEntities({ schema: '@/course', limit: 20, offset: 20 })
 * ```
 *
 * Each row is the entry as the engine lists it, with no items: its `uuid`, its `brief` in the
 * page's language, `via`, why the viewer may read it (`owner` for their own), and `can`, what they
 * may do with it.
 *
 * `scope` says whose entries: `accessible`, the default, is every entry the viewer may read, and
 * `mine` only their own. A page holds `limit` rows, 50 unless named, and `hasMore` says it came
 * back full, since the engine counts no total while paging. `all: true` asks for the whole list
 * in one answer, and `matched` then counts it.
 *
 * @param {object} options
 * @param {string} options.schema - the type, `@/x` for the foundation's own
 * @param {'accessible'|'mine'|'all'} [options.scope]
 * @param {number} [options.limit]
 * @param {number} [options.offset]
 * @param {boolean} [options.all]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{ status: 'ready'|'absent', entities: object[], matched: number, hasMore: boolean }>}
 *   `absent` on a site with no engine, or for a viewer who isn't signed in
 * @throws {UniwebError} for any other failure
 */
export async function listEntities(options) {
  const { schema, scope, limit, offset, all = false, signal } = withTypeName(options, 'listEntities')
  needs(schema, 'listEntities', 'a schema, the type whose entries to list', 'No Type')
  if (scope != null && !SCOPES.has(scope)) {
    throw UniwebError.invalid('Scope', `listEntities: scope is 'accessible', 'mine' or 'all'; got ${JSON.stringify(scope)}`)
  }
  const none = { status: 'absent', entities: [], matched: 0, hasMore: false }
  const client = readingClient()
  if (!client) return none
  const query = { [PARAM.type]: schema, [PARAM.scope]: scope, [PARAM.locale]: localeOf(client, undefined, 'listEntities') }
  const size = all ? null : (limit ?? PAGE_SIZE)
  if (all) query[PARAM.paginate] = false
  else {
    query[PARAM.limit] = size
    if (offset) query[PARAM.offset] = offset
  }
  let body
  try {
    body = await send(client, 'GET', ENTRIES.all, { query, signal })
  } catch (error) {
    if (error.kind === 'auth') return none
    throw error
  }
  const entities = Array.isArray(body?.[LIST.rows]) ? body[LIST.rows] : []
  const matched = typeof body?.[LIST.matched] === 'number' ? body[LIST.matched] : entities.length
  return { status: 'ready', entities, matched, hasMore: size !== null && size > 0 && entities.length >= size }
}

/**
 * The entries of a type whose brief holds a word, as the engine finds them: the word looked for in
 * each of the brief's fields of text (`textFields`), as written with its case ignored, every page
 * of each, and each entry once, in the order found. Each is `{ uuid, brief }`, its brief in the
 * page's language, which is the language a translated field is searched in. The package doesn't
 * export it: the agent's find tool reads it.
 *
 * @param {object} options
 * @param {object} options.brief - the type's brief section, as `readDefinition` gives it, with its `uuid`
 * @param {string} options.word
 * @param {number} [options.limit] - a page's size, the largest the engine gives by default
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{ uuid: string, brief: object }[]>}
 */
export async function entriesHolding({ brief, word, limit = SECTION_ITEMS.largest, signal }) {
  const client = readingClient()
  if (!client) return []
  const locale = localeOf(client, undefined, 'entriesHolding')
  const each = await Promise.all(
    textFields(brief).map(async (field) => {
      const items = []
      let cursor = null
      do {
        const query = {
          [SECTION_ITEMS.field]: field.key,
          [SECTION_ITEMS.q]: word,
          [SECTION_ITEMS.limit]: limit,
          [SECTION_ITEMS.cursor]: cursor,
          [PARAM.locale]: locale,
        }
        const body = await send(client, 'GET', SECTION_ITEMS.route(brief.uuid), { query, signal })
        if (Array.isArray(body?.[SECTION_ITEMS.items])) items.push(...body[SECTION_ITEMS.items])
        cursor = typeof body?.[SECTION_ITEMS.next] === 'string' ? body[SECTION_ITEMS.next] : null
      } while (cursor)
      return items
    }),
  )
  const found = new Map()
  for (const item of each.flat()) {
    const uuid = item?.[SECTION_ITEMS.entity]
    if (typeof uuid === 'string' && !found.has(uuid)) found.set(uuid, { uuid, brief: item[SECTION_ITEMS.data] ?? {} })
  }
  return [...found.values()]
}

/** The fields of a brief the engine looks for words in: each holds one `string` or `text` value. */
export function textFields(brief) {
  const fields = Array.isArray(brief?.fields) ? brief.fields : []
  return fields.filter((field) => SECTION_ITEMS.searched.has(field.kind) && !field.multi)
}

/**
 * One entry, with its items.
 *
 * ```js
 * const { status, entity } = await readEntity({ schema: '@/course', uuid })
 * const body = entity?.hydrated.items.find((item) => item.section === 'body')
 * ```
 *
 * The entry comes back as the engine answers it: `{ can, hydrated: { entity, items } }`, the
 * entry's row in `hydrated.entity` and its content in `hydrated.items`. Each item is `{ id, data,
 * section, parent_item_id, updated_at, … }`, where `section` is its section's name, a nested
 * one's path (`messages/parts`), which is what a write takes.
 *
 * A translated field comes back as one value, in the page's language or, where the item lacks
 * it, another of the site's. `languages: 'all'` reads each one whole, a value for each language,
 * which is the read to edit translations from.
 *
 * `via` names an entry the viewer holds that points at this one, through which they read it: a
 * course's lesson, for the course's buyer. Without it, an entry the viewer may read only through
 * another is `absent`.
 *
 * A reference to another entry reads `{ model, entity, brief }`, the entry named and its brief.
 * One whose entry was deleted reads without its brief, as the bare uuid for a field of one type,
 * since a delete never waits for what points at the entry: draw a reference only where it reads
 * with its `brief`.
 *
 * `absent` is one answer for an entry that isn't there and one the viewer may not read: never
 * say "deleted". An entry deleted during the visit reads as `absent` with nothing asked. The read
 * is what guards the viewer's next write of each item, so a write never overwrites a change made
 * since the viewer was shown the item (`writeItems`).
 *
 * @param {object} options
 * @param {string} options.schema - the entry's type, `@/x` for the foundation's own
 * @param {string} options.uuid
 * @param {'all'} [options.languages]
 * @param {string} [options.via] - an entry the viewer holds that points at this one
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{ status: 'ready'|'absent'|'forbidden', entity: object|null }>}
 * @throws {UniwebError} for any other failure
 */
export async function readEntity(options) {
  const { schema, uuid, languages, via, signal } = withTypeName(options, 'readEntity')
  needs(uuid, 'readEntity', 'a uuid, the entry to read', 'No Entry')
  needs(schema, 'readEntity', "a schema, the entry's type, by which the engine reads it", 'No Type')
  const client = readingClient()
  if (!client || client.gone.has(uuid)) return { status: 'absent', entity: null }
  const locale = localeOf(client, languages, 'readEntity')
  const ledger = ledgerOf(client)
  const mark = ledger.mark()
  try {
    const [entity, definition] = await Promise.all([
      send(client, 'GET', ENTRIES.one(uuid), { query: { [PARAM.type]: schema, [PARAM.locale]: locale, [PARAM.via]: via || undefined }, signal }),
      // A label, never a condition of the read: a definition that can't be read leaves the items unlabelled.
      definitionOf(client, schema, signal).catch(() => null),
    ])
    const items = entity?.[READ.hydrated]?.[READ.items]
    ledger.observe(items, mark, locale !== undefined)
    labelItems(items, definition)
    return { status: 'ready', entity }
  } catch (error) {
    if (error.kind === 'absent' || error.kind === 'auth') return { status: 'absent', entity: null }
    if (error.kind === 'forbidden') return { status: 'forbidden', entity: null }
    throw error
  }
}

/** The new entry's items as the engine takes them, each naming its section and, where it nests, its parent. */
function itemsToCreate(items) {
  if (items == null) return []
  if (!Array.isArray(items)) throw UniwebError.invalid('Items', 'createEntity: items is a list, each { section, data }')
  return items.map((item) => {
    if (!item?.section) throw UniwebError.invalid('No Section', "createEntity: each item names its section, { section: 'name', data }")
    const out = { [CREATE.section]: item.section, [OP.data]: item.data ?? {} }
    if (item.uuid != null) {
      if (!isUuid(item.uuid)) throw UniwebError.invalid('Not A Uuid', `createEntity: ${JSON.stringify(item.uuid)} is not a uuid; make one with uuidv7()`)
      out[OP.uuid] = item.uuid
    }
    Object.assign(out, parentOf(item.parent, 'createEntity'))
    return out
  })
}

/**
 * Make an entry of a type, with its first items.
 *
 * ```js
 * const uuid = uuidv7()                      // once, when the person starts adding it
 * await createEntity({
 *   schema: '@/course',
 *   uuid,
 *   items: [{ section: 'brief', data: { title: 'Intro to sailing' } }],
 * })
 * ```
 *
 * An entry's content is items, each in a section, named by its name or a nested one's path. The
 * entry and its items are made together, or neither is, and the engine keeps the entry's brief
 * from its brief section's item.
 *
 * **Sent twice, made once.** Give the entry its uuid, made once with `uuidv7()` when the person
 * starts adding it, and pass the same uuid to every create of it: a second click, or a retry after
 * an answer that never came, then answers the entry the first one made, and makes no other.
 *
 * **Items under items.** An item that others nest under is given a `uuid`, and each of them names
 * it as its `parent`; items are made in the order given, so a parent comes first.
 *
 * **Where it lands.** In the viewer's home unit, unless `unit` names another they are placed in,
 * by the uuid `listUnits` answers: a course's lessons in the course, a team's records in its unit.
 * A unit there is none of for this viewer is `absent`.
 *
 * Reads of the type kept on the page are read again, so a list shows the new entry.
 *
 * @param {object} options
 * @param {string} options.schema - the type, `@/x` for the foundation's own
 * @param {string} [options.uuid] - the new entry's own
 * @param {string} [options.unit] - the uuid of the unit it lands in
 * @param {Array<{ section: string, data?: object, uuid?: string, parent?: number|string }>} [options.items]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<object>} the new entry's row, `{ uuid, brief, … }`
 * @throws {UniwebError} `disabled` on a site with no engine, and the engine's refusal otherwise
 */
export async function createEntity(options) {
  const { schema, uuid, unit, items, data, signal } = withTypeName(options, 'createEntity')
  needs(schema, 'createEntity', 'a schema, the type of the entry to make', 'No Type')
  if (data !== undefined) {
    throw UniwebError.invalid('No Entry Data', "createEntity: an entry's content is items in its sections: items: [{ section, data }]")
  }
  if (uuid != null && !isUuid(uuid)) {
    throw UniwebError.invalid('Not A Uuid', `createEntity: ${JSON.stringify(uuid)} is not a uuid; make the entry's with uuidv7()`)
  }
  if (unit != null && !isUuid(unit)) {
    throw UniwebError.invalid('No Unit', `createEntity: unit is a unit's uuid, as listUnits answers it; got ${JSON.stringify(unit)}`)
  }
  const client = requireClient()
  const body = {}
  if (uuid != null) body[CREATE.uuid] = uuid
  if (unit != null) body[CREATE.unit] = unit
  const list = itemsToCreate(items)
  if (list.length) body[CREATE.items] = list
  let row
  try {
    row = await send(client, 'POST', ENTRIES.all, { query: { [PARAM.type]: schema }, body, signal })
  } catch (error) {
    // Sent again: the entry the first create made is the answer.
    row = uuid != null && error.status === 409 ? await madeAlready(client, schema, uuid, signal) : null
    if (!row) throw error
  }
  client.gone.delete(row?.uuid ?? uuid)
  invalidate(client, (spec) => spec.list === true && spec.schema === schema)
  return row
}

/** The entry a create already made under this uuid, as the create answered it, or `null`. */
async function madeAlready(client, schema, uuid, signal) {
  try {
    const read = await send(client, 'GET', ENTRIES.one(uuid), { query: { [PARAM.type]: schema }, signal })
    const entity = read?.[READ.hydrated]?.[READ.entity]
    return entity ? { [READ.typeUuid]: read[READ.typeUuid], [READ.typeName]: read[READ.typeName], ...entity } : null
  } catch {
    return null
  }
}

/**
 * Delete an entry, and its items with it. From then on it reads as `absent`, with nothing asked,
 * and every kept read that holds it is read again: its own, and each list it is in, or every list
 * of its type when `schema` names it. An entry that points at it keeps its reference, which then
 * reads without its brief, as the bare uuid for a field of one type.
 *
 * @param {object} options
 * @param {string} options.uuid
 * @param {string} [options.schema] - its type, `@/x` for the foundation's own
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<void>}
 * @throws {UniwebError} `disabled` on a site with no engine, and the engine's refusal otherwise
 */
export async function deleteEntity(options) {
  const { uuid, schema, signal } = withTypeName(options, 'deleteEntity')
  needs(uuid, 'deleteEntity', 'a uuid, the entry to delete', 'No Entry')
  const client = requireClient()
  await send(client, 'DELETE', ENTRIES.one(uuid), { signal })
  client.gone.add(uuid)
  invalidate(
    client,
    (spec, data) =>
      spec.uuid === uuid ||
      (spec.list === true && (spec.schema === schema || data?.entities?.some((row) => row?.uuid === uuid))),
  )
}
