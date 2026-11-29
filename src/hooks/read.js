/**
 * The read every read hook makes: a key in the site's cache, read once for every component that
 * shows it, kept for the visit, and read again when a write drops it.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getClient, subscribe } from '../client.js'
import { readSession } from '../session.js'
import { load } from '../cache.js'

const nothing = () => () => {}
const none = () => null

/**
 * @param {object} how
 * @param {(client: object) => string|null} how.keyOf - the read's key for the current viewer, or
 *   `null` when there is nothing to ask
 * @param {() => Promise<object>} how.run - the read, answering `{ status, … }`
 * @param {object} how.spec - what the read is of, so a write can drop it
 * @returns {{ answer: object|null, error: Error|null, waiting: boolean, refreshing: boolean, refresh: () => void, active: boolean }}
 */
export function useRead({ keyOf, run, spec }) {
  const client = getClient()
  const listen = useCallback((listener) => (client ? subscribe(client, listener) : () => {}), [client])
  const sessionOf = client ? () => client.session : none
  const session = useSyncExternalStore(client ? listen : nothing, sessionOf, sessionOf)
  // A read waits for the session, so what it answers is kept under the viewer it is for.
  const settled = Boolean(client && client.base !== null && session && session.status !== 'loading')
  const active = settled && session.status === 'authenticated'
  const key = active ? keyOf(client) : null
  const store = client?.website?.dataStore ?? null

  const watch = useCallback((listener) => (key && store ? store.subscribe(key, listener) : () => {}), [store, key])
  const entryOf = () => (key && store ? store.get(key) : null)
  const entry = useSyncExternalStore(watch, entryOf, entryOf)
  const kept = useKept(key, entry)
  const [failure, setFailure] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (client && client.base !== null && session?.status === 'loading') readSession()
  }, [client, session?.status])

  useEffect(() => {
    if (!key || entry) return undefined
    let live = true
    load(client, key, run, spec).catch((error) => {
      if (live) setFailure({ key, error })
    })
    return () => {
      live = false
    }
    // The key holds everything the read is of; `run` is the same read for the same key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, key, entry, attempt])

  const refresh = useCallback(() => {
    if (key && store) {
      store.delete(key)
      client.keys.delete(key)
    }
    setFailure(null)
    setAttempt((n) => n + 1)
  }, [client, store, key])

  const error = failure?.key === key ? failure.error : null
  return {
    answer: entry?.data ?? (error ? null : (kept?.data ?? null)),
    error,
    waiting: Boolean(client && client.base !== null && !settled),
    refreshing: !entry && !error && Boolean(kept),
    refresh,
    active,
  }
}

/** The last answer under the same key, shown while it is read again. */
function useKept(key, entry) {
  const last = useRef(null)
  if (entry) last.current = { key, entry }
  else if (!key || last.current?.key !== key) last.current = null
  return entry ?? last.current?.entry ?? null
}
