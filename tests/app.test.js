// @vitest-environment jsdom
/**
 * A site's app on its page: the page says `app: true` and answers every address below it, and the
 * app reads the rest as its own address (`@uniweb/core/resolve-route`, `appPath`). These run against
 * the site's own graph and resolver, with the router a site's runtime registers stood in for.
 */
import { createElement } from 'react'
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppLink, AppRoutes, useAppRoute } from '../src/index.js'

const page = (route, extra = {}) => ({ route, title: route, sections: [{ type: 'Text' }], ...extra })
const PAGES = [
  page('/', { isIndex: true }),
  page('/about'),
  page('/board', { app: true, sections: [{ type: 'Board' }] }),
  page('/board/settings'),
]

/** A site at `pathname`, its router stood in for: `navigate` records each navigation. */
function site(pathname, { config = {}, pages = PAGES, link = true, search = '' } = {}) {
  globalThis.uniweb = undefined
  const uniweb = createUniweb({ pages, config: { name: 'T', defaultLanguage: 'en', languages: ['en', 'fr'], ...config } })
  const navigate = vi.fn()
  uniweb.routingComponents = {
    useLocation: () => ({ pathname, search, hash: '', state: null, key: 'k' }),
    useNavigate: () => navigate,
    ...(link ? { Link: ({ to, replace, ...props }) => createElement('a', { ...props, href: `router:${to}`, 'data-replace': replace ? 'yes' : undefined }) } : {}),
  }
  return { uniweb, navigate }
}

afterEach(() => {
  cleanup()
  globalThis.uniweb = undefined
})

describe('useAppRoute', () => {
  it('reads the address below the app\'s page, and `/` at the page itself', () => {
    site('/board/members/42', { search: '?tab=all' })
    expect(renderHook(() => useAppRoute()).result.current).toMatchObject({ path: '/members/42', search: '?tab=all' })
    site('/board')
    expect(renderHook(() => useAppRoute()).result.current.path).toBe('/')
  })

  it('goes to an app address from the app\'s root, a query kept and a leading slash optional', () => {
    const { navigate } = site('/board/members/42')
    const { result } = renderHook(() => useAppRoute())
    result.current.navigate('/members')
    result.current.navigate('notices?unread=1', { replace: true })
    result.current.navigate('/')
    expect(navigate.mock.calls).toEqual([['/board/members', undefined], ['/board/notices?unread=1', { replace: true }], ['/board', undefined]])
  })

  it('⭐ wherever the site puts the page, in the reader\'s language: the rest is the app\'s, never translated', () => {
    const { navigate } = site('/fr/conseil/membres/42', {
      config: { activeLocale: 'fr', i18n: { routeTranslations: { fr: { '/board': '/conseil' } } } },
    })
    const { result } = renderHook(() => useAppRoute())
    expect(result.current.path).toBe('/membres/42')
    result.current.navigate('/notices')
    expect(navigate).toHaveBeenCalledWith('/fr/conseil/notices', undefined)
  })

  it('an app at the site\'s root', () => {
    const { navigate } = site('/members/42', { pages: [page('/', { isIndex: true, app: true }), page('/about')] })
    const { result } = renderHook(() => useAppRoute())
    expect(result.current.path).toBe('/members/42')
    result.current.navigate('/notices')
    expect(navigate).toHaveBeenCalledWith('/notices', undefined)
  })

  it('`href` is the site address with the deployment base, for an `<a>` or a copied link', () => {
    const { uniweb } = site('/board/members/42')
    uniweb.activeWebsite.setBasePath('/club')
    const { result } = renderHook(() => useAppRoute())
    expect(result.current.href('/members/7')).toBe('/club/board/members/7')
  })

  it('keeps `navigate` while the app\'s page stays, so an effect that names it runs once', () => {
    site('/board/members/42')
    const { result, rerender } = renderHook(() => useAppRoute())
    const first = result.current.navigate
    rerender()
    expect(result.current.navigate).toBe(first)
  })

  it('`path` is null on a page that doesn\'t say `app: true`, and below a page that does, a page of its own keeps its address', () => {
    site('/about')
    expect(renderHook(() => useAppRoute()).result.current.path).toBeNull()
    site('/board/settings')
    expect(renderHook(() => useAppRoute()).result.current.path).toBeNull()
  })

  it('outside a site\'s router, as a server renders, the page\'s own address', () => {
    globalThis.uniweb = undefined
    const uniweb = createUniweb({ pages: PAGES, config: { name: 'T', defaultLanguage: 'en', languages: ['en'] } })
    uniweb.routingComponents = { useLocation: () => ({ pathname: '/board' }), useNavigate: () => () => {} }
    expect(renderHook(() => useAppRoute()).result.current.path).toBe('/')
  })
})

