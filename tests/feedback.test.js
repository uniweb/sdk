import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { adminHref, readSession, sendFeedback } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const feedback = tape('feedback')
const link = tape('admin-link')

function site(recording, ...labels) {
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
  vi.unstubAllGlobals()
})

describe("a member's feedback", () => {
  it('is sent with its kind, rating and page, and answered with its id', async () => {
    const fetchFn = site(feedback, 'feedback')
    expect(await sendFeedback({ message: 'The new schedule is clear.', kind: 'idea', rating: 5, page: '/schedule', language: 'en' })).toEqual({ id: expect.any(Number) })
    expect(fetchFn.calls[0].body).toEqual({ message: 'The new schedule is clear.', kind: 'idea', rating: 5, page: '/schedule', language: 'en' })
  })

  it('is refused what the engine refuses, and refused empty before anything is asked', async () => {
    const fetchFn = site(feedback, 'feedback rated out of range', 'feedback of a kind there is none of')
    await expect(sendFeedback({ message: 'Fine.', rating: 9 })).rejects.toMatchObject({ kind: 'invalid', status: 400 })
    await expect(sendFeedback({ message: 'Fine.', kind: 'rant' })).rejects.toMatchObject({ kind: 'invalid' })
    await expect(sendFeedback({ message: '  ' })).rejects.toMatchObject({ kind: 'invalid', status: 0 })
    expect(fetchFn.calls).toHaveLength(2)
  })
})

describe('the Admin link', () => {
  it('is null for a member the administration does not admit', async () => {
    site(link, 'the viewer')
    await readSession()
    expect(adminHref()).toBeNull()
  })

  it("is the base's handoff for one it admits, a navigation", async () => {
    site(link, 'the viewer')
    await readSession()
    const viewer = getClient().session.viewer
    getClient().session = Object.freeze({ ...getClient().session, viewer: { ...viewer, capabilities: { admin_app: true } } })
    expect(adminHref()).toBe('/_api/auth/member-handoff')
  })
})
