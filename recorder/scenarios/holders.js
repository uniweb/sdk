/**
 * Who holds an entry, read by someone who administers it, a page at a time: the first page of one,
 * the next, which is the last, and every holder at once.
 *
 * On the fixture's second site (`recorder/fixture/`), whose free note two members took; its member
 * is the site's owner, who administers the note, signed in as the app hands the owner to the
 * site's engine.
 */
export default {
  name: 'holders',
  about: "The owner of an entry reads who holds it, a page at a time",
  needs: ['member', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    await t.call('who the owner is', 'GET', '/auth/me')
    const store = await t.call('the store, read by its owner', 'GET', '/store')
    const free = store.body?.offerings?.find((o) => o.price === 0)
    if (!free) return
    const holders = (label, query) => t.call(label, 'GET', `/entitlements/${free.entry.uuid}`, { query: { model: NOTE, ...query } })
    const first = await holders('who holds the free entry, a page of one', { limit: 1 })
    if (first.body?.next == null) return
    await holders('who holds the free entry, the next page', { limit: 1, after: first.body.next })
    await holders('who holds the free entry, every one', {})
  },
}
