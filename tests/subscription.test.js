// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { cancelSubscription, listEntitlements, resumeSubscription, useEntitlements } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const recording = tape('subscription')
const stepIn = (label) => recording.steps.find((s) => s.label === label)
const HELD = stepIn('what the subscriber holds, renewing').response.body.entitlements.find((e) => e.subscriptions)
const ID = HELD.subscriptions[0].id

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

describe("a member's own subscription", () => {
  it('is cancelled to end with its period, which what they hold then says, and resumed', async () => {
    site('the subscription cancelled', 'the subscription cancelled again', 'what the subscriber holds, the subscription ending', 'the subscription resumed', 'what the subscriber holds, renewing again')
    expect(await cancelSubscription(ID)).toMatchObject({ id: ID, status: 'active', cancel_at_period_end: true })
    expect(await cancelSubscription(ID)).toMatchObject({ cancel_at_period_end: true })
    const ending = (await listEntitlements()).entitlements.find((e) => e.subscriptions)
    expect(ending.ends_at).toBe(ending.subscriptions[0].current_period_end)
    expect(await resumeSubscription(ID)).toMatchObject({ cancel_at_period_end: false })
    expect((await listEntitlements()).entitlements.find((e) => e.subscriptions).ends_at).toBeUndefined()
  })

  it('useEntitlements cancels, and reads what the viewer holds again', async () => {
    site('who the subscriber is', 'what the subscriber holds, renewing', 'the subscription cancelled', 'what the subscriber holds, the subscription ending')
    const { result } = renderHook(() => useEntitlements())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.entitlements.find((e) => e.subscriptions).ends_at).toBeUndefined()
    await act(() => result.current.cancel(ID))
    await waitFor(() => expect(result.current.entitlements.find((e) => e.subscriptions).ends_at).toBeTruthy())
  })
})
