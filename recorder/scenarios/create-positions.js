/**
 * Where a created item lands: first, after another item, and last when the create names no
 * position, in the order the entry reads back in. On `@std/nav`, whose `items` section repeats.
 */
const MODEL = '@std/nav'

export default {
  name: 'create-positions',
  about: 'Items created first, after another and last, and the order they read back in',
  needs: ['member'],
  async run(t) {
    const definition = await t.call('the definition', 'GET', `/models/${MODEL}`)
    const section = definition.body?.sections?.find((s) => s.name === 'items')
    if (!section) return
    // As a page reads it, in its language: what the SDK's writes and reads ask.
    await t.call('the definition in English', 'GET', `/models/${MODEL}`, { query: { locale: 'en' } })
    const reading = { query: { model: MODEL, locale: 'en' } }
    const uuid = t.uuid()
    const link = (label, href) => ({ section: 'items', data: { label, href } })
    const made = await t.call('an entry with two items', 'POST', '/entities', {
      query: { model: MODEL },
      body: { uuid, items: [link('Home', '/'), link('Docs', '/docs')] },
    })
    if (made.status !== 201) return
    try {
      const read = await t.call('the entry, read', 'GET', `/entities/${uuid}`, reading)
      const home = read.body?.hydrated?.items?.find((item) => item.data?.label === 'Home')
      if (!home) return
      const create = (label, href, position) => ({ kind: 'create', section_id: section.id, data: { label, href }, ...(position === undefined ? {} : { position }) })
      const items = `/entities/${uuid}/items`
      await t.call('an item created first', 'POST', items, { query: { model: MODEL }, body: create('News', '/news', 'first') })
      await t.call('an item created after another', 'POST', items, { query: { model: MODEL }, body: create('Blog', '/blog', { after: home.id }) })
      await t.call('an item created, no position named', 'POST', items, { query: { model: MODEL }, body: create('Contact', '/contact') })
      await t.call('the entry, in its new order', 'GET', `/entities/${uuid}`, reading)
    } finally {
      await t.call('the entry deleted', 'DELETE', `/entities/${uuid}`)
    }
  },
}
