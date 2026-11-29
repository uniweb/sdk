/**
 * The viewer's session in a component, and the gates that show a part to the signed in or the
 * signed out.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { ANONYMOUS, getClient, subscribe } from '../client.js'
import { adminHref, readSession, refreshSession, setAccountName, signOut } from '../session.js'

const nothing = () => () => {}
const anonymous = () => ANONYMOUS

/**
 * The session, read from the engine once a visit and kept, so a component re-renders when the
 * viewer signs in or out.
 *
 * ```jsx
 * const { status, viewer, signOut } = useSession()
 * if (status === 'authenticated') return <p>Hello, {viewer.account.handle}</p>
 * ```
 *
 * `status` is `loading` until the engine answers, then `anonymous` or `authenticated`, and
 * `viewer` is the account as the engine describes it. The page a visit lands on is prerendered
 * `loading`, and the browser asks once the page is live. On a site with no engine it is
 * `anonymous` at once, and `canSignIn` is false.
 *
 * `setName(name)` sets the member's own name (`setAccountName`), and `adminHref` is the Admin
 * link for a viewer the site's administration admits, `null` for everyone else (`adminHref`).
 *
 * @returns {{ status: string, viewer: object|null, error: Error|null, canSignIn: boolean,
 *   signOut: () => Promise<object>, refresh: () => Promise<object>, setName: (name: string) => Promise<string|null> }}
 */
export function useSession() {
  const client = getClient()
  const listen = useCallback((listener) => (client ? subscribe(client, listener) : () => {}), [client])
  const snapshot = client ? () => client.session : anonymous
  const session = useSyncExternalStore(client ? listen : nothing, snapshot, snapshot)
  const canSignIn = Boolean(client && client.base !== null)
  useEffect(() => {
    if (canSignIn) readSession()
  }, [canSignIn])
  return {
    status: session.status,
    viewer: session.viewer,
    error: session.error,
    canSignIn,
    adminHref: session.status === 'authenticated' ? adminHref() : null,
    signOut,
    refresh: refreshSession,
    setName: setAccountName,
  }
}

/**
 * Its children once a viewer is signed in, else `fallback`, which shows too while the session is
 * read.
 *
 * @param {{ children?: *, fallback?: * }} props
 */
export function SignedIn({ children, fallback = null }) {
  return useSession().status === 'authenticated' ? children : fallback
}

/**
 * Its children once the engine says no one is signed in, else `fallback`, which shows too while
 * the session is read.
 *
 * @param {{ children?: *, fallback?: * }} props
 */
export function SignedOut({ children, fallback = null }) {
  return useSession().status === 'anonymous' ? children : fallback
}
