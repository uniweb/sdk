/**
 * The viewer's session: who is signed in, read once a visit and kept. No React.
 *
 * On a site with an engine the session starts `loading` and the first read asks the engine; on a
 * site without one it is `anonymous` from the start, and nothing is asked. The session itself is
 * the engine's cookie, so a new document asks again and finds the same member signed in.
 */
import { ACCOUNT, AUTH, CAPABILITY } from './engine.js'
import { ANONYMOUS, forgetViewer, getClient, requireClient, send, setSession } from './client.js'
import { composeUrl } from './http.js'

/**
 * The session as it stands: `{ status, viewer, error }`, where `status` is `loading`, `anonymous`
 * or `authenticated`, and `viewer` is the account as the engine describes it.
 *
 * @returns {{ status: string, viewer: object|null, error: Error|null }}
 */
export function currentSession() {
  return getClient()?.session ?? ANONYMOUS
}

/**
 * Ask the engine who is signed in, once: every caller shares the one request, and a session already
 * read is answered at once. An engine that can't be asked leaves the session `anonymous`, with the
 * error, and `refreshSession` asks again.
 *
 * @returns {Promise<object>} the session
 */
export function readSession() {
  const client = getClient()
  if (!client || client.base === null) return Promise.resolve(currentSession())
  if (client.session.status !== 'loading') return Promise.resolve(client.session)
  return probe(client)
}

/**
 * The session as the engine last told it: a read of it that is out is waited for, such as the one
 * that follows the viewer confirming who they are.
 *
 * @returns {Promise<object>} the session
 */
export function settledSession() {
  return getClient()?.probing ?? readSession()
}

/** Ask the engine again, as after a sign-in in another tab. */
export function refreshSession() {
  const client = getClient()
  if (!client || client.base === null) return Promise.resolve(currentSession())
  return probe(client)
}

function probe(client) {
  client.probing ??= send(client, 'GET', AUTH.me, { onUnauthorized: 'ignore' })
    .then(
      (viewer) => {
        // Another account than the one read before, as after a sign-in in another tab: what was
        // kept for the last one goes.
        const before = client.session.viewer?.account?.uuid
        if (before && before !== viewer?.account?.uuid) forgetViewer(client)
        return setSession(client, { status: 'authenticated', viewer })
      },
      (error) => {
        if (error.kind !== 'auth') return setSession(client, { status: 'anonymous', error })
        forgetViewer(client)
        return setSession(client, ANONYMOUS)
      },
    )
    .finally(() => {
      client.probing = null
    })
  return client.probing
}

/**
 * Sign out. The viewer's reads leave memory, and the session is `anonymous` whatever the engine
 * answers, since a session it no longer knows is ended too.
 *
 * @returns {Promise<object>} the session
 */
export async function signOut() {
  const client = requireClient()
  try {
    await send(client, 'POST', AUTH.logout, { onUnauthorized: 'ignore' })
  } catch (error) {
    if (error.kind !== 'auth') throw error
  }
  forgetViewer(client)
  return setSession(client, ANONYMOUS)
}

/**
 * Set the member's own name, which the engine shows them by, however they signed up: a step after
 * signing up, or a "my account" screen. The session is read again, so `viewer.account.display_name`
 * holds it.
 *
 * @param {string} name
 * @returns {Promise<string|null>} the name as stored
 * @throws {UniwebError} `invalid` for an empty name, or one over 100 characters
 */
export async function setAccountName(name) {
  const client = requireClient()
  const answer = await send(client, 'PUT', ACCOUNT.name, { body: { [ACCOUNT.displayName]: String(name ?? '') } })
  await refreshSession()
  return answer?.[ACCOUNT.displayName] ?? null
}

/**
 * The Admin link: where a viewer the site's administration admits goes to administer it, such as
 * the site's owner, or `null` for everyone else. Navigate to it, as a link; never fetch it.
 *
 * @returns {string|null}
 */
export function adminHref() {
  const client = getClient()
  const base = client?.base ?? null
  const session = client?.session
  if (base === null || session?.status !== 'authenticated' || session.viewer?.[CAPABILITY.field]?.[CAPABILITY.adminApp] !== true) return null
  return composeUrl(base, AUTH.memberHandoff)
}
