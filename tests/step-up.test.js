// @vitest-environment jsdom
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { request } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const recording = tape('step-up')

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a change to how a member signs in, long after they signed in', () => {
  it('is refused step-up, saying how they can confirm, and taken once they do', async () => {
    getClient().fetchFn = answering(recording, 'a first second factor, long after the sign-in', 'the member confirms who they are', 'the enrollment, asked again')
    getClient().session = { status: 'authenticated', viewer: { account: { uuid: 'member' } }, error: null }
    const refused = await request('POST', '/auth/2fa/totp/enroll').catch((e) => e)
    expect(refused).toMatchObject({ kind: 'step-up', status: 403, extensions: { has_password: true, email_code: true } })
    // Confirming who they are is the proof: elevate() sends this, then reads the session again.
    expect(await request('POST', '/auth/elevate', { body: { password: '<redacted>' } })).toMatchObject({ elevated_until: expect.any(String) })
    expect(await request('POST', '/auth/2fa/totp/enroll')).toEqual({ otpauth_uri: '<redacted>', secret: '<redacted>' })
  })
})
