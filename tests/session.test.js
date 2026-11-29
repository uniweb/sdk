import { createUniweb } from '@uniweb/core'
import { beforeEach, describe, expect, it } from 'vitest'
import { getClient } from '../src/client.js'
import { currentSession, readSession, refreshSession, request, signOut, UniwebError } from '../src/index.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const session = tape('session')

function siteWith(content, ...labels) {
  createUniweb(content)
  const fetchFn = answering(session, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

describe('the session', () => {
  beforeEach(() => {
    globalThis.uniweb = undefined
  })

  it('is anonymous at once on a site with no engine, and asks nothing', async () => {
    const fetchFn = siteWith(WITHOUT_ENGINE)
    expect(currentSession().status).toBe('anonymous')
    expect((await readSession()).status).toBe('anonymous')
    expect(fetchFn.calls).toHaveLength(0)
  })

  it('is loading until the engine answers, then authenticated, with the viewer as the engine describes them', async () => {
    siteWith(WITH_ENGINE, 'the session, signed in')
    expect(currentSession().status).toBe('loading')
    const answered = await readSession()
    expect(answered.status).toBe('authenticated')
    expect(answered.viewer.account.handle).toBe('alice')
    expect(currentSession()).toBe(answered)
  })

  it('is anonymous when the engine says no one is signed in', async () => {
    siteWith(WITH_ENGINE, 'the session, anonymous')
    expect((await readSession()).status).toBe('anonymous')
  })

  it('is read once, however many ask', async () => {
    const fetchFn = siteWith(WITH_ENGINE, 'the session, signed in')
    const [a, b] = await Promise.all([readSession(), readSession()])
    expect(a).toBe(b)
    expect(await readSession()).toBe(a)
    expect(fetchFn.calls).toHaveLength(1)
  })

  it('ends on signing out, and the engine knows no one after', async () => {
    const fetchFn = siteWith(WITH_ENGINE, 'the session, signed in', 'signing out', 'the session, after signing out')
    await readSession()
    expect((await signOut()).status).toBe('anonymous')
    expect(fetchFn.calls[1].headers['x-uniweb-csrf']).toBe('1')
    expect((await refreshSession()).status).toBe('anonymous')
    expect(fetchFn.left()).toBe(0)
  })
})

describe('a refusal', () => {
  beforeEach(() => {
    globalThis.uniweb = undefined
  })

  it('is a UniwebError whose kind a page branches on', async () => {
    siteWith(WITH_ENGINE, 'the session, with a parameter the route does not take')
    const error = await request('GET', '/auth/me', { query: { locale: 'en' } }).catch((e) => e)
    expect(error).toBeInstanceOf(UniwebError)
    expect(error.kind).toBe('invalid')
    expect(error.status).toBe(400)
    expect(error.detail).toBe('Unexpected parameters: locale')
  })

  it('names a write sent without the CSRF header, a defect rather than a state', async () => {
    siteWith(WITH_ENGINE, 'a write without the CSRF header')
    const error = await request('POST', '/auth/logout').catch((e) => e)
    expect(error.kind).toBe('csrf')
    expect(error.status).toBe(403)
  })

  it('says a site has no engine before anything is asked', async () => {
    siteWith(WITHOUT_ENGINE)
    const error = await request('GET', '/auth/me').catch((e) => e)
    expect(error.kind).toBe('disabled')
  })
})
