// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { listHolders, useHolders } from '../src/index.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const recording = tape('holders')
const gifts = tape('gifts')
const stepIn = (label, from = recording) => from.steps.find((s) => s.label === label)
const FREE = stepIn('the store, read by its owner').response.body.offerings.find((o) => o.price === 0).entry.uuid
const GIVEN = stepIn('a note to give', gifts).request.body.uuid
const OTHER = stepIn('another note', gifts).request.body.uuid
const GONE = stepIn('who holds one that isn’t there, read whole', gifts).request.path.split('/').pop()
const BEN = stepIn('who the second account is', gifts).response.body.account
/** The moment the `gifts` tape asks who has held it since. */
const SINCE = stepIn('who holds it, and who has held it since a day', gifts).request.query.ended_since

function site(from, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(from, ...labels)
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

describe('who holds an entry, read by whoever administers it', () => {
  it('reads a page at a time, oldest account first', async () => {
    const fetchFn = site(recording, 'who holds the free entry, a page of one', 'who holds the free entry, the next page', 'who holds the free entry, every one')
    const first = await listHolders({ schema: NOTE, uuid: FREE, limit: 1 })
    expect(first.status).toBe('ready')
    expect(first.holders.map((h) => h.account.handle)).toEqual(['paid-fbd6c2'])
    expect(first.next).not.toBeNull()
    const second = await listHolders({ schema: NOTE, uuid: FREE, limit: 1, after: first.next })
    expect(second).toMatchObject({ holders: [{ account: { handle: 'subscriber' }, sources: ['purchase'] }], next: null })
    expect(fetchFn.calls[1].query).toEqual({ model: NOTE, limit: '1', after: String(first.next) })
    expect((await listHolders({ schema: NOTE, uuid: FREE })).holders).toHaveLength(2)
  })

  it('reads every page with all, as large as a page may be', async () => {
    const fetchFn = site(recording, 'who holds the free entry, a page of one', 'who holds the free entry, the next page')
    const { status, holders, next } = await listHolders({ schema: NOTE, uuid: FREE, all: true, limit: 1 })
    expect({ status, next }).toEqual({ status: 'ready', next: null })
    expect(holders.map((h) => h.account.handle)).toEqual(['paid-fbd6c2', 'subscriber'])
    expect(fetchFn.left()).toBe(0)

    const whole = site(gifts, 'who holds it, read whole')
    expect((await listHolders({ schema: NOTE, uuid: GIVEN, all: true })).holders).toHaveLength(1)
    expect(whole.calls[0].query.limit).toBe('200')
  })

  it('says of each which entry they hold and when it ends, and counts them', async () => {
    site(gifts, 'who holds it, until a day')
    expect(await listHolders({ schema: NOTE, uuid: GIVEN })).toEqual({
      status: 'ready',
      holders: [
        {
          entry: { uuid: GIVEN, model_name: NOTE },
          account: { account_id: 5, uuid: BEN.uuid, handle: 'ben', brief: null },
          email: 'ben@example.com',
          sources: ['comp'],
          since: '2026-01-01T00:00:02.000000Z',
          ends_at: '2026-01-01T00:00:09.000000Z',
        },
      ],
      counts: { active: 1, dated: 1 },
      next: null,
    })
  })

  it('lists too whoever has stopped holding it, since a day', async () => {
    const fetchFn = site(gifts, 'who holds it, after', 'who holds it, and who has held it since a day, after', 'who holds it, and who has held it since a day, read whole')
    expect((await listHolders({ schema: NOTE, uuid: GIVEN })).holders).toEqual([])
    const { holders, counts } = await listHolders({ schema: NOTE, uuid: GIVEN, endedSince: SINCE })
    expect(holders).toEqual([expect.objectContaining({ sources: [], ended_at: expect.any(String) })])
    expect(counts).toEqual({ active: 0, dated: 0 })
    await listHolders({ schema: NOTE, uuid: GIVEN, endedSince: SINCE, all: true })
    expect(fetchFn.left()).toBe(0)
  })

  it('reads several entries whole, in one call, and says what each answered', async () => {
    const fetchFn = site(gifts, 'who holds it, read whole', 'who holds the other, read whole', 'who holds one that isn’t there, read whole')
    // By uuid or by a row, and one named twice is read once.
    const answer = await listHolders({ schema: NOTE, entries: [{ uuid: GIVEN, brief: {} }, OTHER, GONE, GIVEN] })
    expect(answer).toMatchObject({
      status: 'ready',
      holders: [{ entry: { uuid: GIVEN, model_name: NOTE }, account: { handle: 'ben' } }],
      counts: { active: 1, dated: 1 },
      next: null,
      entries: [
        { uuid: GIVEN, status: 'ready', counts: { active: 1, dated: 1 } },
        { uuid: OTHER, status: 'ready', counts: { active: 0, dated: 0 } },
        { uuid: GONE, status: 'absent', counts: null },
      ],
    })
    expect(fetchFn.calls).toHaveLength(3)
  })

  it('of no entries is an empty list, with nothing asked', async () => {
    const fetchFn = site(gifts)
    expect(await listHolders({ schema: NOTE, entries: [] })).toEqual({ status: 'ready', holders: [], counts: null, next: null, entries: [] })
    expect(fetchFn.calls).toHaveLength(0)
  })

  it('is forbidden to someone who only reads the entry, and absent to someone who can’t, and where there is no engine', async () => {
    const none = { holders: [], counts: null, next: null }
    site(gifts, 'who holds it, asked by someone who reads it', 'who holds it, asked by someone who can’t read it')
    expect(await listHolders({ schema: NOTE, uuid: GIVEN })).toEqual({ status: 'forbidden', ...none })
    expect(await listHolders({ schema: NOTE, uuid: GIVEN })).toEqual({ status: 'absent', ...none })
    globalThis.uniweb = undefined
    createUniweb(WITHOUT_ENGINE)
    expect(await listHolders({ schema: NOTE, uuid: GIVEN })).toEqual({ status: 'absent', ...none })
    expect(await listHolders({ schema: NOTE, entries: [GIVEN] })).toMatchObject({ status: 'absent', holders: [] })
  })

  it('refuses a call that names no entry, or no day, before asking', async () => {
    const fetchFn = site(gifts)
    for (const wrong of [
      { uuid: GIVEN },
      { schema: NOTE },
      { schema: NOTE, entries: GIVEN },
      { schema: NOTE, entries: [GIVEN, { brief: {} }] },
      { schema: NOTE, entries: [GIVEN], after: 4 },
      { schema: NOTE, uuid: GIVEN, endedSince: 'January' },
    ]) {
      await expect(listHolders(wrong)).rejects.toMatchObject({ kind: 'invalid' })
    }
    expect(fetchFn.calls).toHaveLength(0)
  })
})

describe('useHolders', () => {
  it('reads more, a page at a time, until there is none', async () => {
    site(recording, 'who the owner is', 'who holds the free entry, a page of one', 'who holds the free entry, the next page')
    const { result } = renderHook(() => useHolders({ schema: NOTE, uuid: FREE, limit: 1 }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.holders).toHaveLength(1)
    expect(result.current.next).not.toBeNull()
    await act(() => result.current.more())
    expect(result.current.holders.map((h) => h.account.handle)).toEqual(['paid-fbd6c2', 'subscriber'])
    expect(result.current.next).toBeNull()
  })

  it('gives the entry and ends a gift of it, and the list is read again after each', async () => {
    const fetchFn = site(
      gifts,
      'who gives it',
      'who holds it, before',
      'given again, until a day',
      'who holds it, until a day',
      'the gift ended',
      'who holds it, after',
    )
    const { result } = renderHook(() => useHolders({ schema: NOTE, uuid: GIVEN }))
    await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', holders: [], counts: { active: 0, dated: 0 } }))
    let given
    await act(async () => {
      given = await result.current.give(BEN.uuid, { until: '2026-01-01' })
    })
    expect(given.holder).toMatchObject({ entry: { uuid: GIVEN }, account: { handle: 'ben' } })
    await waitFor(() => expect(result.current.holders).toHaveLength(1))
    expect(result.current).toMatchObject({ counts: { active: 1, dated: 1 }, working: false, actionError: null })
    await act(() => result.current.end(result.current.holders[0]))
    await waitFor(() => expect(result.current.holders).toEqual([]))
    expect(fetchFn.left()).toBe(0)
  })

  it('keeps a refusal beside the list, and throws it to whoever asked', async () => {
    site(gifts, 'who gives it', 'who holds it, before', 'given to a username nobody has')
    const { result } = renderHook(() => useHolders({ schema: NOTE, uuid: GIVEN }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => expect(result.current.give('nobody-of-that-name')).rejects.toMatchObject({ kind: 'absent' }))
    expect(result.current).toMatchObject({ status: 'ready', working: false, actionError: { kind: 'absent' } })
  })

  it('reads several entries, and acts on the one a holder’s row is about, or the one named', async () => {
    const fetchFn = site(
      gifts,
      'who gives it',
      'who holds it, read whole',
      'who holds the other, read whole',
      'the gift ended',
      'who holds it, read whole',
      'who holds the other, read whole',
      'given to an account by its id',
      'who holds it, read whole',
      'who holds the other, read whole',
    )
    const { result } = renderHook(() => useHolders({ schema: NOTE, entries: [GIVEN, OTHER] }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.entries.map((e) => e.counts.active)).toEqual([1, 0])
    const [ben] = result.current.holders
    await act(() => result.current.end(ben))
    await waitFor(() => expect(fetchFn.calls).toHaveLength(6))
    // Someone who holds none of them: which one to give is the caller's to say.
    await act(() => expect(result.current.give(BEN.uuid)).rejects.toMatchObject({ kind: 'invalid', title: 'Which Entry' }))
    expect(fetchFn.calls).toHaveLength(6)
    await act(() => result.current.give(BEN.uuid, { entry: { uuid: GIVEN } }))
    await waitFor(() => expect(fetchFn.left()).toBe(0))
  })

  it('acts on the entry it reads when a row of another list names the person', async () => {
    const fetchFn = site(gifts, 'who gives it', 'who holds it, before', 'given to an account by its id', 'who holds it, until a day')
    const { result } = renderHook(() => useHolders({ schema: NOTE, uuid: GIVEN }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => result.current.give({ entry: { uuid: OTHER, model_name: NOTE }, account: { uuid: BEN.uuid } }))
    expect(fetchFn.calls[2]).toMatchObject({ path: `/entitlements/${GIVEN}/comps`, body: { account_uuid: BEN.uuid } })
  })

  it('asks nothing until it is given an entry', () => {
    const fetchFn = site(gifts, 'who gives it')
    const { result } = renderHook(() => useHolders(null))
    expect(result.current).toMatchObject({ status: 'absent', holders: [], entries: [], counts: null, next: null })
    expect(fetchFn.calls.every((c) => c.path === '/auth/me')).toBe(true)
  })

  it('shows a call it can’t make as its error', async () => {
    site(gifts, 'who gives it')
    const { result } = renderHook(() => useHolders({ schema: NOTE, uuid: GIVEN, endedSince: 'January' }))
    await waitFor(() => expect(result.current).toMatchObject({ status: 'error', error: { kind: 'invalid', title: 'No Such Day' } }))
  })
})
