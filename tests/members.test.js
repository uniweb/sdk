// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import {
  confirmEmailCode,
  confirmEmailLink,
  confirmPasswordReset,
  currentSession,
  readMailedLink,
  readSignInOptions,
  requestEmailCode,
  requestPasswordReset,
  signIn,
  signUp,
  useMailedLink,
  useSignInOptions,
  verifyEmail,
} from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const members = tape('members')
const stepOf = (label) => members.steps.find((s) => s.label === label)
const EMAIL = 'member@example.com'
/** What the tape holds in place of every token, which a replay asks for as it is. */
const TOKEN = '<redacted>'

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(members, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  globalThis.history?.replaceState(null, '', '/')
  globalThis.localStorage.clear()
})

describe('becoming a member', () => {
  it('reads how visitors may sign in, before anyone does', async () => {
    site('the sign-in options')
    const { status, options } = await readSignInOptions()
    expect(status).toBe('ready')
    expect(options).toMatchObject({ signup: 'open', email_sign_in: true, password: { min_length: 8 }, email_code: { length: 8 } })
  })

  it('signs up, and says when the password is too short', async () => {
    const fetchFn = site('a sign-up with a password too short', 'a sign-up')
    const short = await signUp({ email: EMAIL, password: 'short' }).catch((e) => e)
    expect(short).toMatchObject({ kind: 'invalid', reason: 'password_too_short', extensions: { min_length: 8 } })
    expect(await signUp({ email: EMAIL, password: 'a long enough one' })).toEqual({ status: 'verification_required', email: EMAIL })
    expect(fetchFn.calls[1].body).toEqual({ email: EMAIL, password: 'a long enough one' })
  })

  it('tells the site its sign-ups and sign-ins, where its tracking counts them', async () => {
    site('a sign-up', 'a sign-in', 'the viewer')
    const track = vi.fn()
    globalThis.uniweb.tracking = { arms: (event) => event === 'conversion' || event === 'engagement', track }
    await signUp({ email: EMAIL, password: 'a long enough one' })
    await signIn({ username: EMAIL, password: 'a long enough one' })
    expect(track.mock.calls).toEqual([
      ['conversion', { name: 'sign_up' }],
      ['engagement', { name: 'sign_in' }],
    ])
  })

  it('refuses a sign-in until the address is confirmed, and confirms it once', async () => {
    site('a sign-in before the address is confirmed', 'the address confirmed', 'the same link again')
    await expect(signIn({ username: EMAIL, password: 'pw' })).rejects.toMatchObject({ kind: 'forbidden', reason: 'email_not_verified' })
    expect(await verifyEmail(TOKEN)).toEqual({ verified: true })
    await expect(verifyEmail(TOKEN)).rejects.toMatchObject({ kind: 'invalid' })
  })
})

describe('signing in', () => {
  it('by password, reading who is signed in after', async () => {
    site('a sign-in', 'the viewer')
    const { ok, viewer } = await signIn({ username: EMAIL, password: 'pw' })
    expect(ok).toBe(true)
    expect(viewer.account).toMatchObject({ handle: 'member', email: EMAIL })
    expect(currentSession().status).toBe('authenticated')
  })

  it('refuses a wrong password, and leaves the session as it was', async () => {
    site('a sign-in with a wrong password')
    await expect(signIn({ username: EMAIL, password: 'wrong' })).rejects.toMatchObject({ kind: 'auth', status: 401 })
    expect(currentSession().status).toBe('loading')
  })

  it('by an emailed code, saying how many tries are left after a wrong one', async () => {
    const fetchFn = site('a code to sign in, asked', 'a wrong code', 'the code', 'the viewer, signed in by a code')
    expect(await requestEmailCode({ email: EMAIL })).toMatchObject({ resendAfterSeconds: 60 })
    await expect(confirmEmailCode('00000000')).rejects.toMatchObject({ reason: 'email_code_wrong', extensions: { tries_left: 4 } })
    expect((await confirmEmailCode('12345678')).ok).toBe(true)
    expect(fetchFn.calls[2].body).toEqual({ challenge_token: TOKEN, code: '12345678' })
  })

  it('by the link mailed beside a code', async () => {
    site('signed in by the mailed link', 'the viewer, signed in by the link')
    expect((await confirmEmailLink(TOKEN)).ok).toBe(true)
  })
})

describe('resetting a password', () => {
  it('mails the link, refuses a password too short, and sets the new one', async () => {
    const fetchFn = site('a reset, asked', 'a reset to a password too short', 'the reset')
    await requestPasswordReset({ email: EMAIL })
    await expect(confirmPasswordReset({ token: TOKEN, password: 'short' })).rejects.toMatchObject({ reason: 'password_too_short' })
    expect(await confirmPasswordReset({ token: TOKEN, password: 'a long enough one' })).toEqual({ reset: true })
    expect(fetchFn.calls[2].body).toEqual({ token: TOKEN, new_password: 'a long enough one' })
  })
})

