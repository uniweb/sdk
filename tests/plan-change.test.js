// @vitest-environment jsdom
// A change of plan: a member who holds one of a set (a blueprint's `store.one_of`) switches to
// another of it at the end of their subscription's period, and takes the switch back. The answers
// are the engine's, as the `plan-change` tape recorded them.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { offeringState, scheduleChange, STORE_REASON, undoChange, useEntitlements, useStore } from '../src/index.js'
import { tape, WITH_ENGINE } from './replay.js'

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': status < 300 ? 'application/json' : 'application/problem+json' } })

const recorded = tape('plan-change')
const step = (label) => recorded.steps.find((s) => s.label === label).response
const STORE_HELD = step('the store, for a member holding one of a set').body
const STORE_GIFT = step('the store, for a member holding one of the set as a gift').body
const SWITCH = STORE_HELD.offerings.find((o) => o.change)
const HELD_ANOTHER = STORE_GIFT.offerings.find((o) => o.can_buy_reason === 'holds_another')
const CHANGED = step('the switch scheduled').body
const UNDONE = step('the switch taken back').body
const REFUSED = step('a checkout of another of the set, refused')

function site(answer) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const client = getClient()
  client.session = { status: 'authenticated', viewer: { account: { uuid: 'member' } }, error: null }
  const asked = []
  client.fetchFn = async (url, init) => {
    const path = new URL(url, 'http://site.test').pathname
    asked.push({ method: init?.method ?? 'GET', path, body: init?.body ? JSON.parse(init.body) : null })
    return answer({ method: init?.method ?? 'GET', path })
  }
  return { client, asked }
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('what an offering of a set shows', () => {
  const store = { payments_ready: true }

  it('⭐ `change` for one the viewer can switch to, `holds-another` for one they cannot', () => {
    expect(offeringState(SWITCH, store)).toBe('change')
    expect(offeringState(HELD_ANOTHER, store)).toBe('holds-another')
  })

  it('keeps `not-eligible` for one sold only to other teams, which wins over a set', () => {
    expect(offeringState({ id: 1, can_buy: false, can_buy_reason: 'not_eligible' }, store)).toBe('not-eligible')
    expect(offeringState({ id: 1, can_buy: false }, store)).toBe('not-eligible')
  })

  it('says `owned` for the one held, change or not', () => {
    expect(offeringState({ ...SWITCH, owned: true }, store)).toBe('owned')
  })
})

describe('scheduling a change, and taking it back', () => {
  it('⭐ posts the offering to the subscription, and answers it with its change', async () => {
    const { asked } = site(() => json(CHANGED))
    await expect(scheduleChange(SWITCH.change.from_subscription, SWITCH)).resolves.toEqual(CHANGED)
    expect(asked).toEqual([
      { method: 'POST', path: expect.stringMatching(new RegExp(`/store/subscriptions/${SWITCH.change.from_subscription}/change$`)), body: { offering: SWITCH.id } },
    ])
  })

  it('takes it back with a DELETE, answered with no change', async () => {
    const { asked } = site(() => json(UNDONE))
    await expect(undoChange(152)).resolves.toEqual(UNDONE)
    expect(asked[0]).toMatchObject({ method: 'DELETE', path: expect.stringMatching(/\/store\/subscriptions\/152\/change$/), body: null })
  })

  it('refuses one the subscription cannot switch to as a rule, naming `holds_another`', async () => {
    site(() => json(REFUSED.body, REFUSED.status))
    await expect(scheduleChange(152, HELD_ANOTHER)).rejects.toMatchObject({ kind: 'rule', reason: STORE_REASON.holdsAnother })
  })

  it('asks for a subscription and an offering before sending anything', () => {
    expect(() => scheduleChange(152, null)).toThrow(/offering to switch to/)
    return expect(undoChange()).rejects.toThrow(/subscription's id/)
  })
})

describe('the hooks', () => {
  it('⭐ useStore switches an offering from the subscription it names, then reads the store again', async () => {
    let stores = 0
    const { asked } = site(({ method, path }) => {
      if (method === 'GET' && path.endsWith('/store')) {
        stores += 1
        return json({ ...STORE_HELD, payments_ready: true, offerings: [SWITCH, HELD_ANOTHER] })
      }
      return json(CHANGED)
    })
    const { result } = renderHook(() => useStore())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.offerings.map((o) => result.current.stateOf(o))).toEqual(['change', 'holds-another'])
    await act(() => result.current.change(SWITCH))
    expect(asked.find((a) => a.method === 'POST')).toMatchObject({
      path: expect.stringMatching(new RegExp(`subscriptions/${SWITCH.change.from_subscription}/change$`)),
      body: { offering: SWITCH.id },
    })
    await waitFor(() => expect(stores).toBe(2))
  })

  it('useEntitlements takes back a change it waits on', async () => {
    const { asked } = site(({ method }) =>
      method === 'GET' ? json(step('what the member holds, the switch waiting').body) : json(UNDONE),
    )
    const { result } = renderHook(() => useEntitlements())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => result.current.undoChange(152))
    expect(asked.find((a) => a.method === 'DELETE').path).toMatch(/subscriptions\/152\/change$/)
  })
})
