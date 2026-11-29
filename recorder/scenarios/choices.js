/**
 * A field's choices: a list of colours a member keeps, read as a field offers it, searched, and
 * narrowed to one list's; one chosen on a note, and a value that is no choice. On the engine
 * fixture's `lists` and `note`, whose `colour` takes its choices from the list (`recorder/fixture/`).
 */
export default {
  name: 'choices',
  about: "A field's choices: a member's list of colours read, searched and chosen on a note",
  needs: ['member', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const LISTS = `${t.scope}/lists`
    const definition = await t.call("the note's definition, in English", 'GET', `/models/${NOTE}`, { query: { locale: 'en' } })
    const colour = definition.body?.sections?.flatMap((s) => s.fields ?? []).find((f) => f.key === 'colour')
    const section = colour?.type?.data?.section_uuid
    if (!section) return

    const list = t.uuid()
    const made = await t.call('a list of colours', 'POST', '/entities', {
      query: { model: LISTS },
      body: { uuid: list, items: [{ section: 'brief', data: { title: 'Colours' } }, ...['Red', 'Green', 'Blue'].map((name) => ({ section: 'colours', data: { name } }))] },
    })
    if (made.status !== 201) return
    const choices = await t.call('the colours to choose from', 'GET', `/sections/${section}/items`, { query: { limit: 50, locale: 'en' } })
    await t.call('the colours a search finds', 'GET', `/sections/${section}/items`, { query: { field: 'name', q: 're', limit: 50, locale: 'en' } })
    await t.call("one list's colours", 'GET', `/sections/${section}/items`, { query: { entity: list, limit: 50, locale: 'en' } })
    await t.call('a page of one colour', 'GET', `/sections/${section}/items`, { query: { limit: 1, locale: 'en' } })

    const red = choices.body?.items?.find((item) => item.data?.name === 'Red')
    const made2 = []
    const note = async (label, value) => {
      const uuid = t.uuid()
      const answer = await t.call(label, 'POST', '/entities', { query: { model: NOTE }, body: { uuid, items: [{ section: 'brief', data: { title: 'Paint', colour: value } }] } })
      if (answer.status === 201) made2.push(uuid)
      return uuid
    }
    const painted = await note('a note with a colour chosen', red?.uuid)
    await t.call('the note read back', 'GET', `/entities/${painted}`, { query: { model: NOTE, locale: 'en' } })
    await note('a note with a colour that is no choice', t.uuid())
    for (const [i, uuid] of made2.entries()) await t.call(`note ${i + 1} deleted`, 'DELETE', `/entities/${uuid}`)
    await t.call('the list deleted', 'DELETE', `/entities/${list}`)
  },
}
