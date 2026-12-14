/**
 * What the site sells to its members: its store, a coupon code, a checkout, and what a member
 * holds. No React.
 *
 * A purchase gives the buyer an entitlement: they may read the entry the offering sells. A free
 * offering is held at once; a priced one once its payment goes through, which can be a moment
 * after the buyer comes back from paying.
 */
import { PARAM, REASON, STORE } from './engine.js'
import { readingClient, requireClient, send } from './client.js'
import { invalidate } from './cache.js'
import { withTypeName } from './types.js'
import { UniwebError } from './errors.js'
import { readLanguages } from './languages.js'
import { canMount, paymentFrom } from './payment.js'

/**
 * The site's store: `{ catalog_uuid, info, offerings, payments_ready }`, each offering as the
 * engine lists it, with `owned` and `can_buy` for the viewer. `entity` keeps only the offerings
 * that sell one entry: a record page's "is this for sale, and do I hold it?".
 *
 * @param {{ entity?: string, signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'none'|'absent', store: object|null }>} `none` for a site that
 *   sells nothing, `absent` for no engine or no one signed in
 */
export async function readStore({ entity, signal } = {}) {
  const client = readingClient()
  if (!client) return { status: 'absent', store: null }
  try {
    return { status: 'ready', store: await send(client, 'GET', STORE.route, { query: { [STORE.entity]: entity || undefined }, signal }) }
  } catch (error) {
    if (error.reason === STORE.none) return { status: 'none', store: null }
    if (error.kind === 'auth') return { status: 'absent', store: null }
    throw error
  }
}

const isFree = (offering) => offering?.[STORE.chargeKind] === STORE.oneOff && offering?.[STORE.price] === 0

/**
 * What a Buy button for an offering shows: `owned`, held already, which a checkout refuses
 * (`already_owned`); `change`, another of a set the viewer holds one of, which they switch to at
 * the end of their subscription's period (`changeSubscription`; the date is
 * `offering.change.effective_at`); `holds-another`, one of a set the viewer already holds another
 * of and can't switch to, such as a level held as a gift; `not-eligible`, sold only to teams the
 * viewer isn't in (show its `who_may_buy`); `take`, free, held at once; `not-ready`, the site
 * doesn't take payments yet; or `buy`.
 *
 * @param {object} offering - one of the store's
 * @param {object} store
 * @returns {'owned'|'change'|'holds-another'|'not-eligible'|'take'|'not-ready'|'buy'}
 */
export function offeringState(offering, store) {
  if (offering?.[STORE.owned] === true) return 'owned'
  if (offering?.[STORE.change]?.[STORE.fromSubscription] != null) return 'change'
  if (offering?.[STORE.canBuy] === false) {
    return offering?.[STORE.canBuyReason] === STORE.holdsAnother ? 'holds-another' : 'not-eligible'
  }
  if (isFree(offering)) return 'take'
  if (store?.[STORE.ready] !== true) return 'not-ready'
  return 'buy'
}

/**
 * Preview a coupon code the buyer typed, with the rules a checkout applies: `valid`, and the
 * `discount` a valid code takes off (`{ type: 'percent'|'amount', value, currency?, duration }`, an
 * amount in the currency's smallest unit), or the `reason` one can't apply, such as `not_found`,
 * `inactive`, `not_yet_valid`, `not_allowlisted` or `per_user_limit`. The engine may name others, so
 * word a fallback.
 *
 * @param {{ code: string, signal?: AbortSignal }} options - `code` as typed; case doesn't matter
 * @returns {Promise<{ code: string, valid: boolean, discount: object|null, reason: string|null }>}
 */
export async function previewCoupon({ code, signal } = {}) {
  const typed = code == null ? '' : String(code).trim()
  if (!typed) throw UniwebError.invalid('No Code', 'previewCoupon needs the code the buyer typed')
  const client = requireClient()
  const answer = await send(client, 'POST', STORE.preview, { body: { [STORE.code]: typed, [STORE.couponFor]: STORE.forStore }, signal })
  const valid = answer?.[STORE.valid] === true
  return {
    code: typed,
    valid,
    discount: valid ? (answer?.[STORE.discount] ?? null) : null,
    reason: valid ? null : (answer?.[STORE.reason] ?? null),
  }
}

