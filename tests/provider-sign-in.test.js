// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import {
  elevateWithProvider,
  forgetProviderReturn,
  readElevationReturn,
  readProviderReturn,
  readSignInOptions,
  signInReturnPath,
  signInWithProvider,
  useElevation,
  useSignIn,
} from '../src/index.js'
import { answering, BASE, tape, WITH_ENGINE } from './replay.js'

const recording = tape('provider-sign-in')
const stepIn = (label) => recording.steps.find((s) => s.label === label)

/** A page at `href`, whose navigations and address changes the test reads. */
function page(href) {
  const url = new URL(href)
  const location = { href: url.href, origin: url.origin, pathname: url.pathname, search: url.search, hash: url.hash, assign: vi.fn() }
  const history = { state: null, replaceState: vi.fn((state, title, to) => Object.assign(location, { search: new URL(to, url.origin).search })) }
  vi.stubGlobal('location', location)
  vi.stubGlobal('history', history)
  return { location, history }
}

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('signing in through a provider', () => {
  it('lists the providers the engine offers', async () => {
    site('how visitors may sign in, through providers too')
    const { options } = await readSignInOptions()
    expect(options.providers).toEqual([{ id: 'google' }, { id: 'microsoft' }])
  })

  it("goes to the engine's start for the provider, to come back to this page", () => {
    const { location } = page('https://site.test/sign-in?next=/courses/42#top')
    site()
    const address = signInWithProvider('google')
    const started = stepIn('a sign-in through Google, started').request
    const went = new URL(address, 'https://site.test')
    expect(went.pathname).toBe(`${BASE}${started.path}`)
    expect(Object.fromEntries(went.searchParams)).toEqual({ redirect_uri: 'https://site.test/sign-in?next=%2Fcourses%2F42', state: started.query.state })
    expect(location.assign).toHaveBeenCalledWith(address)
  })

  it('reads the way back, as the engine sends it, and takes it off the address', () => {
    const back = new URL(stepIn('the way back from a provider that refused').response.headers.location.replace('{origin}', 'https://site.test'))
    expect(readProviderReturn(back.search)).toEqual({ outcome: 'error', reason: 'oauth_provider_refused' })
    expect(readProviderReturn('?state=uw-signin&auth=ok')).toEqual({ outcome: 'signed-in' })
    expect(readProviderReturn('?state=uw-signin&link=google')).toEqual({ outcome: 'link', provider: 'google' })
    expect(readProviderReturn('?error=something')).toBeNull()
    const { history } = page(`https://site.test/sign-in${back.search}&next=/x`)
    forgetProviderReturn()
    expect(history.replaceState.mock.calls[0][2]).toBe('/sign-in?next=%2Fx')
  })

  it('useSignIn reads the answer once, for every component', async () => {
    page('https://site.test/sign-in?state=uw-signin&error=oauth_provider_refused')
    site()
    const first = renderHook(() => useSignIn())
    await waitFor(() => expect(first.result.current.returned).toEqual({ outcome: 'error', reason: 'oauth_provider_refused' }))
    const second = renderHook(() => useSignIn())
    await waitFor(() => expect(second.result.current.returned).toEqual({ outcome: 'error', reason: 'oauth_provider_refused' }))
  })

  it("keeps a sign-in page's next to a path on this site", () => {
    expect(signInReturnPath('?next=/courses/42')).toBe('/courses/42')
    expect(signInReturnPath('?next=//elsewhere.example/x')).toBeNull()
    expect(signInReturnPath('?next=https://elsewhere.example/')).toBeNull()
    expect(signInReturnPath('?next=/\\elsewhere.example')).toBeNull()
  })
})

describe('confirming who the viewer is through a provider', () => {
  it("goes to the engine's start for the provider, signed in, with a state of its own each time", () => {
    const { location } = page('https://site.test/account?tab=security')
    site()
    getClient().session = { status: 'authenticated', viewer: stepIn('who the member is').response.body }
    const first = new URL(elevateWithProvider('google'), 'https://site.test')
    const second = new URL(elevateWithProvider('google'), 'https://site.test')
    const started = stepIn('an elevation through Google, started').request
    expect(first.pathname).toBe(`${BASE}${started.path}`)
    expect(first.searchParams.get('redirect_uri')).toBe('https://site.test/account')
    expect(first.searchParams.get('state')).toMatch(/^uw-elevate-/)
    expect(first.searchParams.get('state')).not.toBe(second.searchParams.get('state'))
    expect(location.assign).toHaveBeenCalledTimes(2)
  })

  it('reads its answer, and useElevation says when the identity is not the account’s', async () => {
    expect(readElevationReturn('?elevate=ok&state=uw-elevate-1')).toEqual({ elevated: true })
    expect(readElevationReturn('?error=oauth_step_up_not_linked')).toEqual({ elevated: false, reason: 'oauth_step_up_not_linked' })
    page('https://site.test/account?error=oauth_step_up_not_linked&state=uw-elevate-1')
    site()
    const { result } = renderHook(() => useElevation())
    await waitFor(() => expect(result.current.error).toMatchObject({ kind: 'auth', reason: 'oauth_step_up_not_linked' }))
  })

  it('does nothing with no one signed in', () => {
    page('https://site.test/account')
    site()
    expect(elevateWithProvider('google')).toBeNull()
  })
})
