// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { useAgent, useConversations } from '../src/index.js'
import { answering, BASE, tape, WITH_ENGINE } from './replay.js'

const kept = tape('conversations')
const MEMBER = Object.freeze({ status: 'authenticated', viewer: Object.freeze({ account: Object.freeze({ uuid: 'member' }) }), error: null })
const FISH = 'Name one fish that lives on a coral reef.'
const KEPT = kept.steps.find((s) => s.label === 'a conversation begun, with its first exchange').request.body.uuid
const REOPENED = [
  'the conversation read whole',
  'the definition in English',
  'the picture read back from its address',
  'the PDF read back from its address',
  'the text read back from its address',
]

/** A site whose agent answers from its tape, and whose engine keeps conversations as the conversations tape does. */
function site({ agent = [], store = [] } = {}) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const client = getClient()
  client.session = MEMBER
  const toAgent = answering(tape('solution-agent'), ...agent)
  const toStore = answering(kept, ...store)
  client.fetchFn = (url, init = {}) => (new URL(url, 'https://site.test').pathname.startsWith(`${BASE}/solution-agent`) ? toAgent : toStore)(url, init)
  return { toAgent, toStore }
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('useAgent, saving', () => {
  it('keeps the conversation as it goes, and says how it is kept', async () => {
    site({ agent: ['the door, to a member the owner admitted', 'a message, streamed'], store: ['a conversation begun, with its first exchange'] })
    const { result } = renderHook(() => useAgent({ save: true }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.saved).toBe(null)
    await act(() => result.current.send(FISH))
    await waitFor(() => expect(result.current.saved).toEqual({ id: expect.any(String), title: FISH }))
    expect(result.current.saveError).toBe(null)
    expect(result.current.saveStopped).toBe(false)
  })

  it('reopens a saved conversation in place of the one open', async () => {
    site({ agent: ['the door, to a member the owner admitted'], store: REOPENED })
    const { result } = renderHook(() => useAgent({ save: true }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => result.current.resume(KEPT))
    expect(result.current.saved).toEqual({ id: KEPT, title: 'Plan a course on bread' })
    expect(result.current.turns.map((turn) => turn.kind)).toEqual(['member', 'agent', 'tool', 'thinking', 'agent', 'member', 'agent'])
    expect(result.current.working).toBe(false)
  })

  it('says why a conversation couldn’t be reopened, and keeps the one open', async () => {
    site({ agent: ['the door, to a member the owner admitted'], store: ['read by a second member', 'the definition in English'] })
    const { result } = renderHook(() => useAgent({ save: true }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => result.current.resume(KEPT).catch(() => {}))
    expect(result.current.actionError).toMatchObject({ kind: 'absent' })
    expect(result.current).toMatchObject({ working: false, saved: null, turns: [], canRetry: false })
  })

  it('offers no asking again while it says why a conversation couldn’t be reopened', async () => {
    const { toAgent } = site({ agent: ['the door, to a member the owner admitted'], store: ['read by a second member', 'the definition in English'] })
    const { result } = renderHook(() => useAgent({ name: 'reopening' }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    // The open conversation's message went unanswered, the engine out of reach after asking again twice.
    const client = getClient()
    const reach = client.fetchFn
    client.fetchFn = (url, init = {}) => (new URL(url, 'https://site.test').pathname.startsWith(`${BASE}/solution-agent`) ? Promise.reject(new TypeError('fetch failed')) : reach(url, init))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await act(async () => {
        const sending = result.current.send(FISH).catch(() => {})
        for (let i = 0; i < 20; i += 1) await vi.advanceTimersByTimeAsync(500)
        await sending
      })
    } finally {
      vi.useRealTimers()
    }
    expect(result.current.canRetry).toBe(true)
    await act(() => result.current.resume(KEPT).catch(() => {}))
    expect(result.current).toMatchObject({ actionError: { kind: 'absent' }, canRetry: false })
    expect(toAgent.calls).toHaveLength(1)
  })
})

describe('useConversations', () => {
  it('lists the member’s conversations, and reads them again once one is renamed', async () => {
    const { toStore } = site({
      store: ['the member’s conversations', 'the conversation read whole', 'the definition in English', 'the conversation renamed', 'the member’s conversations'],
    })
    const { result } = renderHook(() => useConversations())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.conversations).toEqual([{ id: KEPT, title: 'Plan a course on bread', updated: expect.any(String) }])
    await act(() => result.current.rename(KEPT, 'Bread, a course'))
    expect(toStore.calls[3].body).toMatchObject({ kind: 'update', data: { title: 'Bread, a course' } })
    await waitFor(() => expect(toStore.left()).toBe(0))
    expect(result.current).toMatchObject({ working: false, actionError: null })
  })
})
