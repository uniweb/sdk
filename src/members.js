/**
 * Becoming a member and signing in: signing up with a password, confirming the address from the
 * mailed link, signing in by password, by an emailed code or by the link beside it, and resetting
 * a password. No React.
 *
 * The session is the engine's cookie. After a sign-in the session is read again, so `useSession`
 * and every read of the viewer's follow.
 */
import { AUTH, CODE, MAILED_LINKS, SECOND_FACTOR, SIGN_IN } from './engine.js'
import { getClient, report, requireClient, send } from './client.js'
import { refreshSession } from './session.js'
import { UniwebError } from './errors.js'

function needs(value, caller, what) {
  if (typeof value !== 'string' || !value.trim()) throw UniwebError.invalid('Missing', `${caller} needs ${what}`)
  return value.trim()
}

/** After a sign-in: the session read again, and the site's tracking told. */
async function signedIn(client) {
  const session = await refreshSession()
  const ok = session.status === 'authenticated'
  if (ok) report(client, 'engagement', 'sign_in')
  return { ok, viewer: session.viewer, challenge: null }
}

/**
 * A sign-in's answer: signed in, or the account's second factor asked, its challenge kept on the
 * client for `completeChallenge`.
 */
async function afterSignIn(client, answer) {
  if (answer?.[SECOND_FACTOR.status] === SECOND_FACTOR.totp) {
    client.factorChallenge = answer[CODE.challenge] ?? null
    return { ok: false, viewer: null, challenge: { kind: 'totp' } }
  }
  return signedIn(client)
}

/**
 * How visitors may sign in and sign up here, as the site's owner set it: `{ providers, signup,
 * email, email_sign_in, password: { min_length }, email_code: { length, lifetime_minutes } }`, the
 * same for every visitor, signed in or not. `password` and `email_code` are there only while those
 * ways are offered.
 *
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'absent', options: object|null }>} `absent` on a site with no engine
 */
export async function readSignInOptions({ signal } = {}) {
  const client = getClient()
  if (!client || client.base === null) return { status: 'absent', options: null }
  return { status: 'ready', options: await send(client, 'GET', AUTH.options, { signal, onUnauthorized: 'ignore' }) }
}

/**
 * Sign in with a password. `username` is the account's username, its handle or its address. For
 * an account with a second factor, the answer is `challenge: { kind: 'totp' }` and no session yet:
 * ask for the code the person's authenticator app shows, and finish with `completeChallenge`.
 *
 * @param {{ username: string, password: string }} credentials
 * @returns {Promise<{ ok: boolean, viewer: object|null, challenge: { kind: 'totp' }|null }>}
 * @throws {UniwebError} `auth` for a wrong password or an unknown account, one answer for both;
 *   `forbidden` with `reason: 'email_not_verified'` for an address not yet confirmed
 */
export async function signIn({ username, password } = {}) {
  const client = requireClient()
  const body = { [SIGN_IN.username]: needs(username, 'signIn', 'a username'), [SIGN_IN.password]: needs(password, 'signIn', 'a password') }
  return afterSignIn(client, await send(client, 'POST', AUTH.login, { body, onUnauthorized: 'ignore' }))
}

/**
 * Finish a sign-in that asked for the account's second factor (`signIn` or `confirmEmailCode`
 * answered `challenge`), with the code the person's authenticator app shows.
 *
 * @param {string} code
 * @returns {Promise<{ ok: boolean, viewer: object|null, challenge: null }>}
 * @throws {UniwebError} `auth` for a wrong code, which ends the attempt: the sign-in starts again;
 *   `invalid` where no sign-in asked for a code
 */
export async function completeChallenge(code) {
  const client = requireClient()
  const challenge = client.factorChallenge
  if (!challenge) throw UniwebError.invalid('No Challenge', 'completeChallenge finishes a sign-in that asked for a second factor, from signIn() or confirmEmailCode()')
  const body = { [CODE.challenge]: challenge, [CODE.code]: needs(String(code ?? ''), 'completeChallenge', 'the code') }
  // One try: a wrong code spends the challenge.
  client.factorChallenge = null
  await send(client, 'POST', AUTH.challenge, { body, onUnauthorized: 'ignore' })
  return signedIn(client)
}

