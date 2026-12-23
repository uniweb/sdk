// @vitest-environment jsdom
/**
 * An action that waits on the viewer confirming who they are (`useElevation().run`): done at once where
 * nothing waits on it, else kept, done once they have, and never done if they don't.
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { request, signOut, useElevation } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const team = tape('team-access')
const stepUp = tape('step-up')
const IN_TEAM = 'the viewer made by a code, in the team'
const CONFIRMING = ['a code to confirm who they are, asked', 'the code', 'the viewer, confirmed']

function site(recording, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

/** Someone in a team, on the page and not confirmed. */
async function shown(...labels) {
  const fetchFn = site(team, IN_TEAM, ...labels)
  const hook = renderHook(() => useElevation())
  await waitFor(() => expect(hook.result.current.available).toBe(true))
  return { fetchFn, ...hook }
}

/** Confirm by a mailed code, as the page's dialog does. */
async function confirm(result) {
  await act(() => result.current.requestCode())
  await act(() => result.current.elevateWithCode({ code: '12345678' }))
}

/** Ask for an action that is kept: the promise it answers with, still open. */
function ask(result, work, about) {
  let answer
  act(() => {
    answer = result.current.run(work, about)
  })
  return answer
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
  // The tapes' confirmations end at four seconds past midnight.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime('2026-01-01T00:00:01Z')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('an action asked for by someone who has yet to confirm who they are', () => {
  it('is kept, says what it is about, and is done once when they have confirmed', async () => {
    const { result, fetchFn } = await shown(...CONFIRMING)
    const work = vi.fn(async () => 'given')
    const answer = ask(result, work, 'Give the membership')
    expect(result.current.asking).toBe('Give the membership')
    expect(work).not.toHaveBeenCalled()
    await confirm(result)
    expect(await answer).toBe('given')
    expect(result.current).toMatchObject({ asking: false, elevated: true })
    expect(work).toHaveBeenCalledTimes(1)
    expect(fetchFn.left()).toBe(0)
  })

  it('is asked about as `true` where it says nothing of itself', async () => {
    const { result } = await shown()
    ask(result, () => {})
    expect(result.current.asking).toBe(true)
    ask(result, () => {}, '')
    expect(result.current.asking).toBe(true)
  })

  it('throws what it throws, to whoever asked for it', async () => {
    const { result } = await shown(...CONFIRMING)
    const answer = ask(result, async () => {
      throw new Error('the engine is away')
    }).catch((error) => error.message)
    await confirm(result)
    expect(await answer).toBe('the engine is away')
    // It is no error of the confirmation, which went through.
    expect(result.current).toMatchObject({ asking: false, status: 'done', error: null })
  })

  it('is done when they confirm in another part of the page', async () => {
    const { result } = await shown(...CONFIRMING)
    const elsewhere = renderHook(() => useElevation())
    const answer = ask(result, () => 'given')
    expect(elsewhere.result.current.asking).toBe(false)
    await confirm(elsewhere.result)
    expect(await answer).toBe('given')
    expect(result.current.asking).toBe(false)
  })

  it('waits for the session where it is asked for before the page knows who is there', async () => {
    site(team, IN_TEAM, ...CONFIRMING)
    const { result } = renderHook(() => useElevation())
    const work = vi.fn(() => 'given')
    const answer = ask(result, work)
    expect(result.current.asking).toBe(false)
    await waitFor(() => expect(result.current.asking).toBe(true))
    expect(work).not.toHaveBeenCalled()
    await confirm(result)
    expect(await answer).toBe('given')
  })
})

describe('an action nobody needs to confirm for', () => {
  it('is done in the same call, as a click that opens a window needs', async () => {
    const { result } = await shown(...CONFIRMING)
    await confirm(result)
    const work = vi.fn(() => 'done')
    const answer = result.current.run(work)
    expect(work).toHaveBeenCalledTimes(1)
    expect(await answer).toBe('done')
    expect(result.current.asking).toBe(false)
  })

  it('is done at once for a member who holds nothing beyond reading', async () => {
    site(team, 'the viewer with a password, in no team')
    const { result } = renderHook(() => useElevation())
    await waitFor(() => expect(result.current.ways.password).toBe(true))
    expect(await result.current.run(() => 'mine')).toBe('mine')
    await expect(result.current.run(() => Promise.reject(new Error('refused')))).rejects.toThrow('refused')
    await expect(
      result.current.run(() => {
        throw new Error('at once')
      }),
    ).rejects.toThrow('at once')
    expect(result.current.asking).toBe(false)
  })
})