describe('AppRoutes', () => {
  const Member = ({ id, label }) => createElement('p', null, `${label} ${id}`)
  const routes = {
    '/': createElement('p', null, 'all members'),
    '/members/new': createElement('p', null, 'a new member'),
    '/members/:id': createElement(Member, { label: 'member' }),
    '/files/:path*': ({ path }) => createElement('p', null, `file ${path}`),
  }

  it('shows the screen whose pattern matches, given what it captured as props', () => {
    site('/board/members/42')
    render(createElement(AppRoutes, { routes }))
    expect(screen.getByText('member 42')).toBeTruthy()
  })

  it('a static pattern wins over one with a parameter, whatever the order', () => {
    site('/board/members/new')
    render(createElement(AppRoutes, { routes }))
    expect(screen.getByText('a new member')).toBeTruthy()
  })

  it('the app\'s root, and a final `:name*` taking the rest', () => {
    site('/board')
    render(createElement(AppRoutes, { routes }))
    expect(screen.getByText('all members')).toBeTruthy()
    cleanup()
    site('/board/files/2026/minutes.pdf')
    render(createElement(AppRoutes, { routes }))
    expect(screen.getByText('file 2026/minutes.pdf')).toBeTruthy()
  })

  it('`fallback` for an address no pattern matches, else nothing', () => {
    site('/board/nowhere/at/all')
    const { container } = render(createElement(AppRoutes, { routes, fallback: createElement('p', null, 'no such screen') }))
    expect(screen.getByText('no such screen')).toBeTruthy()
    cleanup()
    site('/board/nowhere/at/all')
    expect(render(createElement(AppRoutes, { routes })).container.innerHTML).toBe('')
    expect(container).toBeTruthy()
  })

  it('⭐ on a page that doesn\'t say `app: true`, a box tells the composing author', () => {
    site('/about')
    render(createElement(AppRoutes, { routes }))
    expect(screen.getByRole('alert').textContent).toMatch(/doesn't say `app: true`/)
  })
})

describe('AppLink', () => {
  it('is the site\'s own link, to the app address made a site address', () => {
    site('/board/members/42')
    render(createElement(AppLink, { to: '/members', replace: true, className: 'tab' }, 'Members'))
    const link = screen.getByText('Members')
    expect(link.getAttribute('href')).toBe('router:/board/members')
    expect(link.getAttribute('data-replace')).toBe('yes')
    expect(link.className).toBe('tab')
  })

  it('says `aria-current="page"` on the address it names, and only there', () => {
    site('/board/members')
    render(createElement('nav', null, [
      createElement(AppLink, { key: 'a', to: '/members' }, 'Members'),
      createElement(AppLink, { key: 'b', to: '/notices' }, 'Notices'),
    ]))
    expect(screen.getByText('Members').getAttribute('aria-current')).toBe('page')
    expect(screen.getByText('Notices').getAttribute('aria-current')).toBeNull()
  })

  it('outside a site\'s router, an `<a>` with the deployment base', () => {
    const { uniweb } = site('/board/members/42', { link: false })
    uniweb.activeWebsite.setBasePath('/club')
    render(createElement(AppLink, { to: '/notices', replace: true }, 'Notices'))
    const link = screen.getByText('Notices')
    expect(link.getAttribute('href')).toBe('/club/board/notices')
    expect(link.hasAttribute('replace')).toBe(false)
  })
})