/**
 * Why a previewed code won't apply to an offering, or `null` when it will: the preview's `reason`,
 * or `wrong_currency` for an amount off in another currency than the offering's, which a checkout
 * would refuse. A free offering takes no code, so nothing is wrong with one there.
 *
 * @param {{ valid: boolean, discount: object|null, reason: string|null } | null} coupon - `previewCoupon`'s answer
 * @param {object} offering - one of the store's
 * @returns {string|null}
 */
export function couponReason(coupon, offering) {
  if (!coupon || isFree(offering)) return null
  if (!coupon.valid) return coupon.reason ?? REASON.coupon.notFound
  const off = coupon.discount
  const theirs = offering?.[STORE.currency]
  if (off?.[STORE.discountType] === STORE.amount && off[STORE.currency] && theirs && String(off[STORE.currency]).toLowerCase() !== String(theirs).toLowerCase()) {
    return STORE.wrongCurrency
  }
  return null
}

/** An address the engine can send a buyer back to: absolute, on this page's origin when relative. */
function absolute(value, name) {
  const here = globalThis.location?.href
  const wanted = value ?? here
  if (!wanted) throw UniwebError.invalid('No Return', `checkout needs ${name}: there is no page to come back to here`)
  try {
    return new URL(String(wanted), here).href
  } catch {
    throw UniwebError.invalid('Bad Return', `checkout's ${name} is not an address: ${wanted}`)
  }
}

/**
 * Buy an offering: where to send the buyer to pay, the provider's form to pay in the page, or
 * `held` for a free one, which they hold at once and which takes no code.
 *
 * - **Sent to pay**, `url`: the buyer comes back to `successUrl`, or to `cancelUrl` if they turn
 *   back, both this page by default. What they paid for may land a moment after, as the payment's
 *   notice reaches the engine, so a page they come back to reads the store until it says `owned`.
 * - **Paid in the page**, with `inPage: true`: `payment`, the provider's form to mount
 *   (`payment.mount`), whose `done` says `'paid'` or `'cancelled'`, and nothing navigates. The form
 *   speaks `locale`, the page's language by default. An engine with no payment account to mount
 *   one, as one that simulates payments, answers a `url` instead, so a Buy button handles both.
 *
 * @param {{ catalog: string, offering: object|number, coupon?: string, successUrl?: string, cancelUrl?: string, inPage?: boolean, locale?: string }} options -
 *   `catalog`: the store's `catalog_uuid`; `offering`: one of its offerings, or its `id`; `coupon`:
 *   a code the buyer typed
 * @returns {Promise<{ url: string|null, held: boolean, payment: object|null }>}
 * @throws {UniwebError} `auth` for a visitor not signed in; `invalid` with `reason:
 *   'coupon_not_applicable'` and `extensions.cause` for a code that can't apply, and for an offering
 *   the store doesn't sell; `forbidden` with `reason: 'not_eligible'` for one sold only to teams the
 *   buyer isn't in; `rule` with `reason: 'already_owned'` for one the buyer holds
 */
