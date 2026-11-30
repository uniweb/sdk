/**
 * Sending one entry now through an integration a person runs by hand: refused while no address it
 * mails may receive it; the office's holder accepts the address, and the send is queued; an entry of
 * another type refused; the holder unsubscribes, and the send is refused again. What it makes is
 * deleted, even when a step fails.
 *
 * On the site's email integration "Send a note to the office", run `manual`, which mails a note to
 * office@example.com; the second account is that address's holder, which claimed the offer the
 * address was first mailed, and left it unsubscribed (`recorder/fixture/`).
 */
export default {
  name: 'integration-send',
  about: 'A member sends one note now through an email integration, once the address it mails has accepted',
  needs: ['member', 'second', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const PACK = `${t.scope}/pack`
    const holder = { as: 'second' }
    const note = t.uuid()
    const pack = t.uuid()
    const made = []
    try {
      const a = await t.call('a note to send', 'POST', '/entities', { query: { model: NOTE }, body: { uuid: note, items: [{ section: 'brief', data: { title: 'For the office', body: 'Please file this' } }] } })
      if (a.status === 201) made.push(note)
      const listed = await t.call('the integrations the member may run', 'GET', '/integrations')
      const send = (listed.body?.integrations ?? []).find((i) => i.direction === 'send')
      if (!send) return
      const to = `/integrations/${send.uuid}/send`
      await t.call('a send, with no address that may receive it', 'POST', to, { body: { entity: note } })
      await t.call('the holder, signed in', 'GET', '/auth/me', holder)
      const addresses = await t.call('the addresses the holder controls', 'GET', '/integration-recipients', holder)
      const office = addresses.body?.recipients?.find((r) => r.integration === send.uuid)
      if (!office) return
      await t.call('the address, accepted by its holder', 'PATCH', `/integration-recipients/${office.id}`, { ...holder, body: { state: 'active' } })
      try {
        await t.call('a send', 'POST', to, { body: { entity: note } })
        const b = await t.call('a pack, of another type', 'POST', '/entities', { query: { model: PACK }, body: { uuid: pack, items: [{ section: 'brief', data: { title: 'Not a note', notes: [] } }] } })
        if (b.status === 201) made.push(pack)
        await t.call('a send of an entry of another type', 'POST', to, { body: { entity: pack } })
      } finally {
        await t.call('the address, unsubscribed by its holder', 'PATCH', `/integration-recipients/${office.id}`, { ...holder, body: { state: 'unsubscribed' } })
      }
      await t.call('a send, the address unsubscribed', 'POST', to, { body: { entity: note } })
    } finally {
      for (const [i, uuid] of made.entries()) await t.call(`entry ${i + 1} made, deleted`, 'DELETE', `/entities/${uuid}`)
    }
  },
}
