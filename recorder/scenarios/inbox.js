/**
 * The inbox through a site: a member shares a note, and the second account finds it in its inbox,
 * counts what is unread, marks one read, dismisses one, and marks every one read. On the engine
 * fixture's `note` (`recorder/fixture/`).
 */
export default {
  name: 'inbox',
  about: "A note shared, and the second account's inbox read, counted, marked read and dismissed through the site",
  needs: ['member', 'second', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const second = await t.call('who the second account is', 'GET', '/auth/me', { as: 'second' })
    const handle = second.body?.account?.handle
    const uuid = t.uuid()
    const made = await t.call('a note to share', 'POST', '/entities', {
      query: { model: NOTE },
      body: { uuid, items: [{ section: 'brief', data: { title: 'Recipes', body: 'Bread' } }] },
    })
    if (made.status !== 201 || !handle) return
    await t.call('shared with the second account', 'POST', `/grants/${uuid}/share`, {
      query: { model: NOTE },
      body: { handle, permission: 'read' },
    })

    const inbox = { as: 'second' }
    // A list without `unread` holds what earlier recordings dismissed, so it asks for the newest row alone.
    const listed = await t.call('the inbox, the share in it', 'GET', '/notifications', { ...inbox, query: { limit: 1 } })
    await t.call('the inbox, unread only', 'GET', '/notifications', { ...inbox, query: { unread: true } })
    await t.call('the inbox, counted', 'GET', '/notifications/count', inbox)
    const row = listed.body?.notifications?.find((n) => n.payload?.entity_uuid === uuid) ?? listed.body?.notifications?.[0]
    if (row) {
      await t.call('the share marked read', 'POST', `/notifications/${row.id}/read`, inbox)
      await t.call('the inbox, counted after', 'GET', '/notifications/count', inbox)
      await t.call('the share dismissed', 'POST', `/notifications/${row.id}/dismiss`, inbox)
      await t.call('the inbox, after the dismissal', 'GET', '/notifications', { ...inbox, query: { limit: 1 } })
      await t.call('the inbox, unread only, after the dismissal', 'GET', '/notifications', { ...inbox, query: { unread: true } })
    }
    await t.call('every one marked read', 'POST', '/notifications/read-all', inbox)
    await t.call('the note deleted', 'DELETE', `/entities/${uuid}`)
  },
}
