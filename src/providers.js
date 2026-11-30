/**
 * Signing in through a provider the engine offers, such as Google or Microsoft, and confirming who
 * the viewer is through one. Each is a navigation, never a fetch: the browser leaves for the
 * provider and comes back to the page with its answer, which the page reads there. No React.
 */
import { PROVIDER } from './engine.js'
import { getClient } from './client.js'
import { composeUrl } from './http.js'

/** The `state` a sign-in through a provider carries, which comes back with its answer. */
const SIGN_IN_STATE = 'uw-signin'
/** The start of the `state` a confirmation through a provider carries, each attempt's its own. */
const ELEVATION_STATE = 'uw-elevate-'

const paramsOf = (search) => {
  try {
    return new URLSearchParams(search)
  } catch {
    return null
  }
}

/**
 * Where a provider's answer comes back to: absolute, and with no fragment, since the engine adds
 * its answer after the query and would add it inside one. The page the viewer is on by default,
 * its query kept and an earlier answer taken out.
 */
function returnAddress(returnTo) {
  const here = globalThis.location
  const from = here?.href && here.origin !== 'null' ? here.href : undefined
  let url
  try {
    url = new URL(returnTo ?? from, from)
  } catch {
    return null
  }
  if (!returnTo) {
    for (const key of [PROVIDER.returned, PROVIDER.link, PROVIDER.error]) url.searchParams.delete(key)
    if (url.searchParams.get(PROVIDER.state) === SIGN_IN_STATE) url.searchParams.delete(PROVIDER.state)
  }
  url.hash = ''
  return url.href
}

function go(address) {
  if (address && typeof globalThis.location?.assign === 'function') globalThis.location.assign(address)
  return address
}