describe('a mailed link', () => {
  it('names its step and token, from the address the mail links to', () => {
    expect(readMailedLink('?verify=abc')).toEqual({ step: 'verify', token: 'abc', from: null })
    expect(readMailedLink('?signin=abc')).toEqual({ step: 'signin', token: 'abc', from: null })
    expect(readMailedLink('?reset=abc&lang=fr')).toEqual({ step: 'reset', token: 'abc', from: null })
    expect(readMailedLink('?page=2')).toBeNull()
  })

  it('confirms an address on the page it lands on, and leaves the address clean', async () => {
    globalThis.history.replaceState(null, '', `/welcome?verify=${encodeURIComponent(TOKEN)}&lang=en`)
    site('the address confirmed')
    const { result } = renderHook(() => useMailedLink())
    expect(result.current.step).toBe('verify')
    await waitFor(() => expect(result.current.status).toBe('done'))
    await waitFor(() => expect(globalThis.location.search).toBe('?lang=en'))
  })

  it("waits for the person's click on a sign-in link, which a prefetch would otherwise spend", async () => {
    globalThis.history.replaceState(null, '', `/?signin=${encodeURIComponent(TOKEN)}`)
    const fetchFn = site('signed in by the mailed link', 'the viewer, signed in by the link')
    const { result } = renderHook(() => useMailedLink())
    expect(result.current.step).toBe('signin')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fetchFn.calls).toHaveLength(0)
    expect(result.current.status).toBe('idle')
    await act(() => result.current.confirm())
    expect(result.current.status).toBe('done')
    expect(fetchFn.calls[0].body).toEqual({ token: TOKEN })
    await waitFor(() => expect(globalThis.location.search).toBe(''))
  })

  it('waits for the new password on a reset link', async () => {
    globalThis.history.replaceState(null, '', `/?reset=${encodeURIComponent(TOKEN)}`)
    site('the reset')
    const { result } = renderHook(() => useMailedLink())
    expect(result.current.step).toBe('reset')
    await result.current.confirm('a long enough one')
    expect(globalThis.location.search).toBe('')
  })
})

describe('the page a link was asked for on', () => {
  const at = (address) => globalThis.history.replaceState(null, '', address)
  const askCode = () => requestEmailCode({ email: EMAIL })
  afterEach(() => vi.useRealTimers())

  it('comes back with the link, its query with it', async () => {
    site('a code to sign in, asked')
    at('/members/repairs?show=open')
    await askCode()
    at('/?signin=abc')
    expect(readMailedLink()).toEqual({ step: 'signin', token: 'abc', from: '/members/repairs?show=open' })
    const { result } = renderHook(() => useMailedLink())
    expect(result.current.from).toBe('/members/repairs?show=open')
  })

  it("is each step's own", async () => {
    site('a sign-up', 'a reset, asked')
    at('/join')
    await signUp({ email: EMAIL, password: 'a long enough one' })
    at('/members')
    await requestPasswordReset({ email: EMAIL })
    expect(readMailedLink('?verify=abc').from).toBe('/join')
    expect(readMailedLink('?reset=abc').from).toBe('/members')
    expect(readMailedLink('?signin=abc').from).toBeNull()
  })

  it("is a route of the site, without the path it is served under, and that site's own", async () => {
    site()
    const { status, body } = stepOf('a code to sign in, asked').response
    getClient().fetchFn = async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    globalThis.uniweb.activeWebsite.setBasePath('/workshop/')
    at('/workshop/members/new')
    await askCode()
    expect(readMailedLink('?signin=abc').from).toBe('/members/new')
    at('/workshop')
    await askCode()
    expect(readMailedLink('?signin=abc').from).toBe('/')
    globalThis.uniweb.activeWebsite.setBasePath('/bakery')
    expect(readMailedLink('?signin=abc').from).toBeNull()
  })

  it('never holds a token the address carried', async () => {
    site('a code to sign in, asked')
    at('/members?signin=spent&show=open')
    await askCode()
    expect(readMailedLink('?signin=abc').from).toBe('/members?show=open')
    expect(JSON.stringify({ ...globalThis.localStorage })).not.toContain('spent')
  })

  it('stays the one a link went out for when the next is refused', async () => {
    site('a sign-up', 'a sign-up with a password too short')
    at('/join')
    await signUp({ email: EMAIL, password: 'a long enough one' })
    at('/elsewhere')
    await signUp({ email: EMAIL, password: 'short' }).catch(() => {})
    expect(readMailedLink('?verify=abc').from).toBe('/join')
  })

  it('is forgotten after an hour, and once its link is followed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    site('a code to sign in, asked', 'signed in by the mailed link', 'the viewer, signed in by the link')
    at('/members/new')
    await askCode()
    vi.advanceTimersByTime(59 * 60 * 1000)
    expect(readMailedLink('?signin=abc').from).toBe('/members/new')
    vi.advanceTimersByTime(2 * 60 * 1000)
    expect(readMailedLink('?signin=abc').from).toBeNull()

    vi.setSystemTime(Date.now() - 60 * 60 * 1000)
    at(`/?signin=${encodeURIComponent(TOKEN)}`)
    const { result } = renderHook(() => useMailedLink())
    expect(result.current.from).toBe('/members/new')
    await act(() => result.current.confirm())
    // The page showing it still knows where to go; the next link followed here doesn't.
    expect(result.current.from).toBe('/members/new')
    expect(readMailedLink('?signin=abc').from).toBeNull()
  })

  it('is none in a browser that keeps nothing, and the mail goes out all the same', async () => {
    const refuse = () => {
      throw new DOMException('denied', 'SecurityError')
    }
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse })
    site('a code to sign in, asked')
    at('/members/new')
    expect(await askCode()).toMatchObject({ resendAfterSeconds: 60 })
    expect(readMailedLink('?signin=abc')).toEqual({ step: 'signin', token: 'abc', from: null })
  })
})

describe('useSignInOptions', () => {
  it('reads at once, the session or no session', async () => {
    const fetchFn = site('the sign-in options')
    const { result } = renderHook(() => useSignInOptions())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.options.providers).toEqual([])
    expect(fetchFn.calls.map((c) => c.path)).toEqual(['/auth/providers'])
  })
})
