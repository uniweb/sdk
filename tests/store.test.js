// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import {
  cancelSubscription,
  checkout,
  readEntity,
  couponReason,
  listEntitlements,
  listHolders,
  offeringState,
  previewCoupon,
  readStore,
  resumeSubscription,
  useCoupon,
  useEntitlements,
  useStore,
} from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const store = tape('store')
const account = tape('account')
const stepOf = (recording, label) => recording.steps.find((s) => s.label === label)
const STORE = stepOf(store, 'the store').response.body
const [PRICED, FREE, THEIRS] = STORE.offerings
const RETURNS = { successUrl: 'https://site.test/thanks', cancelUrl: 'https://site.test/store' }

function site(recording, ...labels) {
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

describe("the site's store", () => {
  it('lists its offerings, each saying what its button shows', async () => {
    site(store, 'the store')
    const { status, store: read } = await readStore()
    expect(status).toBe('ready')
    expect(read.offerings.map((o) => offeringState(o, read))).toEqual(['buy', 'take', 'not-eligible', 'take'])
    expect(read.offerings[2]).toMatchObject({ can_buy_reason: 'not_eligible', who_may_buy: 'Editors only' })
    expect(offeringState({ ...PRICED, can_buy: false }, read)).toBe('not-eligible')
    expect(offeringState(PRICED, { ...read, payments_ready: false })).toBe('not-ready')
  })

  it('narrows to the offerings that sell one entry', async () => {
    const fetchFn = site(store, 'the store for the priced entry')
    expect((await readStore({ entity: PRICED.entry.uuid })).store.offerings).toHaveLength(1)
    expect(fetchFn.calls[0].query).toEqual({ entity: PRICED.entry.uuid })
  })

  it('is none on a site that sells nothing', async () => {
    site(account, 'the store, on a backend with none')
    expect(await readStore()).toEqual({ status: 'none', store: null })
  })
})

describe('a coupon code', () => {
  it('previews what a valid code takes off, and why another cannot apply', async () => {
    const fetchFn = site(
      store,
      'a code previewed',
      'a code previewed that no coupon has',
      'a code previewed before it may be used',
      'a code previewed that only those on its list may use',
      'a code previewed that its owner withdrew',
    )
    expect(await previewCoupon({ code: ' sdk-ten ' })).toEqual({ code: 'sdk-ten', valid: true, discount: { type: 'percent', value: 10, duration: 'once' }, reason: null })
    expect(fetchFn.calls[0].body).toEqual({ code: 'sdk-ten', for: 'store' })
    const reasons = []
    for (const code of ['NO-SUCH-CODE', 'SDK-LATER', 'SDK-PRIVATE', 'SDK-WITHDRAWN']) reasons.push((await previewCoupon({ code })).reason)
    expect(reasons).toEqual(['not_found', 'not_yet_valid', 'not_allowlisted', 'inactive'])
    await expect(previewCoupon({ code: '  ' })).rejects.toMatchObject({ kind: 'invalid', title: 'No Code' })
  })

  it('says an amount off in another currency will not apply, which the checkout refuses too', async () => {
    site(store, 'a code previewed for an amount in another currency', 'a checkout with a code for an amount in another currency')
    const coupon = await previewCoupon({ code: 'SDK-FIVE-USD' })
    expect(coupon.valid).toBe(true)
    expect(couponReason(coupon, PRICED)).toBe('wrong_currency')
    expect(couponReason(coupon, FREE)).toBeNull()
    const refused = await checkout({ catalog: STORE.catalog_uuid, offering: PRICED, coupon: 'SDK-FIVE-USD', ...RETURNS }).catch((e) => e)
    expect(refused).toMatchObject({ kind: 'invalid', reason: 'coupon_not_applicable', extensions: { cause: 'wrong_currency' } })
  })

  it('is used up for an account that used it, where each account may use it once', async () => {
    site(store, 'a code previewed that each account may use once, used')
    expect(await previewCoupon({ code: 'SDK-ONCE-EACH' })).toMatchObject({ valid: false, reason: 'per_user_limit' })
  })
})

describe('buying', () => {
  it('takes a free offering at once, whatever code it is sent, and the buyer holds it', async () => {
    const fetchFn = site(store, 'the free offering taken, with a code no coupon has', 'what the buyer holds after taking it')
    expect(await checkout({ catalog: STORE.catalog_uuid, offering: FREE, coupon: 'NO-SUCH-CODE', ...RETURNS })).toEqual({ url: null, held: true, payment: null })
    expect(fetchFn.calls[0].body).toEqual({
      catalog_uuid: STORE.catalog_uuid,
      offering_id: FREE.id,
      success_url: RETURNS.successUrl,
      cancel_url: RETURNS.cancelUrl,
      coupon: 'NO-SUCH-CODE',
    })
    const { entitlements } = await listEntitlements()
    expect(entitlements.map((e) => [e.entity.brief.title, e.sources])).toEqual([['Free intro', ['purchase']]])
  })

  it('sends the buyer to pay for a priced one, after which they hold it and read it', async () => {
    site(store, 'a checkout of the priced offering, with a code', 'what the buyer holds after paying', 'the store after paying')
    const { url, held } = await checkout({ catalog: STORE.catalog_uuid, offering: PRICED.id, coupon: 'SDK-ONCE-EACH', ...RETURNS })
    expect(held).toBe(false)
    expect(typeof url).toBe('string')
    expect((await listEntitlements()).entitlements).toHaveLength(2)
    const after = (await readStore()).store
    expect(after.offerings.map((o) => offeringState(o, after))).toEqual(['owned', 'owned', 'not-eligible', 'take'])
  })

  it('comes back to this page by default, and to an address relative to it', async () => {
    const fetchFn = site(store, 'a checkout of the priced offering, with a code')
    await checkout({ catalog: STORE.catalog_uuid, offering: PRICED.id, successUrl: '/thanks' })
    expect(fetchFn.calls[0].body.success_url).toBe(new URL('/thanks', location.href).href)
    expect(fetchFn.calls[0].body.cancel_url).toBe(location.href)
  })

  it('refuses a code no coupon has, an offering the store does not sell, and a visitor not signed in', async () => {
    site(store, 'a checkout with a code no coupon has', 'a checkout of an offering the store does not sell', 'a checkout signed out')
    const code = await checkout({ catalog: STORE.catalog_uuid, offering: PRICED, coupon: 'NO-SUCH-CODE', ...RETURNS }).catch((e) => e)
    expect(code).toMatchObject({ kind: 'invalid', reason: 'coupon_not_applicable', extensions: { cause: 'not_found' } })
    const unsold = stepOf(store, 'a checkout of an offering the store does not sell').request.body.offering_id
    await expect(checkout({ catalog: STORE.catalog_uuid, offering: unsold, ...RETURNS })).rejects.toMatchObject({ kind: 'invalid', status: 400 })
    await expect(checkout({ catalog: STORE.catalog_uuid, offering: PRICED.id, ...RETURNS })).rejects.toMatchObject({ kind: 'auth' })
  })

  it('refuses an offering the buyer holds', async () => {
    site(store, 'a checkout of an offering the buyer holds')
    const refused = await checkout({ catalog: STORE.catalog_uuid, offering: PRICED, ...RETURNS }).catch((e) => e)
    expect(refused).toMatchObject({ kind: 'rule', status: 409, reason: 'already_owned' })
  })

  it('refuses an offering sold only to a team the buyer is not in', async () => {
    site(store, 'a checkout of an offering sold only to a team the buyer is not in')
    const refused = await checkout({ catalog: STORE.catalog_uuid, offering: THEIRS, ...RETURNS }).catch((e) => e)
    expect(refused).toMatchObject({ kind: 'forbidden', reason: 'not_eligible' })
  })

  it('tells a buyer who holds an entry is not theirs to see', async () => {
    site(store, 'who holds the entry, asked by the buyer')
    expect(await listHolders({ schema: NOTE, uuid: PRICED.entry.uuid })).toEqual({ status: 'forbidden', holders: [], counts: null, next: null })
  })

  it('finds no subscription the viewer does not hold, to cancel or to resume', async () => {
    const cancelled = stepOf(store, 'a subscription cancelled that is not the buyer’s')
    const missing = cancelled.request.path.split('/')[3]
    site(store, cancelled.label, 'a subscription resumed that is not the buyer’s')
    await expect(cancelSubscription(missing)).rejects.toMatchObject({ kind: 'absent', extensions: { kind: 'subscription' } })
    await expect(resumeSubscription(missing)).rejects.toMatchObject({ kind: 'absent' })
    await expect(cancelSubscription()).rejects.toMatchObject({ kind: 'invalid', title: 'No Subscription' })
  })
})

describe('an entry read through one the buyer holds', () => {
  const PACK = STORE.offerings[3]
  const lessonOf = () => stepOf(store, 'the pack read').response.body.hydrated.items[0].data.notes[0].entity

  it('is absent without naming it, read through it, and absent through one it is not in', async () => {
    const fetchFn = site(store, 'a note in the pack, read without naming the pack', "the note's definition, in English", 'a note in the pack, read through it', 'a note read through a pack it is not in')
    const lesson = lessonOf()
    expect((await readEntity({ schema: NOTE, uuid: lesson })).status).toBe('absent')
    const through = await readEntity({ schema: NOTE, uuid: lesson, via: PACK.entry.uuid })
    expect(through.status).toBe('ready')
    expect(through.entity.hydrated.items[0].data.title).toBe('Lesson one')
    expect(fetchFn.calls[2].query).toMatchObject({ via: PACK.entry.uuid })
    expect((await readEntity({ schema: NOTE, uuid: THEIRS.entry.uuid, via: PACK.entry.uuid })).status).toBe('absent')
  })
})

describe('the hooks', () => {
  it('useStore takes a free offering, and what the viewer holds reads again', async () => {
    const fetchFn = site(
      store,
      'who the buyer is',
      'the store',
      'what the buyer holds',
      'the free offering taken, with a code no coupon has',
      'the store after paying',
      'what the buyer holds after taking it',
    )
    const { result } = renderHook(() => ({ store: useStore(), held: useEntitlements() }))
    await waitFor(() => expect(result.current.store.status).toBe('ready'))
    await waitFor(() => expect(result.current.held.status).toBe('ready'))
    expect(result.current.store.offerings.map(result.current.store.stateOf)).toEqual(['buy', 'take', 'not-eligible', 'take'])
    expect(result.current.held.entitlements).toEqual([])
    await act(() => result.current.store.buy(FREE, { coupon: 'NO-SUCH-CODE', ...RETURNS }))
    await waitFor(() => expect(result.current.held.entitlements).toHaveLength(1))
    expect(result.current.store.working).toBe(false)
    expect(fetchFn.left()).toBe(0)
  })

  it('useCoupon previews, keeps the last valid code to apply, and forgets it when cleared', async () => {
    site(store, 'a code previewed', 'a code previewed that no coupon has')
    const { result } = renderHook(() => useCoupon())
    await act(() => result.current.check('sdk-ten'))
    expect(result.current).toMatchObject({ status: 'done', applied: 'sdk-ten', coupon: { valid: true } })
    await act(() => result.current.check('NO-SUCH-CODE'))
    expect(result.current).toMatchObject({ status: 'done', applied: undefined, coupon: { valid: false, reason: 'not_found' } })
    act(() => result.current.clear())
    expect(result.current).toMatchObject({ status: 'idle', coupon: null })
  })
})
