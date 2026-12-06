/** What the viewer holds around their entries: their units, their inbox, what they may create. */
export default {
  name: 'account',
  about: "The viewer's units, inbox, what they may create, and a store where there is none",
  needs: ['member'],
  async run(t) {
    await t.call('the units the viewer is placed in', 'GET', '/unit/mine')
    await t.call('the inbox', 'GET', '/notifications')
    await t.call('the inbox, unread only', 'GET', '/notifications', { query: { unread: 'true' } })
    await t.call('the inbox, counted', 'GET', '/notifications/count')
    await t.call('what the viewer may create', 'GET', '/capabilities', {
      query: { models: '@std/article,@uniweb/conversation,@std/nothing-by-this-name' },
    })
    await t.call('the store, on a backend with none', 'GET', '/store')
  },
}
