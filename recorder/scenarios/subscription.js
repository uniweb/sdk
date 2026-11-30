/**
 * A member's own subscription, as they change it: what they hold by it, renewing; cancelled, which
 * a second cancel leaves as it is, so what they hold says when it ends; and resumed, so it renews
 * again. It ends resumed, as it began, even when a step fails.
 *
 * On the fixture's second site (`recorder/fixture/`), whose store sells a note by monthly
 * subscription, through a payment account in test mode; its member holds that subscription,
 * bought in the page.
 */
export default {
  name: 'subscription',
  about: 'A subscriber cancels their subscription, which then ends with its period, and resumes it',
  needs: ['member', 'fixture'],
  async run(t) {
    await t.call('who the subscriber is', 'GET', '/auth/me')
    const held = await t.call('what the subscriber holds, renewing', 'GET', '/entitlements/me')
    const row = (held.body?.entitlements ?? []).find((e) => Array.isArray(e.subscriptions) && e.subscriptions.length)
    const id = row?.subscriptions?.[0]?.id
    if (id == null) return
    let cancelled = false
    try {
      await t.call('the subscription cancelled', 'POST', `/store/subscriptions/${id}/cancel`)
      cancelled = true
      await t.call('the subscription cancelled again', 'POST', `/store/subscriptions/${id}/cancel`)
      await t.call('what the subscriber holds, the subscription ending', 'GET', '/entitlements/me')
    } finally {
      if (cancelled) await t.call('the subscription resumed', 'POST', `/store/subscriptions/${id}/resume`)
    }
    await t.call('the subscription resumed again', 'POST', `/store/subscriptions/${id}/resume`)
    await t.call('what the subscriber holds, renewing again', 'GET', '/entitlements/me')
  },
}
