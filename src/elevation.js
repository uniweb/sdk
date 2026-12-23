/**
 * Confirming who the viewer is, to act through what they hold beyond reading. No React.
 *
 * On a site's engine a session reads everything its account's teams and roles reach, and changes
 * nothing through them until the viewer confirms who they are: a team that edits every entry of a
 * type reads them until then. Their own entries they edit, delete and share as always. The
 * confirmation lasts a while the engine decides, and the session says until when
 * (`viewer.elevation.until`).
 */
import { AUTH, CODE, ELEVATION, SIGN_IN } from './engine.js'
import { requireClient, send } from './client.js'
import { invalidate } from './cache.js'
import { currentSession, refreshSession } from './session.js'
import { UniwebError } from './errors.js'

/**
 * Whether the viewer acts through their roles now: their confirmation of who they are holds, or
 * their session is asked for none, as the one the Solution Owner Console's handoff makes for a site's
 * owner is, and acts in full. On the site's own pages the owner confirms, as every member does.
 *
 * @param {object|null} [viewer] - the session's viewer; the current one by default
 * @param {number} [now]
 * @returns {boolean}
 */
export function isElevated(viewer = currentSession().viewer, now = Date.now()) {
  if (!viewer) return false
  const elevation = viewer[ELEVATION.me]
  if (elevation == null) return true
  const until = elevation[ELEVATION.until]
  return typeof until === 'string' && Date.parse(until) > now
}

/**
 * Whether the viewer holds something that waits on their confirming who they are: a team's reach, or
 * a role's, and no confirmation that holds now.
 *
 * @param {object|null} viewer
 * @returns {boolean}
 */
export function mayConfirm(viewer) {
  return viewer?.[ELEVATION.me]?.[ELEVATION.available] === true && !isElevated(viewer)
}

/**
 * Confirm who the viewer is with their password, and for an account with a second factor the code
 * its authenticator app shows. The session is read again, and so is every entry and list kept on
 * the page.
 *
 * @param {{ password: string, code?: string }} credentials
 * @returns {Promise<{ until: string|null }>} when the confirmation ends
 * @throws {UniwebError} `auth` for a wrong password; the session is read again first, so one that
 *   ended shows as signed out, and one still signed in means the password was refused
 */
export async function elevate({ password, code } = {}) {
  const client = requireClient()
  if (typeof password !== 'string' || !password) throw UniwebError.invalid('No Password', 'elevate needs the account’s password')
  const body = { [SIGN_IN.password]: password }
  if (code != null && String(code).trim()) body[CODE.code] = String(code).trim()
  let answer
  try {
    answer = await send(client, 'POST', AUTH.elevation, { body, onUnauthorized: 'ignore' })
  } catch (error) {
    if (error.status === 401) await refreshSession()
    throw error
  }
  await mayDoChanged(client)
  return { until: answer?.[ELEVATION.answer] ?? null }
}

/**
 * Mail the viewer a code that confirms who they are, for this session alone, to their account's
 * own address. Offer it where `viewer.elevation.email_code` is true, an account made by a code
 * among them, since it has no password. The code waits on the client, so `elevateWithCode`
 * finishes the newest one asked.
 *
 * @returns {Promise<{ expiresAt: string|null, resendAfterSeconds: number|null }>}
 * @throws {UniwebError} `rate-limited` for an address sent too many codes, with
 *   `extensions.retry_after_seconds`, and `disabled` on a site with no engine
 */
export async function requestElevationCode() {
  const client = requireClient()
  const answer = await send(client, 'POST', AUTH.elevateCode)
  client.elevationChallenge = answer?.[CODE.challenge] ?? null
  const wait = answer?.[CODE.resendAfter]
  return { expiresAt: answer?.[CODE.expiresAt] ?? null, resendAfterSeconds: typeof wait === 'number' ? wait : null }
}

/**
 * Confirm who the viewer is with the code `requestElevationCode` mailed. The session is read
 * again, and so is every entry and list kept on the page, since what the viewer may do to each
 * changed.
 *
 * @param {{ code: string }} fields
 * @returns {Promise<{ until: string|null }>} when the confirmation ends
 * @throws {UniwebError} `invalid` with `reason: 'email_code_wrong'` and
 *   `extensions.tries_left` for a wrong code; `invalid` for no code asked on this page
 */
export async function elevateWithCode({ code } = {}) {
  const client = requireClient()
  const challenge = client.elevationChallenge
  if (!challenge) throw UniwebError.invalid('No Code Asked', 'elevateWithCode finishes a code asked for first, with requestElevationCode()')
  const typed = String(code ?? '').trim()
  if (!typed) throw UniwebError.invalid('No Code', 'elevateWithCode needs the code the viewer typed')
  const answer = await send(client, 'POST', AUTH.elevateConfirm, { body: { [CODE.challenge]: challenge, [CODE.code]: typed } })
  client.elevationChallenge = null
  await mayDoChanged(client)
  return { until: answer?.[ELEVATION.answer] ?? null }
}

/**
 * End the confirmation before its time. The session is read again, and every entry and list kept
 * on the page.
 *
 * @returns {Promise<{ until: null }>}
 */
export async function lower() {
  const client = requireClient()
  await send(client, 'DELETE', AUTH.elevation)
  await mayDoChanged(client)
  return { until: null }
}

/** What the viewer may do to each entry changed: read the session again, and every read but a definition. */
async function mayDoChanged(client) {
  invalidate(client, (spec) => spec.definition !== true)
  await refreshSession()
}
