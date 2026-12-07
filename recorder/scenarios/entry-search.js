/**
 * A type's entries found by the words on their card: the list takes `q`, and keeps the entries one
 * of whose brief's fields of text holds it. Four entries of `@std/article` are made first, with
 * words no other entry the viewer may read holds. Each search asks as the find tool asks: a page of
 * fifty, in the page's languages, `en` on an English site.
 */
const MODEL = '@std/article'

const ENTRIES = [
  { en: 'Quince at first light', fr: 'Coing au point du jour', date: '2026-11-01' },
  { en: 'Crème brûlée with quince', fr: 'Crème brûlée au coing', date: '2026-11-02' },
  { en: 'Rye loaf', fr: 'Miche de seigle', date: '2026-11-03' },
  { en: 'Quince jam, 50% sugar', fr: 'Confiture de coing, 50 % de sucre', date: '2026-11-04' },
]

export default {
  name: 'entry-search',
  about: `Entries of ${MODEL} found by the words on their card, a page of the list at a time`,
  needs: ['member'],
  async run(t) {
    await t.call('the viewer', 'GET', '/auth/me')
    const made = []
    try {
      for (const [i, { en, fr, date }] of ENTRIES.entries()) {
        const uuid = t.uuid()
        const answer = await t.call(`entry ${i + 1} of ${ENTRIES.length} made`, 'POST', '/entities', {
          query: { model: MODEL },
          body: { uuid, items: [{ section: 'brief', data: { title: { en, fr }, date } }] },
        })
        if (answer.status === 201) made.push(uuid)
      }
      await searches(t)
    } finally {
      for (const [i, uuid] of made.entries()) {
        await t.call(`entry ${i + 1} of ${ENTRIES.length} deleted`, 'DELETE', `/entities/${uuid}`)
      }
    }
  },
}

async function searches(t) {
  const search = (label, query, as) => t.call(label, 'GET', '/entities', { query: { model: MODEL, ...query }, as })
  const asked = (q, more = {}) => ({ q, limit: 50, locale: 'en', ...more })

  await search('titles holding "quince"', asked('quince'))
  await search('the same word in capitals', asked('QUINCE'))
  await search('two words, as a title has them', asked('first light'))
  await search('the same two words the other way round', asked('light first'))
  await search('a word without its accent', asked('creme'))
  await search('the word with its accent', asked('crème'))
  await search('a word no entry holds', asked('zucchini'))
  await search('a field of dates', asked('2026-11'))
  await search('a percent sign, as written', asked('50%'))
  await search('a percent sign between two words', asked('quince%jam'))

  // A page of the search, as a page of the list: `matched` below the limit is the end.
  await search('titles holding "quince", after the first', asked('quince', { offset: 1 }))
  await search('titles holding "quince", a page of one', asked('quince', { limit: 1 }))
  await search('titles holding "quince", the page after it', asked('quince', { limit: 1, offset: 1 }))

  await search('the viewer\'s own holding "quince"', asked('quince', { scope: 'mine' }))
  await search('a word in French, on a French page', asked('coing', { locale: 'fr,en' }))
  await search('an English word, on a French page', asked('quince', { locale: 'fr,en' }))
  await search('a search asked signed out', asked('quince'), 'anonymous')
}
