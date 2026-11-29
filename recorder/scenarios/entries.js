/**
 * An entry's life: made with its items, listed, read in each language, written with a guard,
 * written stale, written again, written in one language, and deleted. On `@std/article`, whose
 * title is a localized text and whose body a localized rich text.
 *
 * Its reads ask as the SDK asks, in the page's languages: `en` on an English site, `fr,en` on a
 * French page of a site that also has English, and its definition in the page's language.
 */
const MODEL = '@std/article'
const OTHER = '@std/event'

const doc = (text) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

export default {
  name: 'entries',
  about: `An entry of ${MODEL} made, listed, read in each language, written, written stale and deleted`,
  needs: ['member'],
  async run(t) {
    await t.call('the viewer', 'GET', '/auth/me')
    const definition = await t.call('the definition', 'GET', `/models/${MODEL}`)
    const sectionId = (name) => definition.body?.sections?.find((s) => s.name === name)?.id
    await t.call('the definition in English', 'GET', `/models/${MODEL}`, { query: { locale: 'en' } })
    await t.call('the definition in French', 'GET', `/models/${MODEL}`, { query: { locale: 'fr' } })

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

    const read = (label, locale, model = MODEL) =>
      t.call(label, 'GET', `/entities/${uuid}`, { query: locale ? { model, locale } : { model } })
    const whole = await read('a read with no language')
    await read('a read in English', 'en')
    await read('a read in French', 'fr')
    await read('a read in French, then English', 'fr,en')
    await read('a read in Canadian French', 'fr-CA')
    await read('a read in German, which the entry lacks', 'de')
    await read('a read in German, then English', 'de,en')
    await t.call("the other type's definition in English", 'GET', `/models/${OTHER}`, { query: { locale: 'en' } })
    await read('a read naming another type', 'en', OTHER)

    const route = `/entities/${uuid}/items`
    const item = whole.body?.hydrated?.items?.find((i) => i.section_id === sectionId('brief'))
    if (item) {
      const daily = { ...brief, title: { en: 'Fresh bread, daily', fr: 'Pain frais, chaque jour' } }
      const write = { kind: 'update', item_id: item.id, data: daily, if_unmodified_since: item.updated_at }
      const first = await t.call('an item written, guarded by its token', 'POST', route, { query: { model: MODEL }, body: write })
      await read('a read in English, after the first write', 'en')
      const stale = await t.call('the same write, now stale', 'POST', route, { query: { model: MODEL }, body: write })
      const current = stale.body?.current_updated_at ?? first.body?.item_updated_at
      await t.call('the write again, guarded by the current token', 'POST', route, {
        query: { model: MODEL },
        body: { ...write, data: { ...daily, excerpt: { en: 'Every morning, early' } }, if_unmodified_since: current },
      })

      const after = await read('a read in French, then English, after the writes', 'fr,en')
      const shown = after.body?.hydrated?.items?.find((i) => i.id === item.id)
      const held = await read('the entry read whole, for its other languages')
      const now = held.body?.hydrated?.items?.find((i) => i.id === item.id)
      if (shown && now) {
        await t.call('a translated field written in one language, the others kept', 'POST', route, {
          query: { model: MODEL },
          body: {
            kind: 'update',
            item_id: item.id,
            data: { ...now.data, title: { ...now.data.title, fr: 'Pain frais du jour' } },
            if_unmodified_since: shown.updated_at,
          },
        })
      }
    }
    await t.call('a second item of a single section', 'POST', route, {
      query: { model: MODEL },
      body: { kind: 'create', section_id: sectionId('body'), data: { content: { en: doc('A second body.') } } },
    })

    await t.call('the delete', 'DELETE', `/entities/${uuid}`)
    await read('a read after the delete', 'en')
  },
}
