/**
 * A field's choices: the items of a list a field takes its value from, such as a country, read a
 * page at a time and searched. No React.
 */
import { SECTION_ITEMS, PAGE_SIZE, PARAM } from './engine.js'
import { readingClient, send } from './client.js'
import { definitionOf, formOf } from './definitions.js'
import { localeOf } from './entries.js'
import { withTypeName } from './types.js'
import { UniwebError } from './errors.js'

/**
 * The choices a field offers: the items of the list its type names for it.
 *
 * ```js
 * const { items } = await listChoices({ schema: '@/cv', field: 'country', q: 'can', searchIn: 'name' })
 * // items[i].uuid is the value the field stores
 * const provinces = await listChoices({ schema: '@/cv', field: 'province', parent: country })
 * ```
 *
 * Each item is `{ uuid, entity, data }`, and `parent` in a nested list: `uuid` the value to store,
 * `data` the item's content in the page's language, `entity` the list it is in, and `parent` the
 * item it is under. `q` finds the items whose field `searchIn`
 * holds it, ignoring case; `entity` narrows them to one list's. `parent` keeps a dependent list's
 * items under the item chosen in the field it depends on: a field whose list is nested in another,
 * as a country's provinces, given the country chosen. Pass `next` back as `cursor` for the page
 * after. `section` names the field's section where several sections have a field by that name.
 *
 * @param {{ schema: string, field: string, section?: string, parent?: string, q?: string, searchIn?: string,
 *   entity?: string, cursor?: string, limit?: number, signal?: AbortSignal }} options - `parent`: the
 *   chosen item's uuid, as the field it depends on stores it
 * @returns {Promise<{ status: 'ready'|'absent', items: object[], next: string|null, hasMore: boolean }>}
 */
export async function listChoices(options) {
  const { schema, field, section, parent, q, searchIn, entity, cursor, limit, signal } = withTypeName(options, 'listChoices')
  if (!schema) throw UniwebError.invalid('No Type', 'listChoices needs a schema, the type whose field offers the choices')
  if (!field) throw UniwebError.invalid('No Field', 'listChoices needs the field whose choices to list')
  const none = { status: 'absent', items: [], next: null, hasMore: false }
  const client = readingClient()
  if (!client) return none
  let list
  try {
    list = sectionOf(formOf(await definitionOf(client, schema, signal)), { schema, field, section })
  } catch (error) {
    if (error.kind === 'absent' || error.kind === 'auth') return none
    throw error
  }
  const query = {
    [SECTION_ITEMS.entity]: entity || undefined,
    [SECTION_ITEMS.parent]: parent || undefined,
    [SECTION_ITEMS.field]: q ? searchIn : undefined,
    [SECTION_ITEMS.q]: q || undefined,
    [SECTION_ITEMS.cursor]: cursor || undefined,
    [SECTION_ITEMS.limit]: limit ?? PAGE_SIZE,
    [PARAM.locale]: localeOf(client, undefined, 'listChoices'),
  }
  let body
  try {
    body = await send(client, 'GET', SECTION_ITEMS.route(list), { query, signal })
  } catch (error) {
    if (error.kind === 'absent' || error.kind === 'auth') return none
    throw error
  }
  const items = Array.isArray(body?.[SECTION_ITEMS.items]) ? body[SECTION_ITEMS.items] : []
  const next = typeof body?.[SECTION_ITEMS.next] === 'string' ? body[SECTION_ITEMS.next] : null
  return { status: 'ready', items, next, hasMore: next !== null }
}

/** The uuid of the section a field takes its choices from, from its type's definition. */
function sectionOf({ sections }, { schema, field, section }) {
  const found = sections
    .filter((s) => section == null || s.name === section || s.path === section)
    .flatMap((s) => s.fields.filter((f) => f.key === field))
  if (!found.length) throw UniwebError.invalid('Unknown Field', `${schema} has no field '${field}'${section ? ` in ${section}` : ''}`)
  if (found.length > 1) throw UniwebError.invalid('Ambiguous Field', `${schema} has several fields '${field}': name the section`)
  const list = found[0][SECTION_ITEMS.section]
  if (!list) throw UniwebError.invalid('No Choices', `${schema}'s field '${field}' takes its value from no list`)
  return list
}
