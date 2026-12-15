/**
 * Questions over the entries of a type that the viewer may read: the entries whose values answer
 * one, or the items of one of their sections across them all. No React.
 *
 * A question is written in the language of a site's queries, `where` and `sort`, and asked over
 * the entries the viewer's list of the type shows them (`listEntities`), so its answer is theirs
 * alone. It answers records, as a site's queries do: each field bare, in the page's language or,
 * where an entry lacks it, any other it holds.
 */
import { PAGE_SIZE, QUERY, QUERY_ANSWER } from './engine.js'
import { readingClient, send } from './client.js'
import { readLanguages } from './languages.js'
import { withTypeName } from './types.js'
import { UniwebError } from './errors.js'

/**
 * A type's entries that the viewer may read and whose values answer a question, a page at a time.
 *
 * ```js
 * const question = { schema: '@/course', where: { level: 'beginner', $disabled: false }, sort: 'title', limit: 20 }
 * const { records, next } = await queryEntities(question)
 * const after = next ? await queryEntities({ ...question, cursor: next }) : null
 * ```
 *
 * Each record is the entry's brief: its fields bare, a reference as `{ entity, brief }` and a
 * choice as `{ item, brief }`, with `$uuid`, the entry's; `$person`, the account whose entry it
 * is; and `$disabled`, whether it is a draft. With `whole: true` it is the whole entry, each
 * section under its own name. A type with no brief answers whole anyway, and `whole` says so.
 *
 * `where` and `sort` are the language of queries: `{ level: 'beginner' }`, `{ price: { lte: 20 } }`,
 * `{ or: [...] }`, `'title'` or `'date desc'`. A choice is asked by its item's uuid, `{ 'level.item':
 * uuid }`, and a reference by its entry's, `{ 'teacher.entity': uuid }`. Drafts are among the entries, and
 * `$disabled: false` leaves them out. Dates compare as the text they are, so `'2026-12'` comes
 * before `'2026-12-01'`.
 *
 * A page holds at most `limit` records, 50 unless named, and `next` is the cursor of the page
 * after, `null` on the last; `all: true` asks for every record in one answer. `people` keeps
 * the entries of some people: `{ unit }`, those placed in a unit or below it, or `{ accounts }`.
 * `note` says why an answer looks wrong, such as a field compared with a value of a kind it never
 * holds: `{ code, detail }`, whose `detail` is prose to show, never to parse.
 *
 * @param {object} options
 * @param {string} options.schema - the type, `@/x` for the foundation's own
 * @param {object} [options.where]
 * @param {string} [options.sort]
 * @param {boolean} [options.whole]
 * @param {number} [options.limit]
 * @param {boolean} [options.all]
 * @param {string} [options.cursor] - a page's `next`
 * @param {{ unit: string } | { accounts: string[] }} [options.people]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{ status: 'ready'|'absent', records: object[], whole: boolean, next: string|null, note: object|null }>}
 *   `absent` on a site with no engine, for a viewer who isn't signed in, and for a unit the viewer
 *   may not list
 * @throws {UniwebError} for any other failure
 */
export async function queryEntities(options) {
  return ask(options, 'queryEntities', false)
}

/**
 * The items of one section of a type's entries, across every entry the viewer may read, that
 * answer a question, a page at a time.
 *
 * ```js
 * const { records } = await queryItems({
 *   schema: '@/course', section: 'lessons', where: { length: { lte: 30 } }, sort: 'title',
 * })
 * ```
 *
 * `section` is the section's path in the entry, `lessons` or `syllabus.lessons`. Each record is an
 * item: its fields bare, with `$uuid`, the item's; `$entity`, the entry it is in; and that entry's
 * `$person` and `$disabled`. With `whole: true` each item carries the sections beneath it, under
 * their names, and a section whose items nest in each other answers its top level, each item
 * carrying those beneath it under `$children`. A section beneath another's items is asked through
 * that section, `whole`. Everything else is as `queryEntities` says, `where` reading the item's
 * fields and `$entity`.
 *
 * @param {object} options
 * @param {string} options.schema - the type, `@/x` for the foundation's own
 * @param {string} options.section - the section's path in the entry
 * @param {object} [options.where]
 * @param {string} [options.sort]
 * @param {boolean} [options.whole]
 * @param {number} [options.limit]
 * @param {boolean} [options.all]
 * @param {string} [options.cursor] - a page's `next`
 * @param {{ unit: string } | { accounts: string[] }} [options.people]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{ status: 'ready'|'absent', records: object[], whole: boolean, next: string|null, note: object|null }>}
 * @throws {UniwebError} for any other failure; a section the type doesn't have, or one beneath
 *   another's items, is `invalid`
 */
