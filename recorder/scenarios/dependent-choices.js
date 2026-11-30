/**
 * A dependent list's choices: the provinces of the country chosen in the field above, read as the
 * items under that country's item; and a note with both chosen. On the engine fixture's `lists`,
 * whose `countries` each hold `provinces`, and `note`, whose `country` and `province` take their
 * choices from them (`recorder/fixture/`).
 */
export default {
  name: 'dependent-choices',
  about: 'A dependent list: the provinces of the country chosen, and a note with both',
  needs: ['member', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const LISTS = `${t.scope}/lists`
    const definition = await t.call("the note's definition, in English", 'GET', `/models/${NOTE}`, { query: { locale: 'en' } })
    const fields = definition.body?.sections?.flatMap((s) => s.fields ?? []) ?? []
    const sectionOf = (key) => fields.find((f) => f.key === key)?.type?.data?.section_uuid
    const countries = sectionOf('country')
    const provinces = sectionOf('province')
    if (!countries || !provinces) return

    const list = t.uuid()
    const canada = t.uuid()
    const france = t.uuid()
    const province = (parent, name) => ({ section: 'countries/provinces', parent_item_uuid: parent, data: { name } })
    const made = await t.call('a list of countries and their provinces', 'POST', '/entities', {
      query: { model: LISTS },
      body: {
        uuid: list,
        items: [
          { section: 'brief', data: { title: 'Places' } },
          { section: 'countries', uuid: canada, data: { name: 'Canada' } },
          province(canada, 'Quebec'),
          province(canada, 'Ontario'),
          { section: 'countries', uuid: france, data: { name: 'France' } },
          province(france, 'Brittany'),
        ],
      },
    })
    if (made.status !== 201) return
    const made2 = []
    try {
      await t.call('the countries to choose from', 'GET', `/sections/${countries}/items`, { query: { limit: 50, locale: 'en' } })
      const quebec = await t.call('the provinces of the country chosen', 'GET', `/sections/${provinces}/items`, { query: { parent: canada, limit: 50, locale: 'en' } })
      await t.call('the provinces of another country', 'GET', `/sections/${provinces}/items`, { query: { parent: france, limit: 50, locale: 'en' } })
      const chosen = quebec.body?.items?.find((item) => item.data?.name === 'Quebec')?.uuid
      const uuid = t.uuid()
      const note = await t.call('a note with a country and its province chosen', 'POST', '/entities', {
        query: { model: NOTE },
        body: { uuid, items: [{ section: 'brief', data: { title: 'Where', country: canada, province: chosen } }] },
      })
      if (note.status === 201) made2.push(uuid)
      await t.call('the note read back', 'GET', `/entities/${uuid}`, { query: { model: NOTE, locale: 'en' } })
    } finally {
      for (const [i, uuid] of made2.entries()) await t.call(`note ${i + 1} deleted`, 'DELETE', `/entities/${uuid}`)
      await t.call('the list deleted', 'DELETE', `/entities/${list}`)
    }
  },
}
