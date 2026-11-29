/**
 * Every engine fact the SDK relies on, each beside the tape step that shows the engine answering
 * it (`tests/recordings/<scenario>.json`, then the step's label). Nothing here is exported from the
 * package: a foundation works in the developer's words and never sees a route.
 */

/**
 * Methods that change state. A cookie-authenticated engine takes one only with the CSRF header,
 * any value, and refuses it without as `403 CSRF Header Required`
 * (session › a write without the CSRF header).
 */
export const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
export const CSRF_HEADER = 'x-uniweb-csrf'

/** The session's routes. */
export const AUTH = {
  /**
   * The viewer as the engine knows them: `{ account, roles, workspace, capabilities }`, or `401`
   * with no one signed in. It takes no parameter: `?locale=` is a `400` (session › the session,
   * signed in · anonymous · with a parameter the route does not take).
   */
  me: '/auth/me',
  /** `204`, and the session is gone: `/auth/me` answers `401` after (session › signing out). */
  logout: '/auth/logout',
}

/** Titles that say more than their status. */
export const TITLE = {
  /** session › a write without the CSRF header */
  csrf: 'CSRF Header Required',
}

/**
 * The item's current token, on a write refused because the item changed since it was read:
 * `409 Conflict` with `item_id` and `current_updated_at`. Every other `409` carries no token
 * (entries › the same write, now stale · the same create again · a second item of a single
 * section).
 */
export const CONFLICT_TOKEN = 'current_updated_at'
