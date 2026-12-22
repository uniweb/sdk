/**
 * A site's app on its page. A page that says `app: true` in its `page.yml` answers every address
 * below it that no page below it answers, and the section type on it, the app, shows them as its own
 * screens: on a board at `/board`, `/board/members/42` is the app's `/members/42`. These read that
 * address, choose the screen for it and go to another, wherever the site puts the app's page and in
 * whichever language the visitor reads.
 */
import { cloneElement, createElement, isValidElement, useCallback, useRef } from 'react'
import { applyBasePath, findPageForRoute, getUniweb } from '@uniweb/core'

const AT_ROOT = { pathname: '/', search: '', hash: '', state: null, key: 'default' }

/** A router hook the runtime registered, called on every render; outside a router, `fallback`. */
function useRouter(hook, fallback) {
  if (typeof hook !== 'function') return fallback
  try {
    return hook()
  } catch {
    return fallback
  }
}

/** A path as the site's resolver reads it: decoded, without a trailing slash. */
function shown(pathname) {
  let path = typeof pathname === 'string' && pathname ? pathname : '/'
  if (path.includes('%')) {
    try {
      path = decodeURIComponent(path)
    } catch {
      // a stray `%` is a character of the path
    }
  }
  return path === '/' ? '/' : path.replace(/\/+$/, '') || '/'
}

/** An app address as written, split: its path from the app's root, `/` first, and its query or fragment. */
function parts(to) {
  const text = typeof to === 'string' ? to.trim() : ''
  const cut = text.search(/[?#]/)
  const path = cut < 0 ? text : text.slice(0, cut)
  const suffix = cut < 0 ? '' : text.slice(cut)
  const clean = `/${path.replace(/^\/+/, '')}`.replace(/\/+$/, '') || '/'
  return { path: clean, suffix }
}

/**
 * Where the app is, as the address in the browser shows it: its path below its page, the page's own
 * address, and the site's address of an app address.
 */
function useAppAddress() {
  const uniweb = getUniweb()
  const routing = uniweb?.routingComponents || {}
  const location = useRouter(routing.useLocation, AT_ROOT) || AT_ROOT
  const navigate = useRouter(routing.useNavigate, null)
  const website = uniweb?.activeWebsite
  const asked = shown(location.pathname)
  const resolution = website?.resolveRoute?.(location.pathname || '/')
  const path = resolution?.kind === 'page' && typeof resolution.appPath === 'string' ? resolution.appPath : null
  // The app's page as the browser shows it: its locale's prefix and its translated route included.
  // The rest is the app's own, never translated.
  const base = path === null || path === '/' ? asked : asked.endsWith(path) ? asked.slice(0, -path.length) || '/' : asked
  const address = useCallback((to = '/') => {
    const { path: own, suffix } = parts(to)
    if (own === '/') return `${base}${suffix}`
    return `${base === '/' ? '' : base}${own}${suffix}`
  }, [base])
  return { path, search: location.search || '', address, navigate, basePath: website?.basePath || '', Link: routing.Link }
}

/**
 * The app's own address, and the way to another, in a section that is a site's app or anything it
 * renders.
 *
 * ```jsx
 * const { path, navigate } = useAppRoute()
 * // on /board/members/42, under a board at /board: path is '/members/42'
 * navigate('/members')   // to /board/members, or /fr/conseil/members for a French reader
 * ```
 *
 * `path` is the address below the app's page, decoded, `/` at the page itself, and `null` when the
 * page doesn't say `app: true`. `search` is the address's query (`?tab=all`, else `''`).
 * `navigate(to, { replace })` goes to an app address, written from the app's root (`/members/42`,
 * a query or fragment included) and made a site address by the app's page as the browser shows it,
 * so the app works wherever the site puts its page. `href(to)` is that site address with the site's
 * deployment base, for an `<a>`, a copied link or `window.open`.
 *
 * @returns {{ path: string|null, search: string, navigate: (to: string, options?: { replace?: boolean }) => void,
 *   href: (to: string) => string }}
 */
export function useAppRoute() {
  const { path, search, address, navigate, basePath } = useAppAddress()
  const latest = useRef(navigate)
  latest.current = navigate
  const go = useCallback((to, options) => latest.current?.(address(to), options), [address])
  const href = useCallback((to) => applyBasePath(address(to), basePath), [address, basePath])
  return { path, search, navigate: go, href }
}

/** What the composing author sees where an app would be, on a page that doesn't say `app: true`. */
function notOnAnAppPage() {
  return createElement(
    'div',
    { className: 'block-error', role: 'alert', style: { padding: '1rem', background: '#fef2f2', color: '#dc2626' } },
    "This app's page doesn't say `app: true`, so the addresses below it don't reach the app. Add `app: true` to the page's settings.",
  )
}

/** A screen with the values its pattern captured, as props: a component, or an element given them too. */
function screenOf(value, captured) {
  if (value === null || value === undefined || value === false) return null
  if (isValidElement(value)) return Object.keys(captured).length > 0 ? cloneElement(value, captured) : value
  if (typeof value === 'function' || (typeof value === 'object' && value.$$typeof)) return createElement(value, captured)
  return value
}

/**
 * The screen for the app's own address, chosen from `routes`: each key a pattern in the site's route
 * syntax, from the app's root, each value a component or an element. A static pattern wins over one
 * with a parameter, then the order written decides. `:name` takes one segment and a final `:name*`
 * the rest, and what they capture reaches the screen as props.
 *
 * ```jsx
 * <AppRoutes
 *   routes={{
 *     '/': <Members labels={labels} />,
 *     '/members/:id': <Member labels={labels} />,   // rendered <Member labels={labels} id="42" />
 *     '/notices': Notices,
 *   }}
 *   fallback={<p>{labels.missing}</p>}
 * />
 * ```
 *
 * `fallback` is shown for an address no pattern matches, and nothing when there is none. On a page
 * that doesn't say `app: true` it shows the composing author a box saying so, in `uniweb dev`, the
 * editor's preview and on a published page alike, since there the app's links lead nowhere.
 *
 * @param {{ routes: Object<string, *>, fallback?: * }} props
 */
export function AppRoutes({ routes, fallback = null }) {
  const { path } = useAppAddress()
  if (path === null) return notOnAnAppPage()
  const screens = Object.entries(routes || {}).map(([pattern, value]) => ({ route: parts(pattern).path, value }))
  const { page: screen, params } = findPageForRoute(screens, path)
  if (!screen) return fallback ?? null
  return screenOf(screen.value, params)
}

/**
 * A link to an app address, written from the app's root (`/members/42`). It is the site's own link,
 * so a click stays in the browser and a modified click opens a tab, and it says `aria-current="page"`
 * on the address it names.
 *
 * ```jsx
 * <AppLink to="/members">{labels.members}</AppLink>
 * ```
 *
 * @param {{ to?: string, replace?: boolean } & Object} props - and any prop of an `<a>`, its `ref` included
 */
export function AppLink({ to = '/', ...props }) {
  const { path, address, basePath, Link } = useAppAddress()
  const target = address(to)
  const current = path !== null && parts(to).path === path ? 'page' : undefined
  if (Link) return createElement(Link, { 'aria-current': current, ...props, to: target })
  const { replace: _replace, state: _state, ...anchor } = props
  return createElement('a', { 'aria-current': current, ...anchor, href: applyBasePath(target, basePath) })
}
