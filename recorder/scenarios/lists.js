/**
 * A type's entries listed: a page at a time, whole, by whose they are, in a language, and the
 * refusals of a list. Three entries of `@std/article` are made first, so a page of one is shorter
 * than the list whatever else the viewer holds.
 */
const MODEL = '@std/article'

const ENTRIES = [
  { en: 'First light', fr: 'Première lumière', date: '2026-11-01' },
  { en: 'Second rise', fr: 'Deuxième levée', date: '2026-11-02' },
  { en: 'Third loaf', fr: 'Troisième miche', date: '2026-11-03' },
]

export default {
  name: 'lists',
  about: `Entries of ${MODEL} listed a page at a time, whole, by whose they are and in a language`,
  needs: ['member'],
  async run(t) {
    const made = []
    for (const [i, { en, fr, date }] of ENTRIES.entries()) {
      const uuid = t.uuid()
      const answer = await t.call(`entry ${i + 1} of 3 made`, 'POST', '/entities', {
        query: { model: MODEL },
        body: { uuid, items: [{ section: 'brief', data: { title: { en, fr }, date } }] },
      })
      if (answer.status === 201) made.push(uuid)
    }

    await t.call('a page of one', 'GET', '/entities', { query: { model: MODEL, limit: 1 } })
    await t.call('the page after it', 'GET', '/entities', { query: { model: MODEL, limit: 1, offset: 1 } })
    await t.call('the whole list in one answer', 'GET', '/entities', { query: { model: MODEL, paginate: false } })
    await t.call('a list with no limit', 'GET', '/entities', { query: { model: MODEL } })
    await t.call("the viewer's own", 'GET', '/entities', { query: { model: MODEL, scope: 'mine', limit: 10 } })
    await t.call('every entry of the type', 'GET', '/entities', { query: { model: MODEL, scope: 'all', limit: 10 } })
    await t.call('a page in French', 'GET', '/entities', { query: { model: MODEL, limit: 3, locale: 'fr' } })
    await t.call('a list naming no type', 'GET', '/entities')
    await t.call('a list with a parameter it does not take', 'GET', '/entities', {
      query: { model: MODEL, include_disabled: true },
    })
    await t.call('a list asked signed out', 'GET', '/entities', { query: { model: MODEL, limit: 1 }, as: 'anonymous' })

    for (const [i, uuid] of made.entries()) {
      await t.call(`entry ${i + 1} of 3 deleted`, 'DELETE', `/entities/${uuid}`)
    }
  },
}
