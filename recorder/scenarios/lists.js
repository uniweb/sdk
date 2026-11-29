/**
 * A type's entries listed: a page at a time, whole, by whose they are, in a language, and the
 * refusals of a list. Three entries of `@std/article` are made first, so a page of one is shorter
 * than the list whatever else the viewer holds. Each list asks as the SDK asks: its page size
 * named, and in the page's languages, `en` on an English site.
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
    await t.call('the viewer', 'GET', '/auth/me')
    const made = []
    for (const [i, { en, fr, date }] of ENTRIES.entries()) {
      const uuid = t.uuid()
      const answer = await t.call(`entry ${i + 1} of 3 made`, 'POST', '/entities', {
        query: { model: MODEL },
        body: { uuid, items: [{ section: 'brief', data: { title: { en, fr }, date } }] },
      })
      if (answer.status === 201) made.push(uuid)
    }

    const list = (label, query, as) => t.call(label, 'GET', '/entities', { query: { model: MODEL, ...query }, as })
    await list('a page of one', { limit: 1, locale: 'en' })
    await list('the page after it', { limit: 1, offset: 1, locale: 'en' })
    await list('the whole list in one answer', { paginate: false, locale: 'en' })
    await list('a page of fifty', { limit: 50, locale: 'en' })
    await list("the viewer's own", { scope: 'mine', limit: 50, locale: 'en' })
    await list('every entry of the type', { scope: 'all', limit: 50, locale: 'en' })
    await list('a page in French, then English', { limit: 50, locale: 'fr,en' })
    await t.call('a list naming no type', 'GET', '/entities')
    await list('a list with a parameter it does not take', { include_disabled: true })
    await list('a list asked signed out', { limit: 50, locale: 'en' }, 'anonymous')

    for (const [i, uuid] of made.entries()) {
      await t.call(`entry ${i + 1} of 3 deleted`, 'DELETE', `/entities/${uuid}`)
    }
  },
}