describe('an action nobody confirmed for', () => {
  it('is not done once cancelled, though they confirm later, and answers undefined', async () => {
    const { result } = await shown(...CONFIRMING)
    const work = vi.fn()
    const answer = ask(result, work)
    act(() => result.current.cancel())
    expect(result.current.asking).toBe(false)
    expect(await answer).toBeUndefined()
    await confirm(result)
    expect(result.current.elevated).toBe(true)
    expect(work).not.toHaveBeenCalled()
  })

  it('starts afresh the next time it is asked about, the last wrong code forgotten', async () => {
    const { result } = await shown('a code to confirm who they are, asked', 'a wrong code')
    ask(result, () => {}, 'one')
    await act(() => result.current.requestCode())
    await act(() => result.current.elevateWithCode({ code: '00000000' }).catch(() => {}))
    expect(result.current.error).toMatchObject({ reason: 'email_code_wrong' })
    act(() => result.current.cancel())
    ask(result, () => {}, 'two')
    // The code already mailed is still good, so the page needn't ask for another.
    expect(result.current).toMatchObject({ asking: 'two', status: 'idle', error: null, codeSent: { resendAfterSeconds: 60 } })
  })

  it('is let go by another asked for after it', async () => {
    const { result } = await shown(...CONFIRMING)
    const [first, second] = [vi.fn(), vi.fn(() => 'second')]
    const dropped = ask(result, first, 'one')
    const kept = ask(result, second, 'two')
    expect(await dropped).toBeUndefined()
    expect(result.current.asking).toBe('two')
    await confirm(result)
    expect(await kept).toBe('second')
    expect(first).not.toHaveBeenCalled()
  })

  it('goes with the component that asked', async () => {
    const { result, unmount } = await shown(...CONFIRMING)
    const elsewhere = renderHook(() => useElevation())
    const work = vi.fn()
    const answer = ask(result, work)
    unmount()
    expect(await answer).toBeUndefined()
    await confirm(elsewhere.result)
    expect(work).not.toHaveBeenCalled()
  })

  it('goes when they sign out, and is never done for whoever signs in next', async () => {
    const { result } = await shown()
    const work = vi.fn()
    const answer = ask(result, work)
    getClient().fetchFn = async () => new Response(null, { status: 204 })
    await act(() => signOut())
    expect(await answer).toBeUndefined()
    expect(result.current.asking).toBe(false)
    expect(work).not.toHaveBeenCalled()
  })
})

describe('a sensitive change to their own account, long after they signed in', () => {
  const REFUSED = 'a first second factor, long after the sign-in'
  const enroll = () => request('POST', '/auth/2fa/totp/enroll')

  async function signedInAWhileAgo(...labels) {
    // This tape's confirmation ends at midnight.
    vi.setSystemTime('2025-12-31T23:59:00Z')
    const fetchFn = site(stepUp, 'the viewer, long after the sign-in', ...labels)
    const hook = renderHook(() => useElevation())
    await waitFor(() => expect(hook.result.current.ways.password).toBe(true))
    expect(hook.result.current.available).toBe(false)
    return { fetchFn, ...hook }
  }

  it('is kept when the engine asks who they are, and asked again once they have said', async () => {
    const { result, fetchFn } = await signedInAWhileAgo(REFUSED, 'the member confirms who they are', 'the viewer, confirmed', 'the enrollment, asked again')
    const answer = ask(result, enroll, 'Add a second factor')
    await waitFor(() => expect(result.current.asking).toBe('Add a second factor'))
    await act(() => result.current.elevate({ password: '<redacted>' }))
    expect(await answer).toEqual({ otpauth_uri: '<redacted>', secret: '<redacted>' })
    expect(result.current.asking).toBe(false)
    expect(fetchFn.left()).toBe(0)
  })

  it('is not asked about twice: refused again, it is an error', async () => {
    const { result } = await signedInAWhileAgo(REFUSED, 'the member confirms who they are', 'the viewer, confirmed', REFUSED)
    const answer = ask(result, enroll).catch((error) => error.kind)
    await waitFor(() => expect(result.current.asking).toBe(true))
    await act(() => result.current.elevate({ password: '<redacted>' }))
    expect(await answer).toBe('step-up')
    expect(result.current.asking).toBe(false)
  })
})

describe('someone who signs out while the engine is refusing what they asked for', () => {
  it('is asked nothing, and it is not done', async () => {
    site(stepUp, 'the viewer, long after the sign-in')
    vi.setSystemTime('2025-12-31T23:59:00Z')
    const { result } = renderHook(() => useElevation())
    await waitFor(() => expect(result.current.ways.password).toBe(true))
    let refuse
    const work = vi.fn(() => new Promise((_, reject) => (refuse = reject)))
    const answer = ask(result, work, 'Add a second factor')
    getClient().fetchFn = async () => new Response(null, { status: 204 })
    await act(() => signOut())
    await act(async () => refuse(Object.assign(new Error('refused'), { kind: 'step-up' })))
    expect(await answer).toBeUndefined()
    expect(result.current.asking).toBe(false)
    expect(work).toHaveBeenCalledTimes(1)
  })
})

describe('a confirmation that ended while the page slept', () => {
  it('is asked for again, and the action is done after it', async () => {
    const { result } = await shown(...CONFIRMING)
    await confirm(result)
    expect(result.current.elevated).toBe(true)
    // The clock went on and no timer fired, as on a laptop that was closed.
    vi.setSystemTime('2026-01-01T01:00:00Z')
    const work = vi.fn(() => 'done')
    const answer = ask(result, work)
    expect(work).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ asking: true, elevated: false })
    // They confirm again, until later than the first time.
    const until = '2026-01-01T01:05:00Z'
    const { body: viewer } = team.steps.find((s) => s.label === 'the viewer, confirmed').response
    getClient().fetchFn = async (url) => Response.json(url.endsWith('/auth/me') ? { ...viewer, elevation: { ...viewer.elevation, until } } : { elevated_until: until })
    await act(() => result.current.elevate({ password: 'the password' }))
    expect(await answer).toBe('done')
    expect(result.current).toMatchObject({ asking: false, elevated: true })
  })
})
