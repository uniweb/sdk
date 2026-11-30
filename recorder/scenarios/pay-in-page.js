/**
 * Paying in the page, on an engine whose owner connected a payment account in its test mode: a
 * checkout of the priced offering asked to collect in the page, answered with the provider's
 * embedded checkout and what it will charge; the same with a coupon, the charge discounted; and a
 * way of collecting the engine doesn't know, refused. A checkout opened in the page and not paid
 * leaves nothing held, so the store reads the same after, and the buyer is the same every time.
 *
 * On the fixture's second site (`recorder/fixture/`), whose owner saved a payment account's keys in
 * test mode and its payment notices' secret, so its store is ready to take payments.
 */
export default {
  name: 'pay-in-page',
  about: 'A buyer opens a checkout paid in the page, on an engine with a payment account in test mode',
  needs: ['member', 'fixture'],
  async run(t) {
    const site = new URL(t.base).origin
    await t.call('who the buyer is', 'GET', '/auth/me')
    const store = await t.call('the store, ready to take payments', 'GET', '/store')
    const catalog = store.body?.catalog_uuid
    const priced = store.body?.offerings?.find((o) => o.price > 0)
    if (!catalog || !priced) return
    const inPage = (more = {}) => ({
      catalog_uuid: catalog,
      offering_id: priced.id,
      success_url: `${site}/thanks`,
      cancel_url: `${site}/store`,
      collection: 'in_page',
      locale: 'en',
      ...more,
    })
    await t.call('a checkout of the priced offering, paid in the page', 'POST', '/checkout', { body: inPage() })
    await t.call('a checkout paid in the page, with a code', 'POST', '/checkout', { body: inPage({ coupon: 'SDK-QUARTER' }) })
    await t.call('a checkout collected in a way the engine does not know', 'POST', '/checkout', { body: inPage({ collection: 'by_mail' }) })
    await t.call('the store, after a checkout opened in the page', 'GET', '/store')
  },
}