export async function checkout({ catalog, offering, coupon, successUrl, cancelUrl, inPage = false, locale } = {}) {
  const id = typeof offering === 'object' ? offering?.id : offering
  if (!catalog) throw UniwebError.invalid('No Catalog', "checkout needs the store's catalog_uuid")
  if (!Number.isInteger(id)) throw UniwebError.invalid('No Offering', 'checkout needs an offering of the store, or its id')
  const body = {
    [STORE.catalog]: catalog,
    [STORE.offering]: id,
    [STORE.successUrl]: absolute(successUrl, 'successUrl'),
    [STORE.cancelUrl]: absolute(cancelUrl, 'cancelUrl'),
  }
  const code = coupon == null ? '' : String(coupon).trim()
  if (code) body[STORE.coupon] = code
  const client = requireClient()
  if (inPage) {
    const language = locale ?? readLanguages(client.website)[0]
    const asked = { ...body, [STORE.collection]: STORE.inPage }
    if (language) asked[STORE.locale] = language
    const answer = await send(client, 'POST', STORE.checkout, { body: asked })
    const collection = answer?.[STORE.collection]
    if (!collection) return settled(client, answer)
    if (canMount(collection)) return { url: null, held: false, payment: paymentFrom(collection, answer?.[STORE.quote] ?? null) }
    // A form this copy doesn't mount: the provider's own page, asked again.
  }
  return settled(client, await send(client, 'POST', STORE.checkout, { body }))
}

/** A checkout's answer that names a page: where the buyer pays, or `null`, held at once. */
function settled(client, answer) {
  const url = answer?.[STORE.checkoutUrl] ?? null
  // Held at once: the store and what the viewer holds read again.
  if (url === null) invalidate(client, (spec) => spec.store === true || spec.entitlements === true)
  return { url, held: url === null, payment: null }
}

/**
 * After a payment in the page: the store read until the offering says `owned`, which it does once
 * the payment's notice reaches the engine, and every read of the store and of what the viewer
 * holds read again then, or once the wait ends without it.
 *
 * @param {number} id - the offering's id
 * @param {{ entity?: string, waits?: number[] }} [options] - `waits`: the pauses before each read, in ms
 * @returns {Promise<boolean>} whether the store came to say `owned`
 */
export async function untilOwned(id, { entity, waits = SETTLE_WAITS } = {}) {
  const client = readingClient()
  if (!client) return false
  let owned = false
  for (const wait of waits) {
    await new Promise((resolve) => setTimeout(resolve, wait))
    const read = await readStore({ entity }).catch(() => null)
    const offering = read?.store?.[STORE.offerings]?.find((o) => o?.id === id)
    if (offering?.[STORE.owned] === true) {
      owned = true
      break
    }
  }
  invalidate(client, (spec) => spec.store === true || spec.entitlements === true)
  return owned
}

/** About half a minute: a payment's notice usually lands within seconds. */
const SETTLE_WAITS = [1000, 1000, 2000, 2000, 3000, 5000, 5000, 10000]

/**
 * What the viewer holds: each `{ entity, sources, since }`, `entity` the entry they may read, and
 * `sources` how they came to hold it, such as `purchase`. An entry held by subscription carries its
 * `subscriptions`, each with the `id` `cancelSubscription` takes.
 *
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'absent', entitlements: object[] }>}
 */
export async function listEntitlements({ signal } = {}) {
  const client = readingClient()
  if (!client) return { status: 'absent', entitlements: [] }
  try {
    const body = await send(client, 'GET', STORE.held, { signal })
    return { status: 'ready', entitlements: Array.isArray(body?.[STORE.entitlements]) ? body[STORE.entitlements] : [] }
  } catch (error) {
    if (error.kind === 'auth') return { status: 'absent', entitlements: [] }
    throw error
  }
}

/**
 * End one of the viewer's subscriptions when the period paid for ends; what it gives stays until
 * then, and what the viewer holds says when, in `ends_at`. Answers the subscription, as what the
 * viewer holds lists it, `cancel_at_period_end: true`, and reads that again. A second cancel
 * changes nothing.
 *
 * @param {number|string} id - a subscription's `id`, from what the viewer holds
 * @returns {Promise<object>}
 * @throws {UniwebError} `absent` for one that isn't the viewer's
 */
export function cancelSubscription(id) {
  return changeSubscription(id, STORE.cancelSubscription, 'cancelSubscription')
}

/**
 * Take a cancel back while the period still runs, so the subscription renews again. Answers the
 * subscription, and reads what the viewer holds again.
 *
 * @param {number|string} id - a subscription's `id`, from what the viewer holds
 * @returns {Promise<object>}
 * @throws {UniwebError} `absent` for one that isn't the viewer's
 */
