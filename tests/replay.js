/**
 * A `fetch` that answers from a tape: each request with the next of the steps named, after checking
 * the request is the one that step recorded. A request the steps don't hold next fails the test.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'recordings')

/** A tape by its scenario's name. */
export function tape(name) {
  return JSON.parse(readFileSync(join(DIR, `${name}.json`), 'utf8'))
}

/** The base a test site is handed for its engine, as a hosted site is. */
export const BASE = '/_api'
/** A site whose host offers it an engine. */
export const WITH_ENGINE = { config: { services: { backend: { endpoint: BASE } } } }
/** A site with no engine, the ordinary case. */
export const WITHOUT_ENGINE = { config: {} }

/** A query in one order: the order of its parameters means nothing. */
const canonical = (query) => JSON.stringify(Object.entries(query).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

/**
 * @param {object} recording - a tape
 * @param {...string} labels - the steps to answer with, in the order they are asked
 * @returns {Function & { calls: object[], left: () => number }}
 */
export function answering(recording, ...labels) {
  const steps = labels.map((label) => {
    const step = recording.steps.find((s) => s.label === label)
    if (!step) throw new Error(`replay: ${recording.scenario} has no step "${label}"`)
    return step
  })
  let at = 0
  const calls = []
  async function fetchFn(url, init = {}) {
    const step = steps[at++]
    const method = init.method ?? 'GET'
    const u = new URL(url, 'https://site.test')
    const path = u.pathname.slice(BASE.length)
    const query = Object.fromEntries(u.searchParams)
    // A JSON body as an object; a file sent as it is, as its text.
    let sent = init.body
    if (typeof sent === 'string') {
      try {
        sent = JSON.parse(sent)
      } catch {}
    } else if (typeof sent?.text === 'function') sent = await sent.text()
    calls.push({ method, path, query, headers: init.headers ?? {}, body: sent })
    if (!step) throw new Error(`replay: no step left for ${method} ${path}`)
    const want = step.request
    // A step sent to an address the engine gave, such as a file's bytes, is matched by that address's path.
    const wantPath = want.url !== undefined ? new URL(want.url.replace(/\{origin[^}]*\}/, 'https://site.test')).pathname.slice(BASE.length) : want.path
    const wantQuery = Object.fromEntries(Object.entries(want.query ?? {}).map(([k, v]) => [k, String(v)]))
    if (want.method !== method || wantPath !== path || canonical(wantQuery) !== canonical(query)) {
      throw new Error(
        `replay: "${step.label}" recorded ${want.method} ${wantPath} ${JSON.stringify(wantQuery)}, ` +
          `and the client asked ${method} ${path} ${JSON.stringify(query)}`,
      )
    }
    const { status, headers, body, base64 } = step.response
    const text = status === 204 || body === undefined ? null : JSON.stringify(body)
    const kept = { 'content-type': headers['content-type'] ?? 'application/json' }
    if (headers['content-disposition']) kept['content-disposition'] = headers['content-disposition']
    if (headers['x-uniweb-error']) kept['x-uniweb-error'] = headers['x-uniweb-error']
    // A file answered as it is, such as an export's, is its text, or one read back from its address,
    // its bytes; anything else, its JSON.
    if (base64 !== undefined) return new Response(Buffer.from(base64, 'base64'), { status, headers: kept })
    const answer = typeof body === 'string' && !/json/i.test(kept['content-type']) ? body : text
    return new Response(answer, { status, headers: kept })
  }
  return Object.assign(fetchFn, { calls, left: () => steps.length - at })
}
