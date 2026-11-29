/**
 * Access to one entry: shared with a second account, read by it, changed, listed, taken back; given
 * again to the account by its id, and given up by it; and the owner, who has nothing to give up.
 */
const MODEL = '@std/article'

export default {
  name: 'access',
  about: `An entry of ${MODEL} shared with a second account, read by it, changed and taken back`,
  needs: ['member', 'second'],
  async run(t) {
    const other = await t.call('who the second account is', 'GET', '/auth/me', { as: 'second' })
    const handle = other.body?.account?.handle
    const uuid = t.uuid()
    const made = await t.call('an entry to share', 'POST', '/entities', {
      query: { model: MODEL },
      body: { uuid, items: [{ section: 'brief', data: { title: { en: 'Shared notes' } } }] },
    })
    if (made.status !== 201) return
    const q = { model: MODEL }
    await t.call('read by the second account, before sharing', 'GET', `/entities/${uuid}`, { query: q, as: 'second' })
    await t.call('the people it can be shared with', 'GET', `/grants/${uuid}/candidates`, { query: q })
    const shared = await t.call('shared with the second account, to read', 'POST', `/grants/${uuid}/share`, {
      query: q,
      body: { handle, permission: 'read' },
    })
    await t.call('read by the second account, shared', 'GET', `/entities/${uuid}`, { query: q, as: 'second' })
    await t.call('listed by the second account', 'GET', '/entities', { query: { ...q, limit: 5 }, as: 'second' })
    const access = await t.call('who has access', 'GET', `/grants/${uuid}/access`, { query: q })
    const account = shared.body?.grant?.account_id ?? access.body?.grants?.[0]?.account_id
    if (account != null) {
      await t.call('changed to edit', 'PUT', `/grants/${uuid}/${account}`, { query: q, body: { permission: 'edit' } })
      await t.call('taken back', 'DELETE', `/grants/${uuid}/${account}`, { query: q })
    }
    await t.call('read by the second account, after', 'GET', `/entities/${uuid}`, { query: q, as: 'second' })
    if (account != null) {
      await t.call('given again, to the account by its id', 'PUT', `/grants/${uuid}/${account}`, { query: q, body: { permission: 'read' } })
      await t.call('given up by the second account', 'DELETE', `/grants/me/${uuid}`, { query: q, as: 'second' })
      await t.call('read by the second account, after giving it up', 'GET', `/entities/${uuid}`, { query: q, as: 'second' })
    }
    await t.call('given up by its owner', 'DELETE', `/grants/me/${uuid}`, { query: q })
    await t.call('the delete', 'DELETE', `/entities/${uuid}`)
  },
}
