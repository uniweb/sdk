/**
 * The links the engine mails: a page's address read for the step one came to finish, and cleared once
 * it is.
 *
 * They land on the site's root, so a site's header reads each one and sends whoever followed it on to
 * its app, and every public page carries this module. So it imports nothing: the parameters' names are
 * here rather than in `engine.js`, which a page would otherwise carry whole.
 */

/**
 * Each step and the parameter its token comes in (members' notes, visitor-request's and invitations'
 * notes): a confirmation of an address, a sign-in beside a code, a reset of a password, a visitor's
 * request to confirm, and an offer to take up an invitation sent to an address with no account.
 */
const STEPS = Object.entries({ verify: 'verify', signin: 'signin', reset: 'reset', request: 'request', offer: 'offer' })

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
