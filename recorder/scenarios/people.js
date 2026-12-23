/**
 * A person as someone else sees them: the owner of an entry, who has given their name, and the
 * account it is shared with, which has given none. Each recording sets the same name, as
 * `account-name` does.
 */
export default {
  name: 'people',
  about: 'An entry shared, and how each account shows to the other: one that gave its name, and one that gave none',
  needs: ['member', 'second', 'fixture'],
  async run(t) {
    const MODEL = `${t.scope}/note`
    await t.call('a name', 'PUT', '/account/name', { body: { display_name: 'Cy Young' } })
    const other = await t.call('who the second account is', 'GET', '/auth/me', { as: 'second' })
    const uuid = t.uuid()
    const made = await t.call('an entry to share', 'POST', '/entities', {
      query: { model: MODEL },
      body: { uuid, items: [{ section: 'brief', data: { title: 'Shared notes' } }] },
    })
    if (made.status !== 201) return
    try {
      const q = { model: MODEL }
      await t.call('shared with the second account, to read', 'POST', `/grants/${uuid}/share`, {
        query: q,
        body: { handle: other.body?.account?.handle, permission: 'read' },
      })
      await t.call('the entry, read by the second account', 'GET', `/entities/${uuid}`, { query: q, as: 'second' })
      await t.call('who has access', 'GET', `/grants/${uuid}/access`, { query: q })
    } finally {
      await t.call('the delete', 'DELETE', `/entities/${uuid}`)
    }
  },
}
