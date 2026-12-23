// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { elevate, listChanges, listPayments, readSession, refreshSession, useChanges, usePayments } from '../src/index.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const PACK = '@acme/pack'
const log = tape('changes')
const paid = tape('payments')
const stepIn = (from, label) => from.steps.find((s) => s.label === label)
const ENTRY = stepIn(log, 'a note made').request.body.uuid
const SINCE = stepIn(paid, 'the payments').request.query.since
const LATER = stepIn(log, 'its changes, until the moment of the third').request.query.until
const { until: CONFIRMED_UNTIL } = stepIn(paid, 'the viewer, confirmed').response.body.elevation

function site(from, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(from, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

/** The clock a second before the tape's confirmation ends, so whoever confirmed on it still has. */
function whileConfirmed() {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.parse(CONFIRMED_UNTIL) - 1000)
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('who changed what', () => {
  it('reads the changes newest first, as the engine words them', async () => {
    site(log, 'its changes')
    const { status, changes, next } = await listChanges({ schema: NOTE, uuid: ENTRY })
    expect({ status, next }).toEqual({ status: 'ready', next: null })
    expect(changes.map((c) => c.act)).toEqual(['deleted', 'gift.ended', 'gift.given', 'gift.ended', 'gift.given', 'gift.given', 'enabled', 'disabled', 'edited', 'created'])
    // A deleted entry still reads by its title.
    expect(changes[0]).toMatchObject({ actor: { handle: 'mia' }, entry: { uuid: ENTRY, model_name: NOTE, title: 'Minutes of June' } })
  })

  it('reads a page at a time, or every page with all', async () => {
    const fetchFn = site(log, 'its changes, a page of four', 'its changes, the next page', 'its changes, read whole')
    const first = await listChanges({ schema: NOTE, uuid: ENTRY, limit: 4 })
    expect(first.changes).toHaveLength(4)
    const second = await listChanges({ schema: NOTE, uuid: ENTRY, limit: 4, after: first.next })
    expect(second.changes).toHaveLength(4)
    expect(second.changes[0].at < first.changes[3].at).toBe(true)
    expect((await listChanges({ schema: NOTE, uuid: ENTRY, all: true })).changes).toHaveLength(10)
    expect(fetchFn.left()).toBe(0)
  })

  it('keeps one type’s, or every type’s, between two days', async () => {
    const since = stepIn(log, 'the changes of its type, until the moment of the third').request.query.since
    const fetchFn = site(log, 'the changes of its type, until the moment of the third', 'the changes of every type, until the moment of the third')
    expect((await listChanges({ schema: NOTE, since, until: LATER })).changes.every((c) => c.at < LATER)).toBe(true)
    await listChanges({ since, until: LATER })
    expect(fetchFn.left()).toBe(0)
  })

  it('takes a day as the reader’s, the last one whole', async () => {
    const calls = []
    site(log)
    getClient().fetchFn = async (url) => {
      calls.push(Object.fromEntries(new URL(url, 'https://site.test').searchParams))
      return new Response(JSON.stringify(stepIn(log, 'its changes').response.body), { headers: { 'content-type': 'application/json' } })
    }
    await listChanges({ since: '2027-01-01', until: '2027-01-31' })
    expect(calls[0]).toEqual({ since: new Date(2027, 0, 1).toISOString(), until: new Date(2027, 1, 1).toISOString() })
  })

  it('is forbidden until the viewer confirms who they are, and absent signed out or with no engine', async () => {
    const none = { changes: [], next: null }
    site(log, 'the viewer, a manager', 'its changes, before the viewer confirms who they are', 'its changes, read signed out')
    await readSession()
    expect(await listChanges({ schema: NOTE, uuid: ENTRY })).toEqual({ status: 'forbidden', ...none })
    expect(await listChanges({ schema: NOTE, uuid: ENTRY })).toEqual({ status: 'absent', ...none })
    globalThis.uniweb = undefined
    createUniweb(WITHOUT_ENGINE)
    expect(await listChanges()).toEqual({ status: 'absent', ...none })
  })

  it('throws for a type nobody has, and refuses a day that isn’t one before asking', async () => {
    const fetchFn = site(log, 'the changes of a type nobody has')
    await expect(listChanges({ schema: '@acme/nothing' })).rejects.toMatchObject({ kind: 'absent' })
    await expect(listChanges({ since: 'June' })).rejects.toMatchObject({ kind: 'invalid', title: 'No Such Day' })
    expect(fetchFn.calls).toHaveLength(1)
  })

  it('useChanges reads more, a page at a time', async () => {
    site(log, 'the viewer, confirmed', 'its changes, a page of four', 'its changes, the next page')
    const { result } = renderHook(() => useChanges({ schema: NOTE, uuid: ENTRY, limit: 4 }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.changes).toHaveLength(4)
    await act(() => result.current.more())
    expect(result.current.changes).toHaveLength(8)
    expect(result.current).toMatchObject({ loadingMore: false, moreError: null })
  })

  it('useChanges asks nothing for null, and once for a Date made on each render', async () => {
    const fetchFn = site(log, 'the viewer, confirmed')
    const { result, rerender } = renderHook((options) => useChanges(options), { initialProps: null })
    await waitFor(() => expect(fetchFn.calls.length).toBeLessThanOrEqual(1))
    expect(result.current).toMatchObject({ status: 'absent', changes: [] })
    let asked = 0
    const answer = getClient().fetchFn
    getClient().fetchFn = async (url, init) => {
      if (!String(url).includes('/changes')) return answer(url, init)
      asked += 1
      return new Response(JSON.stringify(stepIn(log, 'its changes').response.body), { headers: { 'content-type': 'application/json' } })
    }
    rerender({ since: new Date(2027, 0, 1, 9) })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    rerender({ since: new Date(2027, 0, 1, 10) })
    rerender({ since: new Date(2027, 0, 1, 11) })
    expect(result.current).toMatchObject({ status: 'ready', refreshing: false })
    expect(asked).toBe(1)
  })
})

describe('the payments the store took', () => {
  it('reads them newest first, a page at a time or whole', async () => {
    const fetchFn = site(paid, 'the payments, a page of one', 'the payments, the next page', 'the payments, a page of one', 'the payments, the next page', 'the payments, read whole')
    const first = await listPayments({ since: SINCE, limit: 1 })
    expect(first.payments).toEqual([
      {
        kind: 'first',
        paid_at: expect.any(String),
        amount: 900,
        currency: 'cad',
        person: expect.objectContaining({ handle: 'buyer' }),
        records: [{ uuid: expect.any(String), model: NOTE, title: 'Monthly letters' }],
      },
    ])
    const second = await listPayments({ since: SINCE, limit: 1, after: first.next })
    expect(second).toMatchObject({ status: 'ready', payments: [{ kind: 'purchase', amount: 4900 }], next: null })
    expect((await listPayments({ since: SINCE, limit: 1, all: true })).payments.map((p) => p.amount)).toEqual([900, 4900])
    expect((await listPayments({ since: SINCE, all: true })).payments).toHaveLength(2)
    expect(fetchFn.left()).toBe(0)
  })

  it('is forbidden until the viewer confirms who they are, then ready, with nothing in it where there is none', async () => {
    whileConfirmed()
    const none = { payments: [], next: null }
    site(paid, 'the viewer, a manager', 'the payments, before the viewer confirms who they are', 'the viewer confirms who they are', 'the viewer, confirmed', 'the payments for the packs')
    await readSession()
    expect(await listPayments({ since: SINCE })).toEqual({ status: 'forbidden', ...none })
    await elevate({ password: 'theirs' })
    expect(await listPayments({ since: SINCE, schema: PACK })).toEqual({ status: 'ready', ...none })
  })

  it('waits for a session being read again before it says an empty answer is forbidden', async () => {
    whileConfirmed()
    site(paid, 'the viewer, a manager')
    await readSession()
    // The viewer has just confirmed: the session is asked again, and the payments' answer lands first.
    let answerSession
    const json = (label) => new Response(JSON.stringify(stepIn(paid, label).response.body), { headers: { 'content-type': 'application/json' } })
    getClient().fetchFn = (url) => (String(url).includes('/auth/me') ? new Promise((resolve) => (answerSession = () => resolve(json('the viewer, confirmed')))) : Promise.resolve(json('the payments for the packs')))
    const session = refreshSession()
    const payments = listPayments({ since: SINCE, schema: PACK })
    await new Promise((resolve) => setTimeout(resolve, 20))
    answerSession()
    await session
    expect(await payments).toEqual({ status: 'ready', payments: [], next: null })
  })

  it('usePayments is forbidden to a buyer, and read by itself once the viewer confirms', async () => {
    whileConfirmed()
    const fetchFn = site(paid, 'the viewer, a manager', 'the payments, before the viewer confirms who they are', 'the viewer confirms who they are', 'the viewer, confirmed', 'the payments')
    // After the confirmation the session and the payments are asked for at once, in either order.
    const inTurn = getClient().fetchFn
    getClient().fetchFn = (url, init) => {
      const confirmed = fetchFn.calls.length >= 3
      if (!confirmed) return inTurn(url, init)
      const label = String(url).includes('/auth/me') ? 'the viewer, confirmed' : 'the payments'
      return Promise.resolve(new Response(JSON.stringify(stepIn(paid, label).response.body), { headers: { 'content-type': 'application/json' } }))
    }
    const { result } = renderHook(() => usePayments({ since: SINCE }))
    await waitFor(() => expect(result.current.status).toBe('forbidden'))
    await act(() => elevate({ password: 'theirs' }))
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', payments: [{ amount: 900 }, { amount: 4900 }], next: null }))
  })
})
