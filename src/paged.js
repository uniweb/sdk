/** A list the engine pages by `after`, read a page at a time or whole. No React. */
import { PAGED } from './engine.js'
import { send } from './client.js'
import { isElevated } from './elevation.js'
import { settledSession } from './session.js'

/**
 * A page of a list, or with `all` every page of it from there on.
 *
 * @param {object} client
 * @param {string} route
 * @param {{ rows: string, query: object, all?: boolean, after?: number|string, limit?: number, signal?: AbortSignal }} how -
 *   `rows`: the answer's key that holds them; `limit`: how many a page holds, the most it may where
 *   the list is read whole and it isn't said
 * @returns {Promise<{ rows: object[], next: number|string|null, body: object|null }>} `body`: the
 *   first page's answer, for what it says beside its rows
 */
export async function readPaged(client, route, { rows, query, all = false, after, limit, signal }) {
  const size = limit ?? (all ? PAGED.most : undefined)
  const ask = (from) => send(client, 'GET', route, { query: { ...query, [PAGED.limit]: size, [PAGED.after]: from }, signal })
  const rowsOf = (body) => (Array.isArray(body?.[rows]) ? body[rows] : [])
  const body = await ask(after)
  const read = [...rowsOf(body)]
  let next = body?.[PAGED.next] ?? null
  while (all && next !== null) {
    const page = await ask(next)
    read.push(...rowsOf(page))
    const further = page?.[PAGED.next] ?? null
    next = further === next ? null : further
  }
  return { rows: read, next, body }
}

/**
 * A list the engine gives only to someone who confirmed who they are. To anyone else it answers
 * with nothing in it, the same as a list with nothing to say, so that answer reads as `forbidden`
 * until the viewer confirms.
 *
 * @returns {Promise<{ status: 'ready'|'forbidden'|'absent', rows: object[], next: number|string|null }>}
 */
export async function readConfirmed(client, route, how) {
  let page
  try {
    page = await readPaged(client, route, how)
  } catch (error) {
    if (error.kind === 'auth') return { status: 'absent', rows: [], next: null }
    throw error
  }
  if (!page.rows.length && !isElevated((await settledSession()).viewer)) return { status: 'forbidden', rows: [], next: null }
  return { status: 'ready', rows: page.rows, next: page.next }
}
