/**
 * A member's feedback to the people who run the site's engine: sent with a kind, a rating and the
 * page it is about, and refused empty, with a rating out of range, of a kind there is none of, and
 * from a visitor not signed in. Each recording sends one; nothing reads it back but the engine's
 * administrators.
 */
export default {
  name: 'feedback',
  about: "A member's feedback sent, and refused empty, rated out of range, of an unknown kind and signed out",
  needs: ['member'],
  async run(t) {
    await t.call('feedback', 'POST', '/feedback', { body: { message: 'The new schedule is clear.', kind: 'idea', rating: 5, page: '/schedule', language: 'en' } })
    await t.call('feedback with no message', 'POST', '/feedback', { body: { message: '   ' } })
    await t.call('feedback rated out of range', 'POST', '/feedback', { body: { message: 'Fine.', rating: 9 } })
    await t.call('feedback of a kind there is none of', 'POST', '/feedback', { body: { message: 'Fine.', kind: 'rant' } })
    await t.call('feedback from a visitor not signed in', 'POST', '/feedback', { as: 'anonymous', body: { message: 'Fine.' } })
  },
}
