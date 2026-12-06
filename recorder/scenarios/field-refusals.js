/**
 * What the engine says of a field a write gets wrong, so a form can put it beside the field: an
 * entry missing a required field, a field of the wrong kind, a value outside a field's choices, and
 * a field the type doesn't have. Anything the engine takes is deleted.
 */
const ARTICLE = '@std/article'
const CONVERSATION = '@uniweb/conversation'

export default {
  name: 'field-refusals',
  about: 'Writes the engine refuses for a field: required and missing, of the wrong kind, outside its choices, not of the type',
  needs: ['member'],
  async run(t) {
    const made = []
    const create = async (label, model, items) => {
      const uuid = t.uuid()
      const answer = await t.call(label, 'POST', '/entities', { query: { model }, body: { uuid, items } })
      if (answer.status === 201) made.push([model, uuid])
    }
    await create('an article missing its required title', ARTICLE, [{ section: 'brief', data: { excerpt: { en: 'No title' } } }])
    await create('an article whose date is no date', ARTICLE, [{ section: 'brief', data: { title: { en: 'Dated' }, date: 'next tuesday' } }])
    await create('a message whose role is none of its choices', CONVERSATION, [{ section: 'messages', data: { index: 0, role: 'narrator', at: '2026-11-29T12:00:00Z' } }])
    await create('an article with a field its type does not have', ARTICLE, [{ section: 'brief', data: { title: { en: 'Extra' }, mood: 'sunny' } }])
    for (const [i, [model, uuid]] of made.entries()) await t.call(`entry ${i + 1} it took, deleted`, 'DELETE', `/entities/${uuid}`, { query: undefined })
  },
}
