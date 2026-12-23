// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { giveGift, readSession, useChanges, useHolders } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const recording = tape('gifts')
const stepIn = (label) => recording.steps.find((s) => s.label === label)
const GIVEN = stepIn('a note to give').request.body.uuid
const BEN = stepIn('who the second account is').response.body.account

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

const show = () => renderHook(() => useHolders({ schema: NOTE, uuid: GIVEN }))

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime('2027-01-04T12:00:00Z')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a list that changes as other people act', () => {
  it('is read again as a component comes to show it, and what was read before is shown meanwhile', async () => {
    const fetchFn = site('who gives it', 'who holds it, until a day', 'who holds it, after')
    const first = show()
    await waitFor(() => expect(first.result.current.holders).toHaveLength(1))
    first.unmount()
    // A minute later, someone comes back to the screen; their gift was ended elsewhere meanwhile.
    vi.setSystemTime('2027-01-04T12:01:00Z')
    const seen = []
    const second = renderHook(() => {
      const read = useHolders({ schema: NOTE, uuid: GIVEN })
      seen.push([read.status, read.holders.length, read.refreshing])
      return read
    })
    await waitFor(() => expect(second.result.current.holders).toHaveLength(0))
    // Never a loading state over a list the page has: the one kept, then the one read.
    expect(seen[0]).toEqual(['ready', 1, false])
    expect(seen).toContainEqual(['ready', 1, true])
    expect(seen.map(([status]) => status)).not.toContain('loading')
    expect(second.result.current).toMatchObject({ status: 'ready', refreshing: false })
    expect(fetchFn.left()).toBe(0)
  })

  it('is not read again by a component beside another, or by one shown a moment after', async () => {
    const fetchFn = site('who gives it', 'who holds it, until a day')
    const first = show()
    const beside = show()
    await waitFor(() => expect(first.result.current.status).toBe('ready'))
    await waitFor(() => expect(beside.result.current.status).toBe('ready'))
    vi.setSystemTime('2027-01-04T12:00:05Z')
    const after = show()
    expect(after.result.current).toMatchObject({ status: 'ready', refreshing: false })
    expect(fetchFn.calls).toHaveLength(2)
  })

  it('is not read again while it stays on the page', async () => {
    const fetchFn = site('who gives it', 'who holds it, until a day')
    const { result, rerender } = show()
    await waitFor(() => expect(result.current.status).toBe('ready'))
    vi.setSystemTime('2027-01-04T13:00:00Z')
    rerender()
    expect(result.current).toMatchObject({ status: 'ready', refreshing: false })
    expect(fetchFn.calls).toHaveLength(2)
  })
})

describe('the change log', () => {
  it('is read again after a change made on the page, whatever it was', async () => {
    const log = tape('changes')
    let asked = 0
    const inTurn = site('who gives it', 'given to an account by its id')
    getClient().fetchFn = (url, init) => {
      if (!String(url).includes('/changes')) return inTurn(url, init)
      asked += 1
      return Promise.resolve(new Response(JSON.stringify(log.steps.find((s) => s.label === 'its changes').response.body), { headers: { 'content-type': 'application/json' } }))
    }
    await readSession()
    const { result } = renderHook(() => useChanges())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => giveGift({ schema: NOTE, uuid: GIVEN, to: BEN.uuid }))
    await waitFor(() => expect(asked).toBe(2))
  })
})
