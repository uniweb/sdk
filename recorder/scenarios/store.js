/**
 * The site's store, as a buyer meets it: the store read, whole and for one entry; the priced entry,
 * unread before it is paid for; a coupon code previewed, and a code for each way one can't apply; a
 * free offering taken at once, whatever code it is sent; a checkout asked to collect in the page,
 * answered with the engine's own payment page; a priced one paid for with a code each account may use once, through
 * the engine's checkout; what the buyer holds after, and the entry they paid for read through it; a
 * checkout refused for a code no coupon has, a code in another currency, an offering the store
 * doesn't sell, one sold only to a team the buyer isn't in, one the buyer holds, and a visitor not
 * signed in; a pack taken, and a note in it read through it, and not without
 * naming it; and a subscription that isn't the buyer's, cancelled and resumed.
 *
 * On a site whose owner keeps a catalog offering three of the fixture's notes, one priced, one free
 * and one sold only to the team `editors`, and a pack pointing at a note of its own, free,
 * and its coupon codes: `SDK-TEN`, 10% off; `SDK-FIVE-USD`, 5 USD off; `SDK-LATER`, usable from 2099;
 * `SDK-PRIVATE`, for those on its list, which is empty; `SDK-WITHDRAWN`, withdrawn; and
 * `SDK-ONCE-EACH`, which each account may use once (`recorder/fixture/`). Each recording signs up a buyer of its own,
 * since what someone bought stays theirs; an account can't be deleted, so each stays on the engine,
 * with what it holds. An engine that simulates payments completes the payment where the buyer would.
 */
import { randomBytes } from 'node:crypto'

const LINK = /(https?:\/\/[^\s]+[?&]verify=[A-Za-z0-9._~-]+)/
const CODE = 'sdk-ten'
const ONCE = 'SDK-ONCE-EACH'

