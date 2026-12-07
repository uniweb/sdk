// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { openConversation, useAgent } from '../src/index.js'
import { LOOKUP } from '../recorder/agent.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const all = { scenario: 'solution-agent', steps: ['solution-agent', 'solution-agent-off', 'solution-agent-limits'].flatMap((name) => tape(name).steps) }
const MEMBER = Object.freeze({ status: 'authenticated', viewer: Object.freeze({ account: Object.freeze({ uuid: 'member' }) }), error: null })
const FISH = 'Name one fish that lives on a coral reef.'
const QUESTION = all.steps.find((s) => s.label === 'a message the model answers with a tool call, streamed').request.body.request.messages[0].content[0].text

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const client = getClient()
  client.session = MEMBER
  client.fetchFn = answering(all, ...labels)
  return client.fetchFn
}

/** A stream given a frame at a time, failing once its request is stopped. */
function slowly(fetchFn) {
  async function slow(url, init = {}) {
    const res = await fetchFn(url, init)
    if (!/event-stream/.test(res.headers.get('content-type') ?? '')) return res
    const frames = (await res.text()).split(/(?<=\n\n)/)
    const encoder = new TextEncoder()
    const body = new ReadableStream({
      async pull(controller) {
        await new Promise((done) => setTimeout(done, 1))
        if (init.signal?.aborted) controller.error(init.signal.reason)
        else if (frames.length) controller.enqueue(encoder.encode(frames.shift()))
        else controller.close()
      },
    })
    return new Response(body, { status: res.status, headers: res.headers })
  }
  getClient().fetchFn = Object.assign(slow, { calls: fetchFn.calls })
  return fetchFn
}

/** The engine out of reach for the next `times` calls: each fails as a network does. */
function unreachable(times) {
  const client = getClient()
  const reach = client.fetchFn
  client.fetchFn = Object.assign(
    async (url, init) => {
      if (times-- > 0) throw new TypeError('fetch failed')
      return reach(url, init)
    },
    { calls: reach.calls },
  )
}

/** What `sending` comes to, the pauses before each call made again run at once. */
async function pausing(sending) {
  let settled = false
  sending.then(
    () => (settled = true),
    () => (settled = true),
  )
  for (let i = 0; !settled && i < 100; i += 1) await vi.advanceTimersByTimeAsync(500)
  return sending
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('useAgent', () => {
  it('reads the agent, then sends the member’s words and shows the conversation', async () => {
    site('the door, to a member the owner admitted', 'a message, streamed')
    const { result } = renderHook(() => useAgent({ name: 'fish' }))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.agent.tools).toEqual(['lookup_word'])
    expect(result.current.credits).toMatchObject({ used: expect.any(Number), allowance: expect.any(Number) })
    await act(() => result.current.send(FISH))
    expect(result.current.turns.map((turn) => turn.kind)).toEqual(['member', 'agent'])
    expect(result.current.working).toBe(false)
    expect(result.current.credits).toMatchObject({ charged: expect.any(Number) })
  })

  it('is absent on a site with no engine, asking nothing, and refuses to send', async () => {
    globalThis.uniweb = undefined
    createUniweb(WITHOUT_ENGINE)
    const fetchFn = (getClient().fetchFn = answering(all))
    const { result } = renderHook(() => useAgent())
    expect(result.current.status).toBe('absent')
    await expect(result.current.send(FISH)).rejects.toMatchObject({ kind: 'disabled' })
    expect(fetchFn.calls).toHaveLength(0)
  })

  it('shows the refusal of a message as actionError, the agent still ready', async () => {
    site('the door, to a member the owner admitted', "a message past the member's month")
    const { result } = renderHook(() => useAgent())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => result.current.send('Hello.').catch(() => {}))
    expect(result.current.actionError).toMatchObject({ kind: 'spent', extensions: { limit: 'member' } })
    expect(result.current.status).toBe('ready')
    expect(result.current.canRetry).toBe(false)
  })

  it('says when asking again may bring the answer, and asks again', async () => {
    site('the door, to a member the owner admitted', 'a message, streamed')
    const { result } = renderHook(() => useAgent({ name: 'again' }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    unreachable(3)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await act(() => pausing(result.current.send(FISH).catch(() => {})))
    } finally {
      vi.useRealTimers()
    }
    expect(result.current).toMatchObject({ actionError: { kind: 'unavailable' }, canRetry: true })
    await act(() => result.current.retry())
    expect(result.current).toMatchObject({ actionError: null, canRetry: false })
    expect(result.current.turns.map((turn) => turn.kind)).toEqual(['member', 'agent'])
  })

  it('keeps the conversation for the visit: a page that comes back finds it', async () => {
    site('the door, to a member the owner admitted', 'a message, streamed')
    const first = renderHook(() => useAgent({ name: 'kept' }))
    await waitFor(() => expect(first.result.current.status).toBe('ready'))
    await act(() => first.result.current.send(FISH))
    first.unmount()
    const again = renderHook(() => useAgent({ name: 'kept' }))
    await waitFor(() => expect(again.result.current.turns).toHaveLength(2))
  })

  it("runs the latest render's tool", async () => {
    site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, streamed")
    const before = vi.fn(async () => 'old')
    const after = vi.fn(async () => 'reef: a ridge.')
    const tool = (run) => ({ lookup_word: { description: LOOKUP.description, input_schema: LOOKUP.input_schema, run } })
    const { result, rerender } = renderHook(({ run }) => useAgent({ name: 'tools', tools: tool(run) }), { initialProps: { run: before } })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    rerender({ run: after })
    await act(() => result.current.send(QUESTION))
    expect(before).not.toHaveBeenCalled()
    expect(after).toHaveBeenCalledWith({ word: 'reef' }, expect.anything())
  })

  it('stops a reply still coming when the page goes away', async () => {
    slowly(site('the door, to a member the owner admitted', 'a message, streamed'))
    const { result, unmount } = renderHook(() => useAgent({ name: 'leaving' }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    let sent
    act(() => {
      sent = result.current.send(FISH)
    })
    await waitFor(() => expect(result.current.working).toBe(true))
    unmount()
    await sent
    expect(openConversation('leaving').state.turns.at(-1)).toEqual({ kind: 'note', note: 'stopped' })
  })

  it('starts over on reset', async () => {
    site('the door, to a member the owner admitted', 'a message, streamed')
    const { result } = renderHook(() => useAgent({ name: 'over' }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => result.current.send(FISH))
    act(() => result.current.reset())
    await waitFor(() => expect(result.current.turns).toHaveLength(0))
  })
})
