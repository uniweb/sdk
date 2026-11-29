/**
 * A translated field's own metadata: a value for each language, and `@` beside them, which is
 * about the value and names no language. On `@std/article`, whose title is translated.
 */
const MODEL = '@std/article'

export default {
  name: 'translations',
  about: `A translated title of ${MODEL} carrying metadata of its own, read whole and in a language`,
  needs: ['member'],
  async run(t) {
    const uuid = t.uuid()
    const title = { en: 'Fresh bread', fr: 'Pain frais', '@': { fr: { status: 'pending' } } }
    const made = await t.call('an entry whose title carries metadata', 'POST', '/entities', {
      query: { model: MODEL },
      body: { uuid, items: [{ section: 'brief', data: { title } }] },
    })
    if (made.status !== 201) return
    await t.call('read whole', 'GET', `/entities/${uuid}`, { query: { model: MODEL } })
    await t.call('read in French', 'GET', `/entities/${uuid}`, { query: { model: MODEL, locale: 'fr' } })
    const other = t.uuid()
    const odd = await t.call('a title whose metadata is no map', 'POST', '/entities', {
      query: { model: MODEL },
      body: { uuid: other, items: [{ section: 'brief', data: { title: { en: 'Rye', '@': 'pending' } } }] },
    })
    if (odd.status === 201) await t.call('that entry read whole', 'GET', `/entities/${other}`, { query: { model: MODEL } })
    await t.call('the delete', 'DELETE', `/entities/${uuid}`)
    if (odd.status === 201) await t.call('the other deleted', 'DELETE', `/entities/${other}`)
  },
}
