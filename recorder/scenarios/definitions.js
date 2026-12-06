/** A type's definition: its sections' order, a read in a language, and the names it refuses. */
export default {
  name: 'definitions',
  about: 'Definitions read whole and in a language, and two names that reach none',
  needs: ['member'],
  async run(t) {
    const nested = await t.call('a definition with nested sections', 'GET', '/models/@uniweb/conversation')
    const order = (nested.body?.sections || []).map((s) => `${s.name}${s.parent_section_id ? '<' : ''}`).join(' ')
    t.note(`definition-in-declared-order: @uniweb/conversation's sections answer as ${order} (< marks a nested one)`)
    await t.call('the same definition in French', 'GET', '/models/@uniweb/conversation', { query: { locale: 'fr' } })
    await t.call('a definition in Canadian French', 'GET', '/models/@std/article', { query: { locale: 'fr-CA' } })
    await t.call('a type that does not exist', 'GET', '/models/@std/nothing-by-this-name')
    await t.call('a type named with its @ percent-encoded', 'GET', '/models/%40std/article')
  },
}
