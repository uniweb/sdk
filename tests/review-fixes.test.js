// @vitest-environment jsdom
// What a review of the SDK found, each held: the viewer's state forgotten when the account changes,
// a session asked for no confirmation acting in full, a confirmation's return address made whole,
// and the next page's state.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { elevateWithProvider, isElevated, refreshSession, useElevation, useHolders } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function site() {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  return getClient()
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the viewer, when the account changes', () => {
  it('forgets what was kept for the last account, as after a sign-in in another tab', async () => {
    const client = site()
    client.session = { status: 'authenticated', viewer: { account: { uuid: 'first' } }, error: null }
    client.ledger = { kept: true }
    client.elevationChallenge = 'a code asked'
    client.signInChallenge = 'another code asked'
    client.fetchFn = async () => json({ account: { uuid: 'second' } })
    await refreshSession()
    expect(client.session.viewer.account.uuid).toBe('second')
    expect([client.ledger, client.elevationChallenge, client.signInChallenge]).toEqual([null, null, null])
  })

  it('keeps it when the account is the same', async () => {
    const client = site()
    client.session = { status: 'authenticated', viewer: { account: { uuid: 'same' } }, error: null }
    client.ledger = { kept: true }
    client.fetchFn = async () => json({ account: { uuid: 'same' } })
    await refreshSession()
    expect(client.ledger).toEqual({ kept: true })
  })
})

describe('a session asked for no confirmation', () => {
  const owner = tape('holders').steps.find((s) => s.label === 'who the owner is').response.body
  const member = tape('members').steps.find((s) => s.request.path === '/auth/me' && s.response.body?.elevation).response.body

  it('acts through its roles in full, as a site owner handed to its engine does', () => {
    expect(owner.elevation).toBeUndefined()
    expect(isElevated(owner)).toBe(true)
    expect(isElevated(member)).toBe(false)
    expect(isElevated(null)).toBe(false)
  })

  it('useElevation offers no confirmation there, and says it acts in full', async () => {
    const client = site()
    client.fetchFn = answering(tape('holders'), 'who the owner is')
    const { result } = renderHook(() => useElevation())
    await act(() => refreshSession())
    await waitFor(() => expect(result.current.elevated).toBe(true))
    expect(result.current.available).toBe(false)
  })
})

describe("a confirmation's return address", () => {
  it('is made whole against the page, without a fragment the answer would land inside', () => {
    const location = { href: 'https://site.test/account?tab=1', origin: 'https://site.test', pathname: '/account', assign: vi.fn() }
    vi.stubGlobal('location', location)
    const client = site()
    client.session = { status: 'authenticated', viewer: { account: { uuid: 'a' } }, error: null }
    const went = new URL(elevateWithProvider('google', { returnTo: '/settings?x=1#security' }), 'https://site.test')
    expect(went.searchParams.get('redirect_uri')).toBe('https://site.test/settings?x=1')
  })
})

describe('the next page', () => {
  it('says while it reads, and keeps a page that failed rather than throwing', async () => {
    const client = site()
    let release
    const pages = [json({ holders: [{ account: { uuid: 'a' } }], next: 7 }), new Promise((resolve) => (release = resolve))]
    client.fetchFn = async (url) => (String(url).endsWith('/auth/me') ? json({ account: { uuid: 'owner' } }) : pages.shift())
    const { result } = renderHook(() => useHolders({ schema: '@acme/note', uuid: 'the-entry', limit: 1 }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    let reading
    act(() => {
      reading = result.current.more()
    })
    await waitFor(() => expect(result.current.loadingMore).toBe(true))
    release(json({ status: 500, title: 'Internal Server Error' }, 500))
    await act(() => reading)
    expect(result.current).toMatchObject({ loadingMore: false, moreError: { kind: 'unavailable' }, next: 7 })
    expect(result.current.holders).toHaveLength(1)
  })
})