/** The page's query, without the keys named, as `history.replaceState` takes it. */
function withoutKeys(drop) {
  const location = globalThis.location
  const history = globalThis.history
  if (!location?.href || typeof history?.replaceState !== 'function') return
  const url = new URL(location.href)
  let changed = false
  for (const [key, when] of drop) {
    const value = url.searchParams.get(key)
    if (value !== null && when(value)) {
      url.searchParams.delete(key)
      changed = true
    }
  }
  if (changed) history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`)
}

/**
 * Sign in through a provider: the browser goes to its sign-in, and comes back to `returnTo` with
 * its answer (`readProviderReturn`).
 *
 * ```jsx
 * const { options } = useSignInOptions()
 * options?.providers.map((p) => <button key={p.id} onClick={() => signInWithProvider(p.id)}>{words.provider[p.id]}</button>)
 * ```
 *
 * @param {string} provider - an `id` the sign-in options list (`readSignInOptions`)
 * @param {{ returnTo?: string }} [options] - where to come back to, this page by default: an
 *   address the engine allows, as the site's own pages are
 * @returns {string|null} the address it went to; `null` with no engine, no provider named, or no
 *   page to come back to
 */
export function signInWithProvider(provider, { returnTo } = {}) {
  const base = getClient()?.base ?? null
  if (base === null || !provider) return null
  const back = returnAddress(returnTo)
  if (!back) return null
  return go(composeUrl(base, PROVIDER.signIn(provider), { [PROVIDER.redirect]: back, [PROVIDER.state]: SIGN_IN_STATE }))
}

/**
 * What a sign-in through a provider came back with, on the page it came back to, or `null` on any
 * other page:
 *
 * - `{ outcome: 'signed-in' }`: a hint, which the session the page reads confirms;
 * - `{ outcome: 'link', provider }`: an account here already has the address the provider vouched
 *   for, and signs in another way, by its password or an emailed code;
 * - `{ outcome: 'error', reason }`: `oauth_provider_refused` when the person turned the provider
 *   down, or why the sign-in failed.
 *
 * @param {string} [search] - a query string; the page's own by default
 * @returns {{ outcome: 'signed-in'|'link'|'error', provider?: string, reason?: string } | null}
 */
export function readProviderReturn(search = globalThis.location?.search ?? '') {
  const params = paramsOf(search)
  if (!params) return null
  if (params.get(PROVIDER.returned) === PROVIDER.ok) return { outcome: 'signed-in' }
  if (params.get(PROVIDER.state) !== SIGN_IN_STATE) return null
  const provider = params.get(PROVIDER.link)
  if (provider) return { outcome: 'link', provider }
  const reason = params.get(PROVIDER.error)
  return reason ? { outcome: 'error', reason } : null
}

/** Take a sign-in's answer off the page's address, the rest of it kept. */
export function forgetProviderReturn() {
  const any = () => true
  withoutKeys([
    [PROVIDER.returned, any],
    [PROVIDER.link, any],
    [PROVIDER.error, any],
    [PROVIDER.state, (v) => v === SIGN_IN_STATE],
  ])
}

/**
 * Where a sign-in page goes once the member is in: the path its `?next=` names, as "Sign in to buy"
 * sends `/sign-in?next=/courses/42`, or `null`. Only a path on this site: an address elsewhere is
 * ignored, so a link can't make the page send someone away.
 *
 * @param {string} [search] - a query string; the page's own by default
 * @param {string} [param] - the parameter that carries it
 * @returns {string|null}
 */
export function signInReturnPath(search = globalThis.location?.search ?? '', param = 'next') {
  const next = paramsOf(search)?.get(param) || ''
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null
  try {
    return new URL(next, 'https://site.invalid').origin === 'https://site.invalid' ? next : null
  } catch {
    return null
  }
}

/**
 * Where a confirmation comes back to: `returnTo` made absolute against the page, or this page with
 * no query, and with no fragment either way, which the engine's answer would land inside.
 */
function elevationReturnAddress(returnTo) {
  const location = globalThis.location
  const here = location?.origin && location.origin !== 'null' ? location : null
  if (!returnTo) return here ? `${here.origin}${here.pathname}` : null
  try {
    const url = new URL(returnTo, here?.href)
    url.hash = ''
    return url.href
  } catch {
    return null
  }
}

/**
 * Confirm who the viewer is through a provider, for an account that signs in through one and has
 * no password: the browser goes to the provider and comes back to `returnTo`, this page by
 * default, with its answer (`readElevationReturn`). A new address each time, so call it when the
 * person asks, never as the page draws.
 *
 * @param {string} provider - the provider's `id`
 * @param {{ returnTo?: string }} [options] - an address the engine allows, made absolute against
 *   the page
 * @returns {string|null} the address it went to; `null` with no engine, no one signed in, no
 *   provider named, or no page to come back to
 */
export function elevateWithProvider(provider, { returnTo } = {}) {
  const client = getClient()
  const base = client?.base ?? null
  if (base === null || !provider || client.session?.status !== 'authenticated') return null
  const back = elevationReturnAddress(returnTo)
  if (!back) return null
  const attempt = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return go(composeUrl(base, PROVIDER.elevate(provider), { [PROVIDER.redirect]: back, [PROVIDER.state]: `${ELEVATION_STATE}${attempt}` }))
}

/**
 * What a confirmation through a provider came back with, or `null`: `{ elevated: true }`, or `{
 * elevated: false, reason: 'oauth_step_up_not_linked' }` where the identity the provider vouched
 * for isn't the account's.
 *
 * @param {string} [search] - a query string; the page's own by default
 * @returns {{ elevated: boolean, reason?: string } | null}
 */
export function readElevationReturn(search = globalThis.location?.search ?? '') {
  const params = paramsOf(search)
  if (!params) return null
  if (params.get(PROVIDER.elevated) === PROVIDER.ok) return { elevated: true }
  if (params.get(PROVIDER.error) === PROVIDER.notLinked) return { elevated: false, reason: PROVIDER.notLinked }
  return null
}

/** Take a confirmation's answer off the page's address, the rest of it kept. */
export function forgetElevationReturn() {
  withoutKeys([
    [PROVIDER.elevated, (v) => v === PROVIDER.ok],
    [PROVIDER.error, (v) => v === PROVIDER.notLinked],
    [PROVIDER.state, (v) => v.startsWith(ELEVATION_STATE)],
  ])
}

/**
 * A provider's answer for this page, read once for every component that asks and taken off the
 * address: `signIn` or `elevation`.
 *
 * @param {'signIn'|'elevation'} which
 */
export function takeProviderAnswer(which) {
  const client = getClient()
  if (!client) return null
  if (client.providerAnswers[which] === undefined) {
    const answer = which === 'signIn' ? readProviderReturn() : readElevationReturn()
    client.providerAnswers[which] = answer
    if (answer) which === 'signIn' ? forgetProviderReturn() : forgetElevationReturn()
  }
  return client.providerAnswers[which]
}
