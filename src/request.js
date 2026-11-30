/** The escape hatch: one request to the site's engine by its route. */
import { UNSAFE } from './engine.js'
import { requireClient, send } from './client.js'
import { invalidate } from './cache.js'

/**
 * Reach what the SDK doesn't wrap yet: one request to the site's engine, by its route. Discouraged,
 * never forbidden: a named function is what a page should call, and this is for when the engine
 * offers something the SDK has no function for yet. After a write (`POST`, `PUT`, `PATCH` or
 * `DELETE`), every read kept on the page is read again, since what it changed is the engine's to
 * know; a type's definition stays.
 *
 * @param {string} method
 * @param {string} path - the engine's route, such as `/entities`
 * @param {{ query?: object, body?: *, signal?: AbortSignal }} [options]
 * @returns {Promise<*>} the answer's body
 * @throws {UniwebError}
 */
export async function request(method, path, { query, body, signal } = {}) {
  const client = requireClient()
  const answer = await send(client, method, path, { query, body, signal })
  if (UNSAFE.has(String(method).toUpperCase())) invalidate(client, (spec) => spec.definition !== true)
  return answer
}
