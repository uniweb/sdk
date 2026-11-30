/**
 * Paying in the page: the provider's checkout form, mounted in an element the page gives it, in
 * place of sending the buyer to the provider's page. No React, and no words: the frame around the
 * form, an overlay with a title and a close, is the foundation's, and the form speaks the language
 * the checkout asked for.
 *
 * A payment comes from a checkout asked to collect in the page (`checkout`, `inPage: true`):
 *
 * - `payment.mount(element)` mounts the form, and is a React ref: `<div ref={payment.mount} />`.
 *   Given `null`, as when the element leaves the page, it takes the form down and leaves the
 *   payment open, so mounting it again shows the same checkout.
 * - `payment.cancel()` takes the form down and settles `done` as `'cancelled'`: a modal's close.
 * - `payment.done` settles `'paid'` once the provider says the checkout completed, or
 *   `'cancelled'`; it rejects, `kind: 'unavailable'`, when the provider's form can't load. Paid is
 *   not held yet: what was bought is the buyer's once the payment's notice reaches the engine, a
 *   moment later, and the store says so then.
 * - `payment.quote` is what the provider will charge, as the engine answers it, `{
 *   amount_due_cents, discount_cents, currency }`, for a summary beside the form, which shows its
 *   own total.
 *
 * The provider's script is loaded from the provider at first use, never bundled, as its terms
 * require, and once a page: found again by its address, so every copy of this package on a page
 * uses the one script, and no state lives in this module.
 */
import { STORE } from './engine.js'
import { UniwebError } from './errors.js'

/** The forms this package mounts, by the answer's `provider` and `mode`. */
const MOUNTERS = {
  [STORE.stripe]: { [STORE.embeddedCheckout]: mountStripeCheckout },
}

const mounterOf = (collection) => MOUNTERS[collection?.[STORE.provider]]?.[collection?.[STORE.mode]]

/** Whether this package mounts a checkout's in-page answer, its `collection`. */
export function canMount(collection) {
  return typeof mounterOf(collection) === 'function' && typeof collection?.[STORE.clientSecret] === 'string'
}

const unavailable = (cause) =>
  new UniwebError({ title: 'Payment Form', detail: `the payment form could not load: ${String(cause?.message ?? cause)}`, kind: 'unavailable', cause })

/**
 * A payment, from a checkout's in-page answer, whose `collection` `canMount` accepts.
 *
 * @param {object} collection - the answer's `collection`
 * @param {object|null} [quote] - the answer's `quote`
 * @returns {{ provider: string, quote: object|null, mount: (element: Element|null) => void, cancel: () => void, done: Promise<'paid'|'cancelled'> }}
 */
export function paymentFrom(collection, quote = null) {
  const mounter = mounterOf(collection)
  let settle
  let fail
  let settled = false
  const done = new Promise((resolve, reject) => {
    settle = (outcome) => {
      if (settled) return
      settled = true
      resolve(outcome)
    }
    fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
  })
  // No one may be waiting on `done` when the form fails to load; the failure is still its answer.
  done.catch(() => {})

  let current = null // the form on the page now: { element, teardown }
  let pending = null // the element a mount is under way for
  let chain = Promise.resolve() // one mount after another

  const takeDown = () => {
    pending = null
    const was = current
    current = null
    was?.teardown?.()
  }

  const mount = (element) => {
    if (element && (element === current?.element || element === pending)) return
    takeDown()
    if (!element || settled) return
    pending = element
    // The provider keeps one form on a page at a time, so a mount waits for the last one to be up or
    // given up, and goes ahead only if its element is still the one wanted: a ref attached, detached
    // and attached again at once mounts once.
    chain = chain.then(() => {
      if (pending !== element || settled) return undefined
      return mounter(collection, element, () => {
        takeDown()
        settle('paid')
      }).then(
        (teardown) => {
          if (pending !== element || settled) {
            teardown()
            return
          }
          pending = null
          current = { element, teardown }
        },
        (error) => {
          if (pending === element) pending = null
          fail(error instanceof UniwebError ? error : unavailable(error))
        },
      )
    })
  }

  const cancel = () => {
    takeDown()
    settle('cancelled')
  }

  return { provider: collection[STORE.provider], quote: quote && typeof quote === 'object' ? quote : null, mount, cancel, done }
}

/**
 * Stripe's embedded checkout page, from the session's client secret and the owner's publishable
 * key. The session never redirects, so its completion is told here (`onComplete`).
 */
async function mountStripeCheckout(collection, element, onComplete) {
  const Stripe = await loadScript(STORE.stripeScript, 'Stripe')
  const stripe = Stripe(collection[STORE.publishableKey])
  const secret = collection[STORE.clientSecret]
  const form = await stripe.createEmbeddedCheckoutPage({ fetchClientSecret: async () => secret, onComplete })
  form.mount(element)
  return () => form.destroy()
}

/**
 * A provider's script, loaded once a page: the global it defines. Found again by its address, and
 * marked on the element when it loads or fails (`data-uw-load`), so a load that failed is tried
 * again, and one that finished isn't waited on.
 */
function loadScript(src, global) {
  const ready = () => globalThis[global]
  if (ready()) return Promise.resolve(ready())
  const doc = globalThis.document
  if (!doc) return Promise.reject(unavailable(new Error(`${src} needs a page to load in`)))
  const without = () => unavailable(new Error(`${src} loaded without ${global}`))
  let script = [...doc.querySelectorAll('script[src]')].find((s) => s.src === src)
  if (script?.dataset.uwLoad === 'failed') {
    script.remove()
    script = null
  }
  if (!script) {
    script = doc.createElement('script')
    script.src = src
    script.async = true
    const mark = (outcome) => () => {
      script.dataset.uwLoad = outcome
    }
    script.addEventListener('load', mark('ok'), { once: true })
    script.addEventListener('error', mark('failed'), { once: true })
    doc.head.appendChild(script)
  }
  if (script.dataset.uwLoad === 'ok') return Promise.reject(without())
  return new Promise((resolve, reject) => {
    script.addEventListener('load', () => (ready() ? resolve(ready()) : reject(without())), { once: true })
    script.addEventListener('error', () => reject(unavailable(new Error(`${src} could not load`))), { once: true })
  })
}
