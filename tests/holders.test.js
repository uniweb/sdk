// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { listHolders, useHolders } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const recording = tape('holders')
const stepIn = (label) => recording.steps.find((s) => s.label === label)
const FREE = stepIn('the store, read by its owner').response.body.offerings.find((o) => o.price === 0).entry.uuid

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

describe('who holds an entry, read by whoever administers it', () => {
  it('reads a page at a time, oldest account first', async () => {
    const fetchFn = site('who holds the free entry, a page of one', 'who holds the free entry, the next page', 'who holds the free entry, every one')
    const first = await listHolders({ schema: NOTE, uuid: FREE, limit: 1 })
    expect(first.status).toBe('ready')
    expect(first.holders.map((h) => h.account.handle)).toEqual(['paid-fbd6c2'])
    expect(first.next).not.toBeNull()
    const second = await listHolders({ schema: NOTE, uuid: FREE, limit: 1, after: first.next })
    expect(second).toMatchObject({ holders: [{ account: { handle: 'subscriber' }, sources: ['purchase'] }], next: null })
    expect(fetchFn.calls[1].query).toEqual({ model: NOTE, limit: '1', after: String(first.next) })
    expect((await listHolders({ schema: NOTE, uuid: FREE })).holders).toHaveLength(2)
  })

  it('useHolders reads more, a page at a time, until there is none', async () => {
    site('who the owner is', 'who holds the free entry, a page of one', 'who holds the free entry, the next page')
    const { result } = renderHook(() => useHolders({ schema: NOTE, uuid: FREE, limit: 1 }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.holders).toHaveLength(1)
    expect(result.current.next).not.toBeNull()
    await act(() => result.current.more())
    expect(result.current.holders.map((h) => h.account.handle)).toEqual(['paid-fbd6c2', 'subscriber'])
    expect(result.current.next).toBeNull()
  })
})