export function resumeSubscription(id) {
  return changeSubscription(id, STORE.resumeSubscription, 'resumeSubscription')
}

/**
 * Switch one of the viewer's subscriptions to another offering of a set they hold one of, at the
 * end of its period: until then they keep what they hold. Answers the subscription with `change: {
 * offering, effective_at }`, and reads the store and what the viewer holds again. The store says
 * which offerings a subscription can switch to: `change.from_subscription` on each.
 *
 * @param {number|string} id - the subscription's `id`: `offering.change.from_subscription`, or from what the viewer holds
 * @param {object|number} offering - the offering to switch to, or its `id`
 * @returns {Promise<object>}
 * @throws {UniwebError} `rule` with `reason: 'holds_another'` for an offering the subscription
 *   can't switch to; `forbidden` with `reason: 'not_eligible'`; `absent` for one the store doesn't
 *   sell or a subscription that isn't the viewer's; `invalid` for an offering of no set it holds
 */
export function scheduleChange(id, offering) {
  const to = typeof offering === 'object' ? offering?.id : offering
  if (!Number.isInteger(to)) throw UniwebError.invalid('No Offering', 'scheduleChange needs the offering to switch to, or its id')
  return changeSubscription(id, STORE.changeSubscription, 'scheduleChange', { method: 'POST', body: { [STORE.changeOffering]: to } })
}

/**
 * Take back a change the viewer scheduled, so the subscription renews as it is. Answers it with no
 * `change`; taking back one with none changes nothing.
 *
 * @param {number|string} id - the subscription's `id`
 * @returns {Promise<object>}
 * @throws {UniwebError} `absent` for one that isn't the viewer's
 */
export function undoChange(id) {
  return changeSubscription(id, STORE.changeSubscription, 'undoChange', { method: 'DELETE' })
}

async function changeSubscription(id, route, name, { method = 'POST', body } = {}) {
  if (id == null || id === '') throw UniwebError.invalid('No Subscription', `${name} needs a subscription's id, from what the viewer holds`)
  const client = requireClient()
  const answer = await send(client, method, route(id), body ? { body } : undefined)
  invalidate(client, (spec) => spec.entitlements === true || spec.store === true)
  return answer
}

/**
 * Who holds an entry, as an instructor's roster reads it, a page at a time, oldest account first:
 * each `{ account: { account_id, uuid, handle, brief }, sources, since }`, `account` `null` for one
 * that no longer exists. `next` reads the page after, `after: next`, and is `null` on the last.
 * `forbidden` for a viewer who may read the entry and not administer it, a buyer among them.
 *
 * @param {{ schema: string, uuid: string, after?: number|string, limit?: number, signal?: AbortSignal }} options -
 *   `limit`: how many a page holds, 50 by default, at most 200
 * @returns {Promise<{ status: 'ready'|'forbidden'|'absent', holders: object[], next: number|string|null }>}
 */
export async function listHolders(options) {
  const { schema, uuid, after, limit, signal } = withTypeName(options, 'listHolders')
  if (!uuid || !schema) throw UniwebError.invalid('No Entry', 'listHolders needs an entry: its schema and its uuid')
  const client = readingClient()
  if (!client) return { status: 'absent', holders: [], next: null }
  const query = { [PARAM.type]: schema }
  if (limit != null) query[STORE.limit] = limit
  if (after != null) query[STORE.after] = after
  try {
    const page = await send(client, 'GET', STORE.holders(uuid), { query, signal })
    return { status: 'ready', holders: Array.isArray(page?.[STORE.holdersList]) ? page[STORE.holdersList] : [], next: page?.[STORE.next] ?? null }
  } catch (error) {
    if (error.kind === 'forbidden') return { status: 'forbidden', holders: [], next: null }
    if (error.kind === 'absent' || error.kind === 'auth') return { status: 'absent', holders: [], next: null }
    throw error
  }
}
