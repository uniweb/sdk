/**
 * A message from whoever administers an entry to the people who hold it: with nobody holding it;
 * to everyone who does, which leaves out its sender; to one of them; to one who holds none; and to
 * no one named. What it is in the inbox of one it reached. And refused: with no subject, with too
 * long a one, of an entry that isn't there, and asked by someone who holds the entry and doesn't
 * administer it.
 */
export default {
  name: 'holder-messages',
  about: 'A message from whoever administers an entry to everyone who holds it, and to one of them',
  needs: ['member', 'second', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const q = { model: NOTE }
    const me = await t.call('who the sender is', 'GET', '/auth/me')
    const other = await t.call('who the second account is', 'GET', '/auth/me', { as: 'second' })
    const account = other.body?.account?.uuid
    const note = t.uuid()
    const made = await t.call('a note some people will hold', 'POST', '/entities', {
      query: q,
      body: { uuid: note, items: [{ section: 'brief', data: { title: 'Haul-out' } }] },
    })
    if (made.status !== 201) return
    const words = { subject: 'Haul-out Saturday', body: 'Boats out at 8.\n\nBring gloves.' }
    const send = (label, more, as) => t.call(label, 'POST', '/entitlements/messages', { body: { records: [note], ...words, ...more }, as })
    const give = (label, who) => t.call(label, 'POST', `/entitlements/${note}/comps`, { query: q, body: { account_uuid: who } })
    try {
      await send('a message, with nobody holding it', {})
      await give('given to the second account', account)
      await give('given to the sender', me.body?.account?.uuid)
      await send('a message to everyone who holds it', {})
      await t.call('the second account’s inbox, the message in it', 'GET', '/notifications', { as: 'second', query: { unread: true, limit: 1 } })
      await send('a message to one of them', { accounts: [account] })
      await send('a message to the sender alone', { accounts: [me.body?.account?.uuid] })
      await send('a message to one who holds none', { accounts: [t.uuid()] })
      await send('a message to no one named', { accounts: [] })
      await send('a message with no subject', { subject: ' ' })
      await send('a message with too long a subject', { subject: 'a'.repeat(201) })
      await send('a message with a field it doesn’t know', { urgent: true })
      await send('a message to those who hold no entry named', { records: [] })
      await send('a message to those who hold an entry that isn’t there', { records: [t.uuid()] })
      await send('a message, asked by someone who holds the entry', {}, 'second')
      await t.call('every message marked read', 'POST', '/notifications/read-all', { as: 'second' })
    } finally {
      await t.call('the delete', 'DELETE', `/entities/${note}`)
    }
  },
}
