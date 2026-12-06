/**
 * The files a member attached in a conversation, uploaded where a tool's items or ops name them. No
 * React.
 */
import { isObject } from './shape.js'
import { uploadFiles } from './uploads.js'

/** Whether a value is a file the member attached, as their turn shows it: `{ name, kind, file }`. */
export function isAttached(value) {
  return isObject(value) && typeof value.name === 'string' && typeof Blob !== 'undefined' && value.file instanceof Blob
}

/**
 * Items, or the ops of a write, with each file the member attached that they hold uploaded, and the
 * address it is served from in its place, as an entry stores a file. A file named in several places
 * is uploaded once. Nothing is uploaded where they hold none, and they are answered as they are.
 *
 * ```js
 * run: async (draft, { handles, files, confirm }) => {
 *   const { items, problems } = await itemsOfDraft(definition, draft, { handles, files })
 *   if (problems.length) throw new Error(`Not saved:\n${problems.join('\n')}`)
 *   if (!(await confirm({ items }))) return 'Not saved: the member cancelled it.'
 *   const uuid = uuidv7()
 *   await createEntity({ schema: '@/course', uuid, items: await uploadAttached(items) })
 *   return `Saved ${handles.of(uuid)}.`
 * }
 * ```
 *
 * @param {Array<object>} items - as `itemsOfDraft` makes them, or ops as `writeItems` takes them
 * @param {object} [options]
 * @param {string} [options.entity] - the entry the files are for, as `uploadFiles` takes it: left out
 *   for an entry not made yet, whose files are the member's own
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<Array<object>>}
 * @throws {UniwebError} as `uploadFiles` refuses, such as `full` for storage that is full
 */
export async function uploadAttached(items, { entity, signal } = {}) {
  const found = new Set()
  collect(items, found)
  if (!found.size) return items
  const attached = [...found]
  const uploaded = await uploadFiles(
    attached.map((each) => each.file),
    { ...(entity != null ? { entity } : {}), signal },
  )
  const addresses = new Map(attached.map((each, i) => [each, uploaded[i].url]))
  return replaced(items, addresses)
}

function collect(value, found) {
  if (isAttached(value)) found.add(value)
  else if (Array.isArray(value)) for (const each of value) collect(each, found)
  else if (isObject(value)) for (const each of Object.values(value)) collect(each, found)
}

function replaced(value, addresses) {
  if (isAttached(value)) return addresses.get(value)
  if (Array.isArray(value)) return value.map((each) => replaced(each, addresses))
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, replaced(each, addresses)]))
  return value
}
