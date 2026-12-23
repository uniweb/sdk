/**
 * The links the engine mails: a page's address read for the step one came to finish, and cleared once
 * it is.
 *
 * They land on the site's root, so a site's header reads each one and sends whoever followed it on to
 * its app, and every public page carries this module. So it imports nothing: the parameters' names are
 * here rather than in `engine.js`, which a page would otherwise carry whole.
 *
 * A link carries its token and nothing else, so the page someone asked for it on is kept here, in the
 * browser they asked in.
 */

/**
 * Each step and the parameter its token comes in (members' notes, visitor-request's and invitations'
 * notes): a confirmation of an address, a sign-in beside a code, a reset of a password, a visitor's
 * request to confirm, and an offer to take up an invitation sent to an address with no account.
 */
const STEPS = Object.entries({ verify: 'verify', signin: 'signin', reset: 'reset', request: 'request', offer: 'offer' })

/** Where the pages are kept, each site's its own: `{ signin: { page, at } }`, by step. */
const KEPT_PAGES = 'uniweb-link-pages'
/** How long a page is kept, in milliseconds. A link followed later is treated as one from elsewhere. */
const KEPT_FOR = 60 * 60 * 1000

/** What the site's routes leave out of an address, `''` for a site at its host's root. */
const basePath = () => globalThis.uniweb?.activeWebsite?.basePath ?? ''

function keptPages() {
  try {
    return JSON.parse(globalThis.localStorage.getItem(KEPT_PAGES + basePath())) ?? {}
  } catch {
    return {}
  }
}

function keepPages(pages) {
  try {
    globalThis.localStorage.setItem(KEPT_PAGES + basePath(), JSON.stringify(pages))
  } catch {
    // This browser keeps nothing for the site, so its links come back to no page in particular.
  }
}

/** The page's address with no link's token in it, and the steps whose tokens it held. */
function addressWithoutTokens() {
  const url = new URL(globalThis.location.href)
  const held = STEPS.filter(([, name]) => url.searchParams.has(name))
  for (const [, name] of held) url.searchParams.delete(name)
  return { url, steps: held.map(([step]) => step) }
}

/**
 * Keep the page someone is on as they ask for a link, so that the link can bring them back to it
 * (`readMailedLink`'s `from`).
 *
 * @param {string} step - what the link will finish
 */
export function keepLinkPage(step) {
  if (!globalThis.location) return
  const { url } = addressWithoutTokens()
  const base = basePath()
  const inSite = url.pathname === base || url.pathname.startsWith(`${base}/`)
  const route = inSite ? url.pathname.slice(base.length) || '/' : url.pathname
  keepPages({ ...keptPages(), [step]: { page: route + url.search, at: Date.now() } })
}

/**
 * The step a link the engine mailed came to finish, from the page's address: `{ step, token, from }`,
 * or `null` when the address carries none.
 *
 * - `step` is `verify`, `signin`, `reset`, `request` (a visitor's request to confirm) or `offer` (an
 *   invitation sent to an address with no account, claimed for whoever is signed in).
 * - `from` is the page the person asked for the link on, its route with its query, for them to go back
 *   to. It is `null` for a link opened in another browser than the one they asked in, or more than an
 *   hour later, and for an offer, which nobody asked for.
 *
 * @param {string} [search] - a query string; the page's own by default
 * @returns {{ step: string, token: string, from: string|null }|null}
 */
export function readMailedLink(search = globalThis.location?.search ?? '') {
  const params = new URLSearchParams(search)
  for (const [step, name] of STEPS) {
    const token = params.get(name)
    if (!token) continue
    const { page, at } = keptPages()[step] ?? {}
    return { step, token, from: page && Date.now() - at < KEPT_FOR ? page : null }
  }
  return null
}

/** Take a mailed link's token off the page's address once its step is finished, and forget the page it was asked for on. */
export function forgetMailedLink() {
  if (!globalThis.location || !globalThis.history?.replaceState) return
  const { url, steps } = addressWithoutTokens()
  if (!steps.length) return
  globalThis.history.replaceState(globalThis.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  const pages = keptPages()
  for (const step of steps) delete pages[step]
  keepPages(pages)
}
