/**
 * The viewer's inbox in a component: the unread count, a badge's, and the rows, an inbox's.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { INBOX } from '../engine.js'
import { cacheKey } from '../cache.js'
import { countNotifications, dismissNotification, listNotifications, markAllNotificationsRead, markNotificationRead } from '../inbox.js'
import { stateOf, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * The viewer's inbox: how many rows are unread, the newest page of them, and marking them read or
 * dismissing them.
 *
 * ```jsx
 * function Bell() {
 *   const { unread } = useNotifications({ every: 60_000, list: false })
 *   return unread ? <span className="badge">{unread}</span> : null
 * }
 * ```
 *
 * - **`unread`**: rows neither read nor dismissed. `every` (milliseconds) reads it again on that
 *   cadence while the page is visible, since nothing is pushed; `0`, the default, reads it once.
 * - **`notifications`**: the newest page, each row as the engine sends it (`listNotifications`),
 *   with what was dismissed left out. `more()` reads the next page onto it while `next` isn't
 *   `null`. `list: false` reads no rows, for a badge; `onlyUnread` lists only the unread.
 * - **`markRead(id)`**, **`dismiss(id)`**, **`markAllRead()`**: the count and the rows are read
 *   again after each. `working` is true while one is out, and `actionError` holds the last refusal.
 *
 * @param {{ every?: number, list?: boolean, onlyUnread?: boolean, limit?: number }} [options]
 */
export function useNotifications({ every = 0, list = true, onlyUnread = false, limit } = {}) {
  const counted = useRead({
    keyOf: (client) => cacheKey(client, INBOX.count),
    run: () => countNotifications(),
    spec: { inbox: true },
  })
  const listed = useRead({
    keyOf: (client) => (list ? cacheKey(client, INBOX.list, { onlyUnread, limit }) : null),
    run: () => listNotifications({ onlyUnread, limit }),
    spec: { inbox: true },
  })
  const count = stateOf(counted, null, true, { unread: 0 })
  const rows = stateOf(listed, null, list, { notifications: NONE, next: null })

  // Reading again on a cadence, while the page shows.
  const refreshCount = useRef(counted.refresh)
  refreshCount.current = counted.refresh
  useEffect(() => {
    if (!(every > 0)) return undefined
    const timer = setInterval(() => {
      if (globalThis.document?.visibilityState !== 'hidden') refreshCount.current()
    }, every)
    return () => clearInterval(timer)
  }, [every])

  // The pages after the first, kept until the first is read again.
  const [later, setLater] = useState({ first: null, rows: [], next: undefined })
  const first = rows.status === 'ready' ? rows.notifications : null
  const pages = later.first === first ? later : { first, rows: [], next: undefined }
  const next = pages.next === undefined ? (rows.next ?? null) : pages.next
  const more = useCallback(async () => {
    if (!first || !next) return
    const page = await listNotifications({ onlyUnread, limit, cursor: next })
    setLater((held) => {
      const base = held.first === first ? held : { first, rows: [], next: undefined }
      return { first, rows: [...base.rows, ...page.notifications], next: page.next }
    })
  }, [first, next, onlyUnread, limit])

  const [work, setWork] = useState({ working: false, error: null })
  const act = useCallback(async (call) => {
    setWork({ working: true, error: null })
    try {
      await call()
      setWork({ working: false, error: null })
    } catch (error) {
      setWork({ working: false, error })
      throw error
    }
  }, [])

  const status = list ? rows.status : count.status
  return {
    status,
    unread: count.unread,
    notifications: first ? (pages.rows.length ? [...first, ...pages.rows] : first) : NONE,
    next,
    more,
    error: list ? rows.error : count.error,
    markRead: (id) => act(() => markNotificationRead(id)),
    dismiss: (id) => act(() => dismissNotification(id)),
    markAllRead: () => act(() => markAllNotificationsRead()),
    working: work.working,
    actionError: work.error,
    refresh: () => {
      counted.refresh()
      if (list) listed.refresh()
    },
  }
}