export default {
  name: 'store',
  about: 'A buyer reads the store, previews a code, takes a free offering, pays for a priced one, and reads what they hold',
  needs: ['mailbox', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const PACK = `${t.scope}/pack`
    const email = t.address('buyer')
    const password = randomBytes(12).toString('hex')
    const buyer = { as: 'buyer' }
    const seen = await t.mailbox.seen(email)
    await t.call('a buyer signs up', 'POST', '/auth/register', { ...buyer, body: { email, password } })
    const token = new URL(await t.mailbox.mailed(email, LINK, { seen })).searchParams.get('verify')
    await t.call('the buyer confirms the address', 'GET', '/auth/verify', { ...buyer, query: { token } })
    await t.call('the buyer signs in', 'POST', '/auth/login', { ...buyer, body: { username: email, password } })
    await t.call('who the buyer is', 'GET', '/auth/me', buyer)

    const store = await t.call('the store', 'GET', '/store', buyer)
    const offerings = store.body?.offerings ?? []
    const priced = offerings.find((o) => o.price > 0 && o.can_buy)
    const free = offerings.find((o) => o.price === 0)
    const theirs = offerings.find((o) => o.can_buy === false)
    const pack = offerings.find((o) => o.entry?.model_name === PACK)
    if (!priced || !free || !theirs || !pack) return
    const catalog = store.body.catalog_uuid
    const site = new URL(t.base).origin
    const checkout = (offering, more = {}) => ({ catalog_uuid: catalog, offering_id: offering, success_url: `${site}/thanks`, cancel_url: `${site}/store`, ...more })
    const entry = { ...buyer, query: { model: NOTE, locale: 'en' } }

    await t.call('the store for the priced entry', 'GET', '/store', { ...buyer, query: { entity: priced.entry.uuid } })
    await t.call('the priced entry, read before paying', 'GET', `/entities/${priced.entry.uuid}`, entry)
    await t.call('what the buyer holds', 'GET', '/entitlements/me', buyer)
    const preview = (label, code) => t.call(label, 'POST', '/billing/coupon/validate', { ...buyer, body: { code, for: 'store' } })
    await preview('a code previewed', CODE)
    await preview('a code previewed that no coupon has', 'NO-SUCH-CODE')
    await preview('a code previewed for an amount in another currency', 'SDK-FIVE-USD')
    await preview('a code previewed before it may be used', 'SDK-LATER')
    await preview('a code previewed that only those on its list may use', 'SDK-PRIVATE')
    await preview('a code previewed that its owner withdrew', 'SDK-WITHDRAWN')
    await t.call('a checkout with a code no coupon has', 'POST', '/checkout', { ...buyer, body: checkout(priced.id, { coupon: 'NO-SUCH-CODE' }) })
    await t.call('a checkout with a code for an amount in another currency', 'POST', '/checkout', { ...buyer, body: checkout(priced.id, { coupon: 'SDK-FIVE-USD' }) })
    await t.call('the free offering taken, with a code no coupon has', 'POST', '/checkout', { ...buyer, body: checkout(free.id, { coupon: 'NO-SUCH-CODE' }) })
    await t.call('what the buyer holds after taking it', 'GET', '/entitlements/me', buyer)
    // An engine that simulates payments has no provider's form to mount, so it answers its own page.
    await t.call('a checkout paid in the page, on an engine that simulates payments', 'POST', '/checkout', { ...buyer, body: checkout(priced.id, { collection: 'in_page', locale: 'en' }) })
    const opened = await t.call('a checkout of the priced offering, with a code', 'POST', '/checkout', { ...buyer, body: checkout(priced.id, { coupon: ONCE }) })
    const pay = opened.body?.checkout_url
    if (pay) {
      // Where the buyer pays; an engine that simulates payments completes it here, as a payment's notice would.
      await fetch(new URL(`${new URL(pay).pathname}/complete`, pay), { method: 'POST', redirect: 'manual' })
    }
    await t.call('what the buyer holds after paying', 'GET', '/entitlements/me', buyer)
    await t.call('the store after paying', 'GET', '/store', buyer)
    await preview('a code previewed that each account may use once, used', ONCE)
    await t.call('the entry the buyer paid for, read', 'GET', `/entities/${priced.entry.uuid}`, entry)
    await t.call('who holds the entry, asked by the buyer', 'GET', `/entitlements/${priced.entry.uuid}`, { ...buyer, query: { model: NOTE } })
    await t.call('a checkout of an offering the buyer holds', 'POST', '/checkout', { ...buyer, body: checkout(priced.id) })

    // A pack's notes are read through the pack the buyer holds.
    const packRead = { ...buyer, query: { model: PACK, locale: 'en' } }
    await t.call('a pack, read before holding it', 'GET', `/entities/${pack.entry.uuid}`, packRead)
    await t.call('the pack taken', 'POST', '/checkout', { ...buyer, body: checkout(pack.id) })
    const held = await t.call('the pack read', 'GET', `/entities/${pack.entry.uuid}`, packRead)
    const lesson = held.body?.hydrated?.items?.[0]?.data?.notes?.[0]?.entity
    if (lesson) {
      await t.call('a note in the pack, read without naming the pack', 'GET', `/entities/${lesson}`, entry)
      // A read of an entry asks its type's definition beside it, once a visit, to label its items.
      await t.call("the note's definition, in English", 'GET', `/models/${NOTE}`, { ...buyer, query: { locale: 'en' } })
      await t.call('a note in the pack, read through it', 'GET', `/entities/${lesson}`, { ...buyer, query: { model: NOTE, locale: 'en', via: pack.entry.uuid } })
      await t.call('a note read through a pack it is not in', 'GET', `/entities/${theirs.entry.uuid}`, { ...buyer, query: { model: NOTE, locale: 'en', via: pack.entry.uuid } })
    }
    await t.call('a checkout of an offering the store does not sell', 'POST', '/checkout', { ...buyer, body: checkout(999999) })
    await t.call('a checkout of an offering sold only to a team the buyer is not in', 'POST', '/checkout', { ...buyer, body: checkout(theirs.id) })
    await t.call('a checkout signed out', 'POST', '/checkout', { as: 'anonymous', body: checkout(priced.id) })
    await t.call('a subscription cancelled that is not the buyer’s', 'POST', '/store/subscriptions/999999/cancel', buyer)
    await t.call('a subscription resumed that is not the buyer’s', 'POST', '/store/subscriptions/999999/resume', buyer)
    await t.call('the buyer signs out', 'POST', '/auth/logout', buyer)
  },
}
