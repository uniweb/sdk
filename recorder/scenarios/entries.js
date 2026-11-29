/**
 * An entry's life: made with its items, listed, read in each language, written with a guard,
 * written stale, and deleted. On `@std/article`, whose title is a localized text and whose body
 * a localized rich text.
 */
const MODEL = '@std/article'

const doc = (text) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

export default {
  name: 'entries',
  about: `An entry of ${MODEL} made, listed, read in each language, written, written stale and deleted`,
  needs: ['member'],
  async run(t) {
    const definition = await t.call('the definition', 'GET', `/models/${MODEL}`)
    const sectionId = (name) => definition.body?.sections?.find((s) => s.name === name)?.id

    const uuid = t.uuid()
    const brief = {
      title: { en: 'Fresh bread', fr: 'Pain frais' },
      excerpt: { en: 'Every morning' },
      author: 'Alice',
      date: '2026-11-29',
    }
    const made = await t.call('a create with its items, naming its own uuid', 'POST', '/entities', {
      query: { model: MODEL },
      body: {
        uuid,
        items: [
          { section: 'brief', data: brief },
          { section: 'body', data: { content: { en: doc('Baked before dawn.'), fr: doc('Cuit avant l’aube.') } } },
        ],
      },
    })
    if (made.status !== 201) return

    await t.call('the same create again', 'POST', '/entities', { query: { model: MODEL }, body: { uuid, items: [] } })
    await t.call('the list, one page of two', 'GET', '/entities', { query: { model: MODEL, limit: 2 } })
    await t.call('a batch read', 'POST', '/entities/batch', { body: { uuids: [uuid] } })

    const whole = await t.call('a read with no language', 'GET', `/entities/${uuid}`, { query: { model: MODEL } })
    await t.call('a read in French', 'GET', `/entities/${uuid}`, { query: { model: MODEL, locale: 'fr' } })
    await t.call('a read in Canadian French', 'GET', `/entities/${uuid}`, { query: { model: MODEL, locale: 'fr-CA' } })
    await t.call('a read in German, which the entry lacks', 'GET', `/entities/${uuid}`, {
      query: { model: MODEL, locale: 'de' },
    })
    await t.call('a read in German, then English', 'GET', `/entities/${uuid}`, { query: { model: MODEL, locale: 'de,en' } })
    await t.call('a read naming another type', 'GET', `/entities/${uuid}`, { query: { model: '@std/event' } })

    const item = whole.body?.hydrated?.items?.find((i) => i.section_id === sectionId('brief'))
    if (item) {
      const write = {
        kind: 'update',
        item_id: item.id,
        data: { ...brief, title: { en: 'Fresh bread, daily', fr: 'Pain frais, chaque jour' } },
        if_unmodified_since: item.updated_at,
      }
      await t.call('an item written, guarded by its token', 'POST', `/entities/${uuid}/items`, {
        query: { model: MODEL },
        body: write,
      })
      await t.call('the same write, now stale', 'POST', `/entities/${uuid}/items`, { query: { model: MODEL }, body: write })
    }
    await t.call('a second item of a single section', 'POST', `/entities/${uuid}/items`, {
      query: { model: MODEL },
      body: { kind: 'create', section_id: sectionId('body'), data: { content: { en: doc('A second body.') } } },
    })

    await t.call('the delete', 'DELETE', `/entities/${uuid}`)
    await t.call('a read after the delete', 'GET', `/entities/${uuid}`, { query: { model: MODEL } })
  },
}
