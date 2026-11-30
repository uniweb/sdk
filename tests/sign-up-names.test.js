// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { ACCOUNT_REASON, readSession, signIn, signUp, useSignUp } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const recording = tape('sign-up-names')
const stepIn = (label) => recording.steps.find((s) => s.label === label)
const FIRST = stepIn('a visitor signs up with a username and a name').request.body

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

describe('a sign-up that names the username and the name', () => {
  it('sends both, and the member then signs in by the username', async () => {
    const fetchFn = site('a visitor signs up with a username and a name', 'the member signs in by the username', 'who the member is')
    await signUp({ email: FIRST.email, password: 'the password', username: ` ${FIRST.username} `, displayName: FIRST.display_name })
    expect(fetchFn.calls[0].body).toEqual({ email: FIRST.email, password: 'the password', username: FIRST.username, display_name: FIRST.display_name })
    await signIn({ username: FIRST.username, password: 'the password' })
    const { viewer } = await readSession()
    expect(viewer.account).toMatchObject({ username: FIRST.username, display_name: 'Named Member' })
  })

  it('refuses a username another account holds, and an empty name', async () => {
    const taken = stepIn('another sign-up with the same username').request.body
    const unnamed = stepIn('a sign-up with an empty name').request.body
    site('another sign-up with the same username', 'a sign-up with an empty name')
    await expect(signUp({ email: taken.email, password: 'the password', username: taken.username })).rejects.toMatchObject({
      kind: 'rule',
      reason: ACCOUNT_REASON.usernameTaken,
      extensions: { username: taken.username },
    })
    await expect(signUp({ email: unnamed.email, password: 'the password', displayName: '' })).rejects.toMatchObject({ kind: 'invalid', status: 400 })
  })

  it('useSignUp passes them on', async () => {
    const fetchFn = site('a visitor signs up with a username and a name')
    const { result } = renderHook(() => useSignUp())
    await act(() => result.current.signUp({ email: FIRST.email, password: 'the password', username: FIRST.username, displayName: FIRST.display_name }))
    expect(fetchFn.calls[0].body).toMatchObject({ username: FIRST.username, display_name: FIRST.display_name })
  })
})
