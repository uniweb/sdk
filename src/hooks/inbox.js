/**
 * The viewer's inbox in a component: the unread count, a badge's, and the rows, an inbox's.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { INBOX } from '../engine.js'
import { cacheKey } from '../cache.js'
import { countNotifications, dismissNotification, listNotifications, markAllNotificationsRead, markNotificationRead } from '../inbox.js'
import { useWork } from './action.js'
import { stateOf, useMorePages, useRead } from './read.js'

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
  const pages = useMorePages({
    first: rows.status === 'ready' ? rows.notifications : null,
    next: rows.next,
    page: async (cursor) => {
      const got = await listNotifications({ onlyUnread, limit, cursor })
      return { rows: got.notifications, next: got.next }
    },
  })

  const work = useWork()
  const act = (call) => work.act(async () => {
    await call()
  })

  const status = list ? rows.status : count.status
  return {
    status,
    unread: count.unread,
    notifications: pages.rows ?? NONE,
    next: pages.next,
    more: pages.more,
    loadingMore: pages.loadingMore,
    moreError: pages.moreError,
    error: list ? rows.error : count.error,
    markRead: (id) => act(() => markNotificationRead(id)),
    dismiss: (id) => act(() => dismissNotification(id)),
    markAllRead: () => act(() => markAllNotificationsRead()),
    working: work.working,
    actionError: work.actionError,
    refresh: () => {
      counted.refresh()
      if (list) listed.refresh()
    },
  }
}
