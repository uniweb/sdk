/**
 * A type's entries found by words in their brief. A type's definition names each of its sections by
 * its `uuid`, and the items route takes the brief section's with `field` and `q`, for the entries
 * whose field holds the words. Three entries of `@std/article` are made first, with words no other
 * entry the viewer may read holds. Each search asks as the SDK asks: in the page's languages, `en`
 * on an English site, and a page as large as the engine gives. The find tool looks in each of the
 * brief's fields of text in turn, so its words are looked for in each. Last, an entry titled in
 * English alone shows which language a translated field is searched in.
 */
const MODEL = '@std/article'

const ENTRIES = [
  { en: 'Quince at first light', fr: 'Coing au point du jour', date: '2026-11-01' },
  { en: 'Crème brûlée with quince', fr: 'Crème brûlée au coing', date: '2026-11-02' },
  { en: 'Rye loaf', fr: 'Miche de seigle', date: '2026-11-03' },
]

/** An entry whose title has no French. */
const IN_ENGLISH = { title: { en: 'Rhubarb tart' }, date: '2026-11-04' }

/** A page as large as the engine gives. */
const LARGEST = 1000

/** The words the find tool looks for, in each of the brief's fields of text. */
const WORDS = ['quince', 'creme', 'crème']

export default {
  name: 'entry-search',
  about: `Entries of ${MODEL} found by words in their brief, through the brief section its definition names`,
  needs: ['member'],
  async run(t) {
    await t.call('the viewer', 'GET', '/auth/me')
    const definition = await t.call('the definition, each section with its uuid', 'GET', `/models/${MODEL}`, { query: { locale: 'en' } })
    const brief = definition.body?.sections?.find((section) => section.is_brief)
    if (!brief?.uuid) return t.note(`The engine names no uuid for ${MODEL}'s brief section, which the search takes.`)
    const fields = (brief.fields ?? []).filter((field) => ['string', 'text'].includes(field.type?.kind) && !field.multi).map((field) => field.key)

    const made = []
    let english = null
    try {
      for (const [i, { en, fr, date }] of ENTRIES.entries()) {
        const uuid = t.uuid()
        const answer = await t.call(`entry ${i + 1} of 3 made`, 'POST', '/entities', {
          query: { model: MODEL },
          body: { uuid, items: [{ section: 'brief', data: { title: { en, fr }, date } }] },
        })
        if (answer.status === 201) made.push(uuid)
      }
      await searches(t, brief.uuid, fields)

      const uuid = t.uuid()
      const answer = await t.call('an entry titled in English alone, made', 'POST', '/entities', {
        query: { model: MODEL },
        body: { uuid, items: [{ section: 'brief', data: IN_ENGLISH }] },
      })
      if (answer.status === 201) english = uuid
      await languages(t, brief.uuid)
    } finally {
      for (const [i, uuid] of made.entries()) {
        await t.call(`entry ${i + 1} of 3 deleted`, 'DELETE', `/entities/${uuid}`)
      }
      if (english) await t.call('the entry titled in English alone, deleted', 'DELETE', `/entities/${english}`)
    }
  },
}

async function searches(t, brief, fields) {
  const search = (label, query, as) => t.call(label, 'GET', `/sections/${brief}/items`, { query, as })
  const asked = (field, q, more = {}) => ({ field, q, limit: LARGEST, locale: 'en', ...more })

  for (const q of WORDS) {
    for (const field of fields) await search(`${field} holding "${q}"`, asked(field, q))
  }
  await search('the same word in capitals', asked('title', 'QUINCE'))
  await search('two words, as a title has them', asked('title', 'first light'))
  await search('the same two words the other way round', asked('title', 'light first'))
  await search('a word no title holds', asked('title', 'zucchini'))

  // A page may be short while more follow: only `next_cursor: null` ends a search.
  let cursor = null
  for (let page = 1; page <= 4; page += 1) {
    const answer = await search(`titles holding "quince", a page of one, page ${page}`, asked('title', 'quince', { limit: 1, ...(cursor ? { cursor } : {}) }))
    cursor = answer.body?.next_cursor ?? null
    if (!cursor) break
  }

  await search('a word in French', asked('title', 'coing', { locale: 'fr' }))
  await search('an English word, in French then English', asked('title', 'quince', { locale: 'fr,en' }))
  await search('a search in no language', { field: 'title', q: 'quince', limit: LARGEST })
  await search('a field of dates', asked('date', '2026-11'))
  await search('a field that holds several values', asked('tags', 'quince'))
  await search('a field the type does not have', asked('subtitle', 'quince'))
  await search('a page larger than the engine gives', asked('title', 'quince', { limit: LARGEST + 1 }))
  await search('a search asked signed out', asked('title', 'quince'), 'anonymous')

  // What the find tool looks through for the member's own, which the search can't narrow to.
  await t.call("the viewer's own, whole", 'GET', '/entities', { query: { model: MODEL, scope: 'mine', paginate: false, locale: 'en' } })
}

/** A translated field, searched in the languages `locale` lists: a regional tag, and a title with no French. */
async function languages(t, brief) {
  const search = (label, q, locale) => t.call(label, 'GET', `/sections/${brief}/items`, { query: { field: 'title', q, limit: LARGEST, locale } })
  await search('a word in French, asked in Canadian French', 'coing', 'fr-CA')
  await search('a title in English alone, asked in French then English', 'rhubarb', 'fr,en')
  await search('a title in English alone, asked in French', 'rhubarb', 'fr')
}
