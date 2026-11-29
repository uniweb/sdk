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
    calls.push({ method, path, query, headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined })
    if (!step) throw new Error(`replay: no step left for ${method} ${path}`)
    const want = step.request
    const wantQuery = Object.fromEntries(Object.entries(want.query ?? {}).map(([k, v]) => [k, String(v)]))
    if (want.method !== method || want.path !== path || canonical(wantQuery) !== canonical(query)) {
      throw new Error(
        `replay: "${step.label}" recorded ${want.method} ${want.path} ${JSON.stringify(wantQuery)}, ` +
          `and the client asked ${method} ${path} ${JSON.stringify(query)}`,
      )
    }
    const { status, headers, body } = step.response
    const text = status === 204 || body === undefined ? null : JSON.stringify(body)
    return new Response(text, { status, headers: { 'content-type': headers['content-type'] ?? 'application/json' } })
  }
  return Object.assign(fetchFn, { calls, left: () => steps.length - at })
}
