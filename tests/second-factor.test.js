// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { completeChallenge, confirmEmailCode, currentSession, requestEmailCode, signIn, useSignIn } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const factor = tape('second-factor')
const DEE = { username: 'dee@example.com', password: 'the password' }

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(factor, ...labels)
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

describe('an account with a second factor', () => {
  it('signs in by password, then the code its authenticator shows', async () => {
    const fetchFn = site('a sign-in, its second factor asked', 'the code', 'the viewer, signed in')
    expect(await signIn(DEE)).toEqual({ ok: false, viewer: null, challenge: { kind: 'totp' } })
    // The challenge the engine answered is what the code finishes; the page never holds it.
    const done = await completeChallenge('123456')
    expect(fetchFn.calls[1].body).toEqual({ challenge_token: factor.steps[0].response.body.challenge_token, code: '123456' })
    expect(done).toMatchObject({ ok: true, challenge: null, viewer: { account: { handle: 'dee' } } })
    expect(currentSession().status).toBe('authenticated')
  })

  it('takes one code a sign-in: a wrong one ends the attempt, and the sign-in starts again', async () => {
    const fetchFn = site('a sign-in, its second factor asked', 'a wrong code')
    await signIn(DEE)
    await expect(completeChallenge('000000')).rejects.toMatchObject({ kind: 'auth', status: 401 })
    await expect(completeChallenge('123456')).rejects.toMatchObject({ kind: 'invalid', title: 'No Challenge' })
    expect(fetchFn.calls).toHaveLength(2)
  })

  it('signs in by an emailed code, then the code its authenticator shows', async () => {
    site('a code to sign in, asked', 'the emailed code, its second factor asked', 'the code after the emailed one', 'the viewer, signed in by both')
    await requestEmailCode({ email: DEE.username })
    expect(await confirmEmailCode('12345678')).toMatchObject({ ok: false, challenge: { kind: 'totp' } })
    expect(await completeChallenge('123456')).toMatchObject({ ok: true })
  })

  it('useSignIn holds the challenge for the code field, and drops it after a wrong code', async () => {
    site('a sign-in, its second factor asked', 'a wrong code')
    const { result } = renderHook(() => useSignIn())
    await act(() => result.current.signIn(DEE))
    expect(result.current.challenge).toEqual({ kind: 'totp' })
    await act(() => result.current.completeChallenge('000000').catch(() => {}))
    expect(result.current.challenge).toBeNull()
    expect(result.current.status).toBe('error')
  })
})
