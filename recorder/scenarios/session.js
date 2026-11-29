/** Who the viewer is, signed in and out, and the sign-in options a page draws from. */
export default {
  name: 'session',
  about: 'The session anonymous, signed in and signed out, and the sign-in options both ways',
  needs: ['member'],
  async run(t) {
    await t.call('the session, anonymous', 'GET', '/auth/me', { as: 'anonymous' })
    await t.call('the session, with a parameter the route does not take', 'GET', '/auth/me', {
      query: { locale: 'en' },
      as: 'anonymous',
    })
    const anonymous = await t.call('the sign-in options, anonymous', 'GET', '/auth/providers', { as: 'anonymous' })
    await t.call('the session, signed in', 'GET', '/auth/me')
    const signedIn = await t.call('the sign-in options, signed in', 'GET', '/auth/providers')
    t.note(
      `sign-in-options-are-the-same-for-everyone: the answer signed in ${
        JSON.stringify(anonymous.body) === JSON.stringify(signedIn.body) ? 'equals' : 'differs from'
      } the anonymous one`,
    )
    await t.call('a write without the CSRF header', 'POST', '/auth/logout', { csrf: false })
    await t.call('signing out', 'POST', '/auth/logout')
    await t.call('the session, after signing out', 'GET', '/auth/me')
  },
}
