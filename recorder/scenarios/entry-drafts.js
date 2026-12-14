/**
 * An entry made a draft and no longer one: its row and its read either way, the same change twice,
 * the change asked by a second account the entry is shared with to edit, and an entry that isn't
 * there. On `@std/article`.
 *
 * Its reads ask as the SDK asks, in the page's language: `en` on an English site.
 */
const MODEL = '@std/article'

export default {
  name: 'entry-drafts',
  about: `An entry of ${MODEL} made a draft, then no longer one, and asked of by an account it is shared with`,
  needs: ['member', 'second'],
  async run(t) {
    await t.call('the viewer', 'GET', '/auth/me')
    const other = await t.call('who the second account is', 'GET', '/auth/me', { as: 'second' })
    const handle = other.body?.account?.handle
    const uuid = t.uuid()
    const made = await t.call('a new entry', 'POST', '/entities', {
      query: { model: MODEL },
      body: { uuid, items: [{ section: 'brief', data: { title: { en: 'A draft to be' } } }] },
    })
    if (made.status !== 201) return
    const q = { model: MODEL, locale: 'en' }
    const mine = { ...q, scope: 'mine', limit: 5 }
    const draft = (label, route, as) => t.call(label, 'POST', route, { body: { uuids: [uuid] }, ...(as ? { as } : {}) })
    try {
      await t.call('listed, not a draft', 'GET', '/entities', { query: mine })
      await t.call('read, not a draft', 'GET', `/entities/${uuid}`, { query: q })
      await t.call('the definition in English', 'GET', `/models/${MODEL}`, { query: { locale: 'en' } })

      await draft('made a draft', '/entities/disable')
      await t.call('listed, a draft', 'GET', '/entities', { query: mine })
      await t.call('read, a draft', 'GET', `/entities/${uuid}`, { query: q })
      await draft('made a draft again', '/entities/disable')

      await t.call('shared with the second account, to edit', 'POST', `/grants/${uuid}/share`, {
        query: { model: MODEL },
        body: { handle, permission: 'edit' },
      })
      await draft('no longer a draft, asked by the second account', '/entities/enable', 'second')
      await t.call('read by its owner, after the second account asked', 'GET', `/entities/${uuid}`, { query: q })

      await draft('no longer a draft', '/entities/enable')
      await t.call('listed, no longer a draft', 'GET', '/entities', { query: mine })
      await t.call('read, no longer a draft', 'GET', `/entities/${uuid}`, { query: q })
      await t.call('an entry that is not there, made a draft', 'POST', '/entities/disable', { body: { uuids: [t.uuid()] } })
    } finally {
      await t.call('the delete', 'DELETE', `/entities/${uuid}`)
    }
  },
}
