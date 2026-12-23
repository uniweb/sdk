/**
 * The payments the site's store took, read by a member the owner gave them to: a buyer pays for the
 * priced note, then for the one sold by subscription, and a member of the fixture's team `managers`,
 * who may read the payments of the notes, reads none until they confirm who they are, then both,
 * newest first: a page of one and the next, from a moment on and until it, and those of a type that
 * sold nothing. Read by the buyer, whose own they are; and refused, for a type nobody has and a
 * moment that is none.
 *
 * On a site made from the fixture whose store sells two notes, one priced and one by subscription,
 * and whose engine simulates payments (`recorder/fixture/`). The member signs in by a sign-in body,
 * whose password the scenario confirms with. Each recording signs up a buyer of its own; an account
 * can't be deleted, so each stays on the engine, with what it bought.
 */
import { randomBytes } from 'node:crypto'

const VERIFY = /(https?:\/\/[^\s]+[?&]verify=[A-Za-z0-9._~%-]+)/

export default {
  name: 'payments',
  about: "The payments the site's store took, read by a member the owner gave them to, before and after confirming who they are",
  needs: ['member', 'mailbox', 'fixture'],
  async run(t) {
    const password = t.logins.member?.password
    if (!password) throw new Error('payments signs the member in by a sign-in body (SDK_RECORD_LOGIN)')
    const from = new Date().toISOString()
    await t.call('the viewer, a manager', 'GET', '/auth/me')

    const buyer = { as: 'buyer' }
    const email = t.address('buyer')
    const theirs = randomBytes(12).toString('hex')
    const seen = await t.mailbox.seen(email)
    await t.call('a buyer signs up', 'POST', '/auth/register', { ...buyer, body: { email, password: theirs } })
    const link = new URL(await t.mailbox.mailed(email, VERIFY, { seen }))
    await t.call('the buyer confirms the address', 'GET', '/auth/verify', { ...buyer, query: { token: link.searchParams.get('verify') } })
    await t.call('the buyer signs in', 'POST', '/auth/login', { ...buyer, body: { username: email, password: theirs } })
    const store = await t.call('the store', 'GET', '/store', buyer)
    const site = new URL(t.base).origin
    const pay = async (label, charge) => {
      const offering = store.body?.offerings?.find((o) => o.charge_kind === charge && o.price > 0 && o.can_buy)
      if (!offering) throw new Error(`the store sells no priced note by ${charge}`)
      const opened = await t.call(label, 'POST', '/checkout', {
        ...buyer,
        body: { catalog_uuid: store.body.catalog_uuid, offering_id: offering.id, success_url: `${site}/thanks`, cancel_url: `${site}/store` },
      })
      const url = opened.body?.checkout_url
      // Where the buyer pays; an engine that simulates payments completes it here, as a payment's notice would.
      if (url) await fetch(new URL(`${new URL(url).pathname}/complete`, url), { method: 'POST', redirect: 'manual' })
    }
    await pay('a checkout of the priced note', 'one_off')
    // A subscription's payment is dated to the second, so the next one follows this one in another.
    await new Promise((resolve) => setTimeout(resolve, 1100))
    await pay('a checkout of the note sold by subscription', 'subscription')

    const payments = (label, query, as) => t.call(label, 'GET', '/payments', { query: { since: from, ...query }, as })
    await payments('the payments, before the viewer confirms who they are', {})
    await t.call('the viewer confirms who they are', 'POST', '/auth/elevate', { body: { password } })
    await t.call('the viewer, confirmed', 'GET', '/auth/me')
    const all = await payments('the payments', {})
    await payments('the payments, read whole', { limit: 200 })
    const first = await payments('the payments, a page of one', { limit: 1 })
    if (first.body?.next != null) await payments('the payments, the next page', { limit: 1, after: first.body.next })
    const newest = all.body?.payments?.[0]?.paid_at
    if (newest) {
      await payments('the payments, from the moment of the newest on', { since: newest })
      await payments('the payments, until the moment of the newest', { until: newest })
    }
    await payments('the payments for the notes', { model: `${t.scope}/note` })
    await payments('the payments for the packs', { model: `${t.scope}/pack` })
    await payments('the payments for a type nobody has', { model: `${t.scope}/nothing` })
    await payments('the payments since no moment', { since: 'June' })
    await payments('the payments, read by the buyer', {}, 'buyer')
    await t.call('the viewer done confirming', 'DELETE', '/auth/elevate')
    await payments('the payments, read signed out', {}, 'anonymous')
  },
}
