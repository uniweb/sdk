/**
 * A change of plan, as members who hold one of a set meet it. A member holding one by subscription:
 * the store read, where another offering of the set says what it switches from (`change`); a
 * checkout of it refused; the switch scheduled, what the member holds showing it waiting, and the
 * switch taken back, and taken back again, which changes nothing. A second member holding one of the
 * set as a gift: the store read, where the others say `can_buy_reason: holds_another`, and a
 * checkout of one refused. A switch the member was already waiting on is taken back first and put
 * back at the end, so they end as they began, even when a step fails.
 *
 * On a site whose blueprint names a type in `store.one_of`, with a payment account in test mode and
 * offerings of that type at one interval: the member holds one by a subscription bought in the
 * page, and the second account holds another as a gift (`recorder/fixture/`). The scenario finds
 * the offerings by what the store says of them.
 */
export default {
  name: 'plan-change',
  about: 'A member holding one of a set switches to another at the end of the period, and takes it back',
  needs: ['member', 'second'],
  async run(t) {
    const site = new URL(t.base).origin
    const back = { success_url: `${site}/thanks`, cancel_url: `${site}/levels` }
    await t.call('who the member is', 'GET', '/auth/me')
    const held = await t.call('what the member holds, by subscription', 'GET', '/entitlements/me')
    const subscriptions = (held.body?.entitlements ?? []).flatMap((e) => (Array.isArray(e.subscriptions) ? e.subscriptions : []))
    const waiting = subscriptions.find((s) => s.change?.offering != null)
    let tookBack = false
    try {
      if (waiting) {
        await t.call('a switch already waiting, taken back to begin', 'DELETE', `/store/subscriptions/${waiting.id}/change`)
        tookBack = true
      }
      const store = await t.call('the store, for a member holding one of a set', 'GET', '/store')
      const to = (store.body?.offerings ?? []).find((o) => o.change?.from_subscription != null)
      if (to) {
        const id = to.change.from_subscription
        await t.call('a checkout of another of the set, refused', 'POST', '/checkout', {
          body: { catalog_uuid: store.body?.catalog_uuid, offering_id: to.id, ...back },
        })
        let changed = false
        try {
          await t.call('the switch scheduled', 'POST', `/store/subscriptions/${id}/change`, { body: { offering: to.id } })
          changed = true
          await t.call('what the member holds, the switch waiting', 'GET', '/entitlements/me')
        } finally {
          if (changed) await t.call('the switch taken back', 'DELETE', `/store/subscriptions/${id}/change`)
        }
        await t.call('the switch taken back again', 'DELETE', `/store/subscriptions/${id}/change`)
        await t.call('what the member holds, no switch waiting', 'GET', '/entitlements/me')
      }

      await t.call('who the second member is', 'GET', '/auth/me', { as: 'second' })
      const gifted = await t.call('the store, for a member holding one of the set as a gift', 'GET', '/store', { as: 'second' })
      const other = (gifted.body?.offerings ?? []).find((o) => o.can_buy_reason === 'holds_another')
      if (other) {
        await t.call('a checkout of another of the set, refused for a gift', 'POST', '/checkout', {
          as: 'second',
          body: { catalog_uuid: gifted.body?.catalog_uuid, offering_id: other.id, ...back },
        })
      }
    } finally {
      if (tookBack) {
        await t.call('the switch it was waiting on, put back', 'POST', `/store/subscriptions/${waiting.id}/change`, {
          body: { offering: waiting.change.offering },
        })
      }
    }
  },
}
