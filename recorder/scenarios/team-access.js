/**
 * A team's reach over every entry of a type. The team reads a member's entry at once, and writes
 * it only once its member confirms who they are, for a while, by a code the engine mails. On the
 * engine fixture's `note`, every one of which the team `editors` edits; the second account is in
 * that team, and was made by a code, so it has no password (`recorder/fixture/`).
 */
import { MAILED_CODE } from '../engine.js'

export default {
  name: 'team-access',
  about: "A team's reach over every note: read at once, written once its member confirms who they are by an emailed code",
  needs: ['member', 'second', 'mailbox', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    await t.call('the viewer with a password, in no team', 'GET', '/auth/me')
    await t.call('the viewer made by a code, in the team', 'GET', '/auth/me', { as: 'second' })
    await t.call('a code to confirm who they are, asked by an account in no team', 'POST', '/auth/elevate/email-code/request')

    const uuid = t.uuid()
    const made = await t.call("a member's note", 'POST', '/entities', {
      query: { model: NOTE },
      body: { uuid, items: [{ section: 'brief', data: { title: 'Shopping', body: 'Bread and milk' } }] },
    })
    if (made.status !== 201) return

    try {
      const team = { as: 'second' }
      // The newest note alone, the member's, so what else the engine holds stays off the tape.
      await t.call('the newest note, as the team lists them', 'GET', '/entities', { ...team, query: { model: NOTE, limit: 1, locale: 'en' } })
      const read = await t.call("the member's note, read by the team", 'GET', `/entities/${uuid}`, { ...team, query: { model: NOTE, locale: 'en' } })
      const item = read.body?.hydrated?.items?.[0]
      if (item) {
        const write = (label) =>
          t.call(label, 'POST', `/entities/${uuid}/items`, {
            ...team,
            query: { model: NOTE },
            body: { kind: 'update', item_id: item.id, data: { title: 'Shopping', body: 'Bread, milk and eggs' }, if_unmodified_since: item.updated_at },
          })
        await write("the team's write, before its member confirms who they are")

        const seen = await t.mailbox.seen(t.addresses.second)
        const asked = await t.call('a code to confirm who they are, asked', 'POST', '/auth/elevate/email-code/request', team)
        const challenge = asked.body?.challenge_token
        const code = await t.mailbox.mailed(t.addresses.second, MAILED_CODE, { seen })
        await t.call('a wrong code', 'POST', '/auth/elevate/email-code/confirm', { ...team, body: { challenge_token: challenge, code: '00000000' } })
        await t.call('the code', 'POST', '/auth/elevate/email-code/confirm', { ...team, body: { challenge_token: challenge, code } })
        await t.call('the viewer, confirmed', 'GET', '/auth/me', team)
        await t.call("the member's note, read by the team, confirmed", 'GET', `/entities/${uuid}`, { ...team, query: { model: NOTE, locale: 'en' } })
        await write("the team's write, its member confirmed")
        await t.call("the team's delete of the member's note", 'DELETE', `/entities/${uuid}`, team)
        await t.call('the team member done confirming', 'DELETE', '/auth/elevate', team)
        await t.call('the viewer, no longer confirmed', 'GET', '/auth/me', team)
      }

    } finally {
      // Even when a step fails, as when the engine mails no more codes this hour.
      await t.call('the note deleted by its owner', 'DELETE', `/entities/${uuid}`)
    }
  },
}
