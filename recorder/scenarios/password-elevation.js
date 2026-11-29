/**
 * Confirming who you are by password: an account with a password, in a team that edits every note
 * of the engine fixture, confirms with a wrong password, then the right one, and ends it. The
 * member signs in by a sign-in body, whose password the scenario confirms with; no password
 * reaches the tape.
 */
export default {
  name: 'password-elevation',
  about: 'An account with a password, in a team, confirms who it is with a wrong password, then the right one, and ends it',
  needs: ['member', 'fixture'],
  async run(t) {
    const password = t.logins.member?.password
    if (!password) throw new Error('password-elevation signs the member in by a sign-in body (SDK_RECORD_LOGIN)')
    await t.call('the viewer with a password, in the team', 'GET', '/auth/me')
    await t.call('a wrong password', 'POST', '/auth/elevate', { body: { password: `${password}x` } })
    await t.call('the viewer after a wrong password', 'GET', '/auth/me')
    await t.call('the password', 'POST', '/auth/elevate', { body: { password } })
    await t.call('the viewer, confirmed', 'GET', '/auth/me')
    await t.call('done confirming', 'DELETE', '/auth/elevate')
  },
}
