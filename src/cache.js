/**
 * What the client has read, kept for the visit in the site's own cache, its `Website`'s
 * `dataStore`, under keys that name the viewer. A hook observes a key, a write drops the reads it
 * changed, and a sign-out drops every read of the viewer's (`forgetViewer`). No React.
 */
import { deriveCacheKey } from '@uniweb/core'
import { viewerKey } from './client.js'

/**
 * The key one read of the current viewer's is kept under: the route and every qualifier of the
 * read, in one canonical order.
 *
 * @param {object} client
 * @param {string} route
 * @param {object} [qualifiers]
 * @returns {string}
 */
export function cacheKey(client, route, qualifiers = {}) {
  const query = Object.keys(qualifiers)
    .filter((name) => qualifiers[name] !== undefined && qualifiers[name] !== null)
    .sort()
    .map((name) => `${name}=${qualifiers[name]}`)
    .join('&')
  return deriveCacheKey({ url: `backend:${viewerKey(client)}:${route}${query ? `?${query}` : ''}` })
}

/**
 * The key of a read whose answer is the same for every visitor, signed in or not, such as the
 * sign-in options: kept once for the page, whoever signs in or out.
 *
 * @param {string} route
 * @returns {string}
 */
export function everyoneKey(route) {
  return deriveCacheKey({ url: `backend:everyone:${route}` })
}

/**
 * Read through the cache: what is kept answers at once, and a read not kept runs once however
 * many ask while it is in flight. An answer that lands after its viewer signed out is not kept.
 * A read still in flight when a change drops it (`invalidate`) runs again once it lands: what it
 * answers was asked before the change, such as a list refused before the viewer confirmed who they
 * are, and keeping it would show that until a reload.
 *
 * @param {object} client
 * @param {string} key - from `cacheKey`
 * @param {() => Promise<*>} run
 * @param {object} spec - what the read was of: `{ schema, uuid }` for an entry, `{ schema, list: true }`
 *   for a list, so a write can drop it
 * @returns {Promise<*>}
 */
export function load(client, key, run, spec) {
  const store = client.website?.dataStore
  if (store?.has(key)) return Promise.resolve(store.get(key).data)
  const pending = client.inflight.get(key)
  if (pending) return pending.read
  const viewer = viewerKey(client)
  const flight = { read: null, spec, stale: false }
  // Asked before a change that dropped it: read again, under the same key.
  const again = () => {
    if (client.inflight.get(key) === flight) client.inflight.delete(key)
    return load(client, key, run, spec)
  }
  flight.read = run()
    .then(
      (data) => {
        if (flight.stale) return again()
        if (viewerKey(client) === viewer && client.inflight.get(key) === flight) {
          store?.set(key, { data, at: Date.now() })
          client.keys.set(key, spec)
        }
        return data
      },
      (error) => {
        if (flight.stale) return again()
        throw error
      }
    )
    .finally(() => {
      if (client.inflight.get(key) === flight) client.inflight.delete(key)
    })
  client.inflight.set(key, flight)
  return flight.read
}

/** What is kept under a key, or `null`. */
export function kept(client, key) {
  return client.website?.dataStore?.get(key) ?? null
}

/**
 * Drop the kept reads a write changed, so whatever shows them reads again. The change log, which
 * any write to an entry adds to, is among them whatever the write.
 *
 * @param {object} client
 * @param {(spec: object, data: *) => boolean} changed - given what each read was of, and what it holds
 */
export function invalidate(client, changed) {
  const store = client.website?.dataStore
  const dropped = (spec, data) => spec.changeLog === true || changed(spec, data)
  for (const [key, spec] of client.keys) {
    if (!dropped(spec, store?.get(key)?.data)) continue
    store?.delete(key)
    client.inflight.delete(key)
    client.keys.delete(key)
  }
  // A read in flight has nothing kept yet, and whoever waits on it waits on its answer: it is read
  // again once it lands (`load`).
  for (const flight of client.inflight.values()) {
    if (dropped(flight.spec, undefined)) flight.stale = true
  }
}