/**
 * Sign up with a password. The engine mails a link to confirm the address, and the account signs
 * in once it is confirmed (`verifyEmail`). It answers the same for an address already taken, so it
 * never says who has an account here. A `username` chosen here is one the member then signs in by,
 * and `displayName` is the person's name, as `viewer.account.display_name` shows it.
 *
 * @param {{ email: string, password: string, username?: string, displayName?: string }} fields
 * @returns {Promise<object>} the engine's answer, `{ status: 'verification_required', email }`
 * @throws {UniwebError} `invalid` with `reason: 'password_too_short'` and `extensions.min_length`,
 *   and for a name empty or past 100 characters; `rule` with `reason: 'username_taken'` for a
 *   username another account holds
 */
export async function signUp({ email, password, username, displayName } = {}) {
  const client = requireClient()
  const body = { [SIGN_IN.email]: needs(email, 'signUp', 'an address'), [SIGN_IN.password]: needs(password, 'signUp', 'a password') }
  if (username != null && String(username).trim()) body[SIGN_IN.username] = String(username).trim()
  if (displayName != null) body[SIGN_IN.displayName] = String(displayName)
  const answer = await send(client, 'POST', AUTH.register, { body, onUnauthorized: 'ignore' })
  report(client, 'conversion', 'sign_up')
  return answer
}

/**
 * Mail the confirmation link again, for an account that signed up and lost it. It answers the same
 * whatever the credentials, so it says nothing about which accounts exist.
 *
 * @param {{ username: string, password: string }} credentials
 */
export async function resendVerification({ username, password } = {}) {
  const client = requireClient()
  const body = { [SIGN_IN.username]: needs(username, 'resendVerification', 'a username or address'), [SIGN_IN.password]: needs(password, 'resendVerification', 'the password') }
  return send(client, 'POST', AUTH.verifyAgain, { body, onUnauthorized: 'ignore' })
}

/**
 * Confirm an address with the token of the link the engine mailed (`readMailedLink`). The account
 * may then sign in; it starts no session.
 *
 * @param {string} token
 * @returns {Promise<{ verified: true }>}
 * @throws {UniwebError} `invalid` for a link used or expired
 */
export async function verifyEmail(token) {
  const client = requireClient()
  return send(client, 'GET', AUTH.verify, { query: { [SIGN_IN.token]: needs(token, 'verifyEmail', "the link's token") }, onUnauthorized: 'ignore' })
}

/**
 * Mail a code that signs in, to an address; for an address no account holds, where the site lets
 * anyone sign up, it signs them up. The code waits on the client, so `confirmEmailCode` finishes
 * the newest one asked.
 *
 * @param {{ email: string }} fields
 * @returns {Promise<{ expiresAt: string|null, resendAfterSeconds: number|null }>}
 * @throws {UniwebError} `rate-limited` for an address sent too many codes
 */
export async function requestEmailCode({ email } = {}) {
  const client = requireClient()
  const answer = await send(client, 'POST', AUTH.emailCode, { body: { [SIGN_IN.email]: needs(email, 'requestEmailCode', 'an address') }, onUnauthorized: 'ignore' })
  client.signInChallenge = answer?.[CODE.challenge] ?? null
  const wait = answer?.[CODE.resendAfter]
  return { expiresAt: answer?.[CODE.expiresAt] ?? null, resendAfterSeconds: typeof wait === 'number' ? wait : null }
}

/**
 * Sign in with the code `requestEmailCode` mailed. For an account with a second factor, the answer
 * is `challenge: { kind: 'totp' }`, finished with `completeChallenge`.
 *
 * @param {string} code
 * @returns {Promise<{ ok: boolean, viewer: object|null, challenge: { kind: 'totp' }|null }>}
 * @throws {UniwebError} `invalid` with `reason: 'email_code_wrong'` and `extensions.tries_left`
 */
