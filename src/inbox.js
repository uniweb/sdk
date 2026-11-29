/**
 * The viewer's inbox: what the engine sent them, such as an entry someone shared with them, how
 * many are unread, and marking them read or dismissing them. No React.
 *
 * There is no push: a badge asks for the count again now and then, and the list is read when a
 * person opens it.
 */
import { INBOX } from './engine.js'
import { readingClient, requireClient, send } from './client.js'
import { invalidate } from './cache.js'

/**
 * A page of the viewer's inbox, newest first, without the rows they dismissed.
 *
 * Each row is as the engine sends it: `{ id, kind, payload, read_at, created_at, … }`, `payload`
 * what it shows as it was when it was sent. A share is `kind: 'entity_shared'`, its payload `{
 * entity_uuid, entity_model, permission, actor_handle }`. The kinds grow, so draw those you know
 * and pass over the rest. Pass `next` back as `cursor` for the page after, while it isn't `null`.
 *
 * @param {{ onlyUnread?: boolean, cursor?: string, limit?: number, signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'absent', notifications: object[], next: string|null }>}
 *   `absent` on a site with no engine, or for a viewer who isn't signed in
 */
export async function listNotifications({ onlyUnread = false, cursor, limit, signal } = {}) {
  const none = { status: 'absent', notifications: [], next: null }
  const client = readingClient()
  if (!client) return none
  const query = { [INBOX.unread]: onlyUnread ? true : undefined, [INBOX.cursor]: cursor, [INBOX.limit]: limit }
  let body
  try {
    body = await send(client, 'GET', INBOX.list, { query, signal })
  } catch (error) {
    if (error.kind === 'auth') return none
    throw error
  }
  const rows = Array.isArray(body?.[INBOX.rows]) ? body[INBOX.rows] : []
  return { status: 'ready', notifications: rows.filter((row) => row?.[INBOX.dismissed] == null), next: body?.[INBOX.next] ?? null }
}

/**
 * How many rows of the viewer's inbox are neither read nor dismissed, for a badge.
 *
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'absent', unread: number }>}
 */
export async function countNotifications({ signal } = {}) {
  const client = readingClient()
  if (!client) return { status: 'absent', unread: 0 }
  try {
    const body = await send(client, 'GET', INBOX.count, { signal })
    return { status: 'ready', unread: typeof body?.[INBOX.unread] === 'number' ? body[INBOX.unread] : 0 }
  } catch (error) {
    if (error.kind === 'auth') return { status: 'absent', unread: 0 }
    throw error
  }
}

/** Mark one row read, by its `id`. The inbox kept on the page is read again. */
export async function markNotificationRead(id) {
  await act('POST', INBOX.read(id))
}

/** Dismiss one row, by its `id`: it leaves the inbox. */
export async function dismissNotification(id) {
  await act('POST', INBOX.dismiss(id))
}

/** Mark every row read. */
export async function markAllNotificationsRead() {
  await act('POST', INBOX.readAll)
}

async function act(method, route) {
  const client = requireClient()
  await send(client, method, route)
  invalidate(client, (spec) => spec.inbox === true)
}
