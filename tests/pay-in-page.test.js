// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { checkout, useStore } from '../src/index.js'
import { untilOwned } from '../src/store.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const pay = tape('pay-in-page')
const store = tape('store')
const stepIn = (recording, label) => recording.steps.find((s) => s.label === label)
const STORE = stepIn(pay, 'the store, ready to take payments').response.body
const PRICED = STORE.offerings.find((o) => o.price > 0)
const RETURNS = { successUrl: 'https://site.test/thanks', cancelUrl: 'https://site.test/store' }
const SCRIPT = 'https://js.stripe.com/endive/stripe.js'

function site(recording, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

/** A stand-in for the provider's script: what the page's form is asked, and the form it mounts. */
function provider() {
  const seen = { keys: [], options: [], forms: [] }
  globalThis.Stripe = vi.fn((key) => {
    seen.keys.push(key)
    return {
      createEmbeddedCheckoutPage: vi.fn(async (options) => {
        seen.options.push(options)
        const form = { mount: vi.fn(), destroy: vi.fn() }
        seen.forms.push(form)
        return form
      }),
    }
  })
  return seen
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete globalThis.Stripe
  for (const s of document.querySelectorAll('script[src]')) s.remove()
})

describe('paying in the page', () => {
  it("answers the provider's form, and what it will charge", async () => {
    const fetchFn = site(pay, 'a checkout of the priced offering, paid in the page')
    const { url, held, payment } = await checkout({ catalog: STORE.catalog_uuid, offering: PRICED, inPage: true, locale: 'en', ...RETURNS })
    expect({ url, held }).toEqual({ url: null, held: false })
    expect(payment).toMatchObject({ provider: 'stripe', quote: { amount_due_cents: 4900, discount_cents: 0, currency: 'cad' } })
    expect(fetchFn.calls[0].body).toMatchObject({ collection: 'in_page', locale: 'en' })
  })

  it('takes a code, the charge discounted', async () => {
    site(pay, 'a checkout paid in the page, with a code')
    const { payment } = await checkout({ catalog: STORE.catalog_uuid, offering: PRICED.id, coupon: 'SDK-QUARTER', inPage: true, locale: 'en', ...RETURNS })
    expect(payment.quote).toEqual({ amount_due_cents: 3675, discount_cents: 1225, currency: 'cad' })
  })

  it('answers a page to pay on, where the engine simulates payments', async () => {
    const offering = stepIn(store, 'the store').response.body.offerings[0]
    site(store, 'a checkout paid in the page, on an engine that simulates payments')
    const answer = await checkout({ catalog: stepIn(store, 'the store').response.body.catalog_uuid, offering, inPage: true, locale: 'en', ...RETURNS })
    expect(answer).toEqual({ url: expect.stringContaining('/local/checkout/store/'), held: false, payment: null })
  })

  it("asks for the provider's own page when it doesn't mount the form the engine answers", async () => {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    const bodies = []
    getClient().fetchFn = async (url, init) => {
      const body = JSON.parse(init.body)
      bodies.push(body)
      const answer = body.collection ? { collection: { mode: 'another_form', provider: 'stripe', client_secret: 'x' } } : { checkout_url: 'https://pay.test/a' }
      return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    expect(await checkout({ catalog: 'c', offering: 1, inPage: true, locale: 'en', ...RETURNS })).toEqual({ url: 'https://pay.test/a', held: false, payment: null })
    expect(bodies.map((b) => b.collection)).toEqual(['in_page', undefined])
  })
})

describe("the provider's form", () => {
  async function opened() {
    site(pay, 'a checkout of the priced offering, paid in the page')
    return (await checkout({ catalog: STORE.catalog_uuid, offering: PRICED, inPage: true, locale: 'en', ...RETURNS })).payment
  }

  it("mounts with the owner's key and the session's secret, and says paid once the provider does", async () => {
    const seen = provider()
    const payment = await opened()
    const here = document.createElement('div')
    payment.mount(here)
    await settle()
    expect(seen.keys).toEqual(['<redacted>'])
    expect(await seen.options[0].fetchClientSecret()).toBe('<redacted>')
    expect(seen.forms[0].mount).toHaveBeenCalledWith(here)
    seen.options[0].onComplete()
    await expect(payment.done).resolves.toBe('paid')
    expect(seen.forms[0].destroy).toHaveBeenCalled()
  })

  it('comes down when its element leaves, the payment kept open, and is cancelled by a close', async () => {
    const seen = provider()
    const payment = await opened()
    payment.mount(document.createElement('div'))
    await settle()
    payment.mount(null)
    expect(seen.forms[0].destroy).toHaveBeenCalled()
    payment.mount(document.createElement('div'))
    await settle()
    expect(seen.forms).toHaveLength(2)
    payment.cancel()
    await expect(payment.done).resolves.toBe('cancelled')
    expect(seen.forms[1].destroy).toHaveBeenCalled()
  })

  it("loads the provider's script from the provider once, and is unavailable when it can't load", async () => {
    const payment = await opened()
    payment.mount(document.createElement('div'))
    await settle()
    const scripts = [...document.querySelectorAll('script[src]')].filter((s) => s.src === SCRIPT)
    expect(scripts).toHaveLength(1)
    scripts[0].dispatchEvent(new Event('error'))
    await expect(payment.done).rejects.toMatchObject({ kind: 'unavailable', title: 'Payment Form' })
  })
})

describe("the provider's script, after a load that failed", () => {
  it('is loaded again, not waited on, and the next form mounts', async () => {
    site(pay, 'a checkout of the priced offering, paid in the page', 'a checkout of the priced offering, paid in the page')
    const open = async () => (await checkout({ catalog: STORE.catalog_uuid, offering: PRICED, inPage: true, locale: 'en', ...RETURNS })).payment
    const first = await open()
    first.mount(document.createElement('div'))
    await settle()
    const failed = document.querySelector(`script[src="${SCRIPT}"]`)
    failed.dispatchEvent(new Event('error'))
    await expect(first.done).rejects.toMatchObject({ kind: 'unavailable' })
    expect(failed.dataset.uwLoad).toBe('failed')

    const second = await open()
    second.mount(document.createElement('div'))
    await settle()
    const again = [...document.querySelectorAll('script[src]')].filter((s) => s.src === SCRIPT)
    expect(again).toHaveLength(1)
    expect(again[0]).not.toBe(failed)
    const seen = provider()
    again[0].dispatchEvent(new Event('load'))
    await settle()
    await settle()
    expect(seen.forms[0].mount).toHaveBeenCalled()
  })
})

describe('after a payment in the page', () => {
  function storeAnswering(...owned) {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    let n = 0
    getClient().fetchFn = async () => {
      const held = owned[Math.min(n++, owned.length - 1)]
      const body = { ...STORE, offerings: STORE.offerings.map((o) => (o.id === PRICED.id ? { ...o, owned: held } : o)) }
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return () => n
  }

  it('reads the store until the offering says owned', async () => {
    const reads = storeAnswering(false, false, true)
    expect(await untilOwned(PRICED.id, { waits: [0, 0, 0, 0] })).toBe(true)
    expect(reads()).toBe(3)
  })

  it('gives up when the wait ends without it', async () => {
    storeAnswering(false)
    expect(await untilOwned(PRICED.id, { waits: [0, 0] })).toBe(false)
  })

  it('useStore keeps the form open until it is paid, then settles', async () => {
    const seen = provider()
    site(pay, 'who the buyer is', 'the store, ready to take payments', 'a checkout of the priced offering, paid in the page')
    const { result } = renderHook(() => useStore())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => result.current.buy(PRICED, { inPage: true, locale: 'en', ...RETURNS }))
    expect(result.current.payment).toMatchObject({ provider: 'stripe' })
    act(() => result.current.payment.mount(document.createElement('div')))
    await act(settle)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      getClient().fetchFn = async () => new Response(JSON.stringify({ ...STORE, offerings: STORE.offerings.map((o) => ({ ...o, owned: o.id === PRICED.id })) }), { status: 200, headers: { 'content-type': 'application/json' } })
      await act(async () => seen.options[0].onComplete())
      expect(result.current.payment).toBeNull()
      expect(result.current.settling).toBe(PRICED.id)
      await act(() => vi.advanceTimersByTimeAsync(1500))
      await waitFor(() => expect(result.current.settling).toBeNull())
    } finally {
      vi.useRealTimers()
    }
  })
})