export async function confirmEmailCode(code) {
  const client = requireClient()
  if (!client.signInChallenge) throw UniwebError.invalid('No Code Asked', 'confirmEmailCode finishes a code asked for first, with requestEmailCode()')
  const body = { [CODE.challenge]: client.signInChallenge, [CODE.code]: needs(String(code ?? ''), 'confirmEmailCode', 'the code') }
  const answer = await send(client, 'POST', AUTH.emailCodeConfirm, { body, onUnauthorized: 'ignore' })
  client.signInChallenge = null
  return afterSignIn(client, answer)
}

/**
 * Sign in with the link mailed beside a code (`readMailedLink`, step `signin`).
 *
 * @param {string} token
 * @returns {Promise<{ ok: boolean, viewer: object|null }>}
 */
export async function confirmEmailLink(token) {
  const client = requireClient()
  await send(client, 'POST', AUTH.emailLinkConfirm, { body: { [SIGN_IN.token]: needs(token, 'confirmEmailLink', "the link's token") }, onUnauthorized: 'ignore' })
  return signedIn(client)
}

/**
 * Mail a link that resets the password of the account an address holds. It answers the same
 * whether or not one does.
 *
 * @param {{ email: string }} fields
 */
export async function requestPasswordReset({ email } = {}) {
  const client = requireClient()
  return send(client, 'POST', AUTH.resetRequest, { body: { [SIGN_IN.email]: needs(email, 'requestPasswordReset', 'an address') }, onUnauthorized: 'ignore' })
}

/**
 * Set a new password with the token of the reset link (`readMailedLink`, step `reset`). The old
 * password signs in no more. An account with a second factor gives the code its authenticator app
 * shows, beside the new password.
 *
 * @param {{ token: string, password: string, code?: string }} fields
 * @returns {Promise<{ reset: true }>}
 * @throws {UniwebError} `invalid` with `reason: 'password_too_short'`, before the link is spent; and
 *   with `reason: 'two_factor_code_invalid'` for an account with a second factor and no right code,
 *   which spends the link, so the person asks for another
 */
export async function confirmPasswordReset({ token, password, code } = {}) {
  const client = requireClient()
  const body = { [SIGN_IN.token]: needs(token, 'confirmPasswordReset', "the link's token"), [SIGN_IN.newPassword]: needs(password, 'confirmPasswordReset', 'the new password') }
  if (code != null && String(code).trim()) body[CODE.code] = String(code).trim()
  return send(client, 'POST', AUTH.resetConfirm, { body, onUnauthorized: 'ignore' })
}

const STEPS = Object.entries(MAILED_LINKS)

/**
 * The step a link the engine mailed came to finish, from the page's address: `{ step, token }`,
 * `step` being `verify`, `signin`, `reset`, `request` (a visitor's request to confirm) or `offer` (an
 * invitation sent to an address with no account, claimed for whoever is signed in), or `null` when
 * the address carries none.
 *
 * @param {string} [search] - a query string; the page's own by default
 * @returns {{ step: string, token: string }|null}
 */
export function readMailedLink(search = globalThis.location?.search ?? '') {
  const params = new URLSearchParams(search)
  for (const [step, name] of STEPS) {
    const token = params.get(name)
    if (token) return { step, token }
  }
  return null
}

/** Take a mailed link's token off the page's address, once its step is finished. */
export function forgetMailedLink() {
  const location = globalThis.location
  if (!location || !globalThis.history?.replaceState) return
  const url = new URL(location.href)
  let changed = false
  for (const [, name] of STEPS) {
    if (url.searchParams.has(name)) {
      url.searchParams.delete(name)
      changed = true
    }
  }
  if (changed) globalThis.history.replaceState(globalThis.history.state, '', `${url.pathname}${url.search}${url.hash}`)
}
