// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { confirmVisitorRequest, readMailedLink, sendVisitorRequest, useMailedLink, useVisitorRequest } from '../src/index.js'
import { tape, WITH_ENGINE } from './replay.js'

const visits = tape('visitor-request')
const stepOf = (label) => visits.steps.find((s) => s.label === label)
const ENQUIRY = '@acme/enquiry'
const ASKED = stepOf("a visitor's request, sent").request.body
const REQUESTS = { endpoint: '/_visitor-request', challenge: '/_visitor-request/challenge', confirm: '/_api/visitor-requests/confirm' }
const PUZZLE = { algorithm: 'SHA-256', challenge: '', maxnumber: 10, salt: 'salt', signature: 'signed' }

/** A site whose host protects its forms, answering each send with the recorded step named. */
async function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb({ config: { services: { backend: { endpoint: '/_api' }, requests: REQUESTS } } })
  // The puzzle: the number 0 solves it, a hash the test makes, since a challenge is the host's own.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('salt0'))
  const puzzle = { ...PUZZLE, challenge: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('') }
  const calls = []
  const steps = labels.map(stepOf)
  getClient().fetchFn = async (url, init = {}) => {
    const path = new URL(url, 'https://site.test').pathname
    calls.push({ path, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined })
    if (path === REQUESTS.challenge) return new Response(JSON.stringify(puzzle), { status: 200, headers: { 'content-type': 'application/json' } })
    const step = steps.shift()
    if (!step) throw new Error(`no step left for ${path}`)
    const want = new URL(step.request.url.replace(/\{origin[^}]*\}/, 'https://site.test')).pathname
    if (want !== path) throw new Error(`"${step.label}" recorded ${want}, and the client asked ${path}`)
    const { status, headers, body } = step.response
    const kept = { 'content-type': headers['content-type'] ?? 'application/json' }
    if (headers['x-uniweb-error']) kept['x-uniweb-error'] = headers['x-uniweb-error']
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: kept })
  }
  return calls
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  globalThis.localStorage.clear()
})

describe("a visitor's request", () => {
  it("goes to the host's protected address with the proof its challenge asks, and is mailed a link", async () => {
    const calls = await site("a visitor's request, sent")
    expect(await sendVisitorRequest({ schema: ENQUIRY, data: ASKED.data, email: ASKED.email })).toEqual({ expiresAt: expect.any(String), resendAfterSeconds: 60 })
    const sent = calls.find((c) => c.path === REQUESTS.endpoint)
    expect(sent.body).toEqual(ASKED)
    expect(sent.headers['X-Proof']).toEqual(expect.any(String))
    expect(calls[0].path).toBe(REQUESTS.challenge)
  })

  it('is confirmed from the link, once', async () => {
    const calls = await site('the request, confirmed from the link', 'the link again, once used')
    expect(await confirmVisitorRequest('the-token')).toEqual({ confirmed: true })
    expect(calls[0]).toMatchObject({ path: REQUESTS.confirm, body: { token: 'the-token' } })
    expect(calls[0].headers['X-Proof']).toBeUndefined()
    await expect(confirmVisitorRequest('the-token')).rejects.toMatchObject({ kind: 'invalid', reason: 'visitor_request_link_invalid' })
  })

  it("is refused, saying why: the host's proof, an address that just sent one, a staff field, a type that takes none", async () => {
    await site('the same proof, sent again', 'the same request, sent again at once', 'a request filling a field the type keeps for its staff', 'a request for a type that takes none')
    const send = (data = ASKED.data) => sendVisitorRequest({ schema: ENQUIRY, data, email: ASKED.email }).catch((e) => e)
    expect(await send()).toMatchObject({ kind: 'forbidden', status: 403, reason: 'proof-replayed' })
    expect(await send()).toMatchObject({ kind: 'rate-limited', reason: 'visitor_request_throttled', extensions: { retry_after_seconds: 60 } })
    expect(await send({ brief: { name: 'Ada', status: 'done' } })).toMatchObject({ kind: 'invalid', reason: 'visitor_request_invalid', extensions: { section: 'brief', field: 'status' } })
    expect(await send()).toMatchObject({ kind: 'absent', reason: 'visitor_request_closed' })
  })

  it("is refused where the site's host protects no forms, with nothing sent", async () => {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    const fetchFn = vi.fn()
    getClient().fetchFn = fetchFn
    await expect(sendVisitorRequest({ schema: ENQUIRY, data: ASKED.data, email: ASKED.email })).rejects.toMatchObject({ kind: 'disabled', title: 'No Requests' })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('reads a request link, and confirms it only when the person does', async () => {
    expect(readMailedLink('?request=a%2Dtoken')).toEqual({ step: 'request', token: 'a-token', from: null })
    const calls = await site('the request, confirmed from the link')
    vi.stubGlobal('location', new URL('https://site.test/?request=a%2Dtoken'))
    const { result } = renderHook(() => useMailedLink())
    expect(result.current.step).toBe('request')
    expect(calls).toHaveLength(0)
    await act(() => result.current.confirm())
    expect(result.current.status).toBe('done')
    expect(calls[0].body).toEqual({ token: 'a-token' })
  })

  it('useVisitorRequest sends, and holds what the engine answered, and its link knows the page it was sent from', async () => {
    globalThis.history.replaceState(null, '', '/book')
    await site("a visitor's request, sent")
    const { result } = renderHook(() => useVisitorRequest({ schema: ENQUIRY }))
    await act(() => result.current.send({ data: ASKED.data, email: ASKED.email }))
    expect(result.current).toMatchObject({ status: 'done', sent: { resendAfterSeconds: 60 } })
    expect(readMailedLink('?request=a-token').from).toBe('/book')
    globalThis.history.replaceState(null, '', '/')
  })
})
