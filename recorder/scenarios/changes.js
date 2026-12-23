/**
 * What was done to the entries of a type, and by whom, read by whoever administers the type: a
 * member of the fixture's team `managers`, who reads nothing of it until they confirm who they are.
 * A note made, edited, made a draft and shown again, given to the second account until a day, given
 * again for good and taken back, offered to an address and withdrawn, and deleted; then its changes,
 * newest first: all of them, a page of four and the next, from a moment on and until it, and by the
 * type. Read by someone who administers nothing; and refused, for a type nobody has and a moment
 * that is none.
 *
 * The member signs in by a sign-in body, whose password the scenario confirms with; no password
 * reaches the tape (`recorder/fixture/`).
 */
const DAY = 86_400_000

export default {
  name: 'changes',
  about: 'What was done to an entry, and by whom, read by someone who administers its type, before and after confirming who they are',
  needs: ['member', 'second', 'fixture'],
  async run(t) {
    const password = t.logins.member?.password
    if (!password) throw new Error('changes signs the member in by a sign-in body (SDK_RECORD_LOGIN)')
    const NOTE = `${t.scope}/note`
    const q = { model: NOTE }
    await t.call('the viewer, a manager', 'GET', '/auth/me')
    const other = await t.call('who the second account is', 'GET', '/auth/me', { as: 'second' })
    const account = other.body?.account?.uuid
    const note = t.uuid()
    const made = await t.call('a note made', 'POST', '/entities', {
      query: q,
      body: { uuid: note, items: [{ section: 'brief', data: { title: 'Minutes' } }] },
    })
    if (made.status !== 201) return
    const changes = (label, query, as) => t.call(label, 'GET', '/changes', { query, as })
    const give = (label, body) => t.call(label, 'POST', `/entitlements/${note}/comps`, { query: q, body })
    let deleted = false
    try {
      const read = await t.call('the note read', 'GET', `/entities/${note}`, { query: { ...q, locale: 'en' } })
      const item = read.body?.hydrated?.items?.[0]
      await t.call('the note edited', 'POST', `/entities/${note}/items`, {
        query: q,
        body: { kind: 'update', item_id: item?.id, data: { title: 'Minutes of June' }, if_unmodified_since: item?.updated_at },
      })
      await t.call('the note made a draft', 'POST', '/entities/disable', { body: { uuids: [note] } })
      await t.call('the note shown again', 'POST', '/entities/enable', { body: { uuids: [note] } })
      await give('the note given until a day', { account_uuid: account, ends_at: new Date(Date.now() + 30 * DAY).toISOString() })
      await give('the note given for good', { account_uuid: account })
      await t.call('the gift ended', 'DELETE', `/entitlements/${note}/comps/${account}`, { query: q })
      const offered = t.address('offered')
      await give('the note offered to an address', { email: offered })
      await t.call('the offer withdrawn', 'DELETE', `/entitlements/${note}/offers`, { query: { ...q, email: offered } })
      await t.call('the note deleted', 'DELETE', `/entities/${note}`)
      deleted = true

      await changes('its changes, before the viewer confirms who they are', { ...q, entity: note })
      await t.call('the viewer confirms who they are', 'POST', '/auth/elevate', { body: { password } })
      await t.call('the viewer, confirmed', 'GET', '/auth/me')
      const all = await changes('its changes', { ...q, entity: note })
      await changes('its changes, read whole', { ...q, entity: note, limit: 200 })
      const rows = all.body?.changes ?? []
      const first = await changes('its changes, a page of four', { ...q, entity: note, limit: 4 })
      if (first.body?.next != null) await changes('its changes, the next page', { ...q, entity: note, limit: 4, after: first.body.next })
      const third = rows[2]?.at
      if (third) {
        await changes('its changes, from the moment of the third on', { ...q, entity: note, since: third })
        await changes('its changes, until the moment of the third', { ...q, entity: note, until: third })
        await changes('the changes of its type, until the moment of the third', { ...q, since: rows.at(-1).at, until: third })
        await changes('the changes of every type, until the moment of the third', { since: rows.at(-1).at, until: third })
      }
      await changes('its changes, read by someone who doesn’t administer it', { ...q, entity: note }, 'second')
      await changes('the changes of a type nobody has', { model: `${t.scope}/nothing` })
      await changes('the changes since no moment', { ...q, since: 'June' })
      await t.call('the viewer done confirming', 'DELETE', '/auth/elevate')
      await changes('its changes, read signed out', { ...q, entity: note }, 'anonymous')
    } finally {
      if (!deleted) await t.call('the delete', 'DELETE', `/entities/${note}`)
    }
  },
}