export async function queryItems(options) {
  return ask(options, 'queryItems', true)
}

const none = () => ({ status: 'absent', records: [], whole: false, next: null, note: null })

async function ask(options, caller, items) {
  const { schema, section, where, sort, whole = false, limit, all = false, cursor, people, signal } = withTypeName(options, caller)
  const question = questionOf({ schema, section, where, sort, whole, limit, all, cursor, people }, caller, items)
  const client = readingClient()
  if (!client) return none()
  const languages = [...readLanguages(client.website), QUERY.any].join(',')
  let body
  try {
    body = await send(client, 'POST', QUERY.route(languages), { body: { [QUERY.key]: question }, signal })
  } catch (error) {
    // Signed out, or a unit whose people the viewer may not list.
    if (error.kind === 'auth' || error.kind === 'absent') return none()
    throw error
  }
  const records = body?.[QUERY_ANSWER.data]?.[QUERY.key]
  return {
    status: 'ready',
    records: Array.isArray(records) ? records : [],
    whole: body?.[QUERY_ANSWER.whole]?.[QUERY.key] === true,
    next: body?.[QUERY_ANSWER.cursors]?.[QUERY.key] ?? null,
    note: body?.[QUERY_ANSWER.notes]?.[QUERY.key] ?? null,
  }
}

/** The question as the engine takes it, or a refusal naming what is wrong with the options. */
function questionOf({ schema, section, where, sort, whole, limit, all, cursor, people }, caller, items) {
  const wrong = (title, detail) => UniwebError.invalid(title, `${caller}: ${detail}`)
  if (!schema) throw wrong('No Type', 'needs a schema, the type whose entries to ask')
  if (items && (typeof section !== 'string' || !section)) throw wrong('No Section', "needs a section, the path of the section whose items to ask, such as 'lessons'")
  if (where != null && (typeof where !== 'object' || Array.isArray(where))) throw wrong('Where', `where is an object of conditions; got ${JSON.stringify(where)}`)
  if (sort != null && typeof sort !== 'string') throw wrong('Sort', `sort is a field, then asc or desc; got ${JSON.stringify(sort)}`)
  if (limit != null && !(Number.isInteger(limit) && limit > 0)) throw wrong('Limit', `limit is a whole number above 0; got ${JSON.stringify(limit)}`)
  if (all && (limit != null || cursor != null)) throw wrong('All', 'all asks for every record in one answer, so it takes no limit and no cursor')
  if (cursor != null && (typeof cursor !== 'string' || !cursor)) throw wrong('Cursor', `cursor is a page's next; got ${JSON.stringify(cursor)}`)
  const asked = { [QUERY.type]: schema }
  if (items) asked[QUERY.items] = section
  if (where != null) asked[QUERY.where] = where
  if (sort) asked[QUERY.sort] = sort
  if (whole) asked[QUERY.whole] = true
  const narrow = {}
  if (!all) narrow[QUERY.limit] = limit ?? PAGE_SIZE
  if (cursor) narrow[QUERY.cursor] = cursor
  if (people != null) narrow[QUERY.people] = peopleOf(people, wrong)
  if (Object.keys(narrow).length) asked[QUERY.narrow] = narrow
  return asked
}

function peopleOf(people, wrong) {
  const keys = people && typeof people === 'object' ? Object.keys(people) : []
  if (keys.length === 1 && keys[0] === 'unit' && typeof people.unit === 'string' && people.unit) {
    return { [QUERY.unit]: people.unit }
  }
  if (keys.length === 1 && keys[0] === 'accounts' && Array.isArray(people.accounts) && people.accounts.every((a) => typeof a === 'string' && a)) {
    return { [QUERY.accounts]: people.accounts }
  }
  throw wrong('People', `people is { unit } or { accounts }, never both; got ${JSON.stringify(people)}`)
}
