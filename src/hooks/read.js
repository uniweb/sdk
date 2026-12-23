/**
 * The read every read hook makes: a key in the site's cache, read once for every component that
 * shows it, kept for the visit, and read again when a write drops it.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getClient, subscribe } from '../client.js'
import { readSession } from '../session.js'
import { load } from '../cache.js'
import { UniwebError } from '../errors.js'

const nothing = () => () => {}
const none = () => null

/** How long an answer is as good as asking again, in ms: a component beside another, a screen left and come back to. */
const RECENT = 10_000

/**
 * @param {object} how
 * @param {(client: object) => string|null} how.keyOf - the read's key for the current viewer, or
 *   `null` when there is nothing to ask
 * @param {() => Promise<object>} how.run - the read, answering `{ status, … }`
 * @param {object} how.spec - what the read is of, so a write can drop it
 * @param {boolean} [how.anyone] - the answer is the same for every visitor: read at once, the
 *   session or no session
 * @param {boolean} [how.afresh] - the answer changes as other people act, which nothing tells this
 *   page: a component that comes to show it reads it again, and shows the kept answer meanwhile
 * @returns {{ answer: object|null, error: Error|null, waiting: boolean, refreshing: boolean, refresh: () => void, active: boolean }}
 */
export function useRead({ keyOf, run, spec, anyone = false, afresh = false }) {
  const client = getClient()
  const listen = useCallback((listener) => (client ? subscribe(client, listener) : () => {}), [client])
  const sessionOf = client ? () => client.session : none
  const session = useSyncExternalStore(client ? listen : nothing, sessionOf, sessionOf)
  // A read waits for the session, so what it answers is kept under the viewer it is for; one whose
  // answer is everyone's reads at once.
  const engine = Boolean(client && client.base !== null)
  const settled = engine && (anyone || (session && session.status !== 'loading'))
  const active = settled && (anyone || session.status === 'authenticated')
  const key = active ? keyOf(client) : null
  const store = client?.website?.dataStore ?? null

  const watch = useCallback((listener) => (key && store ? store.subscribe(key, listener) : () => {}), [store, key])
  const entryOf = () => (key && store ? store.get(key) : null)
  const entry = useSyncExternalStore(watch, entryOf, entryOf)
  const kept = useKept(key, entry)
  const [failure, setFailure] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!anyone && client && client.base !== null && session?.status === 'loading') readSession()
  }, [anyone, client, session?.status])

  // Once, as the component comes to show the key: dropping the kept answer has whoever shows it read
  // again, this component included. One read a moment ago is left.
  useEffect(() => {
    const held = afresh && key && store ? store.get(key) : null
    if (!held || Date.now() - held.at < RECENT) return
    store.delete(key)
    client.keys.delete(key)
  }, [afresh, client, store, key])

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

/**
 * A read hook's answer, from its read: the answer as the read gave it, with `error`, `refreshing`
 * and `refresh` beside it, or `loading`, `absent` or `error` with `empty` in its place.
 *
 * @param {object} read - `useRead`'s
 * @param {Error|null} refused - a refusal made before anything was asked, rendered as the error
 * @param {boolean} wanted - whether the hook was given what it reads
 * @param {object} empty - the answer's other keys while there is none
 */
export function stateOf(read, refused, wanted, empty) {
  const { answer, error, waiting, refreshing, refresh } = read
  if (refused && wanted) return { ...empty, status: 'error', error: refused, refreshing: false, refresh }
  if (!wanted) return { ...empty, status: 'absent', error: null, refreshing: false, refresh }
  if (error) return { ...empty, status: 'error', error, refreshing: false, refresh }
  if (answer) return { ...answer, error: null, refreshing, refresh }
  if (waiting || read.active) return { ...empty, status: 'loading', error: null, refreshing: false, refresh }
  return { ...empty, status: 'absent', error: null, refreshing: false, refresh }
}

/**
 * A page after the first, from a read's answer. One refused, as to a viewer whose confirmation of
 * who they are ended since the first, is a failed page: with no rows and no `next`, it would read
 * as the last.
 *
 * @param {object} answer - the read's, `{ status, next, … }`
 * @param {string} rows - its key that holds them
 * @returns {{ rows: object[], next: * }}
 */
export function laterPage(answer, rows) {
  if (answer.status !== 'ready') throw new UniwebError({ title: 'Page Refused', detail: `the page after reads as ${answer.status}`, kind: answer.status })
  return { rows: answer[rows], next: answer.next }
}

const NO_PAGES = { first: null, rows: [], next: undefined, loadingMore: false, moreError: null }

/**
 * The pages after a read's first, kept until the first is read again. `rows` is every row read
 * so far, `next` the cursor of the page after, and `more()` reads that page: `loadingMore` while
 * it is out, and `moreError` when it failed, which `more()` keeps rather than throws.
 *
 * @param {{ first: object[]|null, next: *, page: (cursor: *) => Promise<{ rows: object[], next: * }> }} how -
 *   `first`: the first page's rows once read; `next`: its cursor; `page`: reads the page at a cursor
 */
export function useMorePages({ first, next: firstNext, page }) {
  const [later, setLater] = useState(NO_PAGES)
  const mine = later.first === first ? later : { ...NO_PAGES, first }
  const next = mine.next === undefined ? (firstNext ?? null) : mine.next
  const more = useCallback(async () => {
    if (!first || next == null || mine.loadingMore) return
    setLater({ ...mine, first, loadingMore: true, moreError: null })
    try {
      const got = await page(next)
      setLater((held) => {
        const base = held.first === first ? held : { ...NO_PAGES, first }
        return { first, rows: [...base.rows, ...got.rows], next: got.next ?? null, loadingMore: false, moreError: null }
      })
    } catch (error) {
      setLater((held) => ({ ...(held.first === first ? held : { ...NO_PAGES, first }), loadingMore: false, moreError: error }))
    }
  }, [first, next, mine, page])
  const rows = first ? (mine.rows.length ? [...first, ...mine.rows] : first) : null
  return { rows, next, more, loadingMore: mine.loadingMore, moreError: mine.moreError }
}
