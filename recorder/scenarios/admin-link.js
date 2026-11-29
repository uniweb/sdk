/**
 * The Admin link, as a member the engine's administration does not admit meets it: what the viewer
 * says, and the handoff refused. The link is a navigation, so the handoff is asked without following
 * where it leads.
 */
export default {
  name: 'admin-link',
  about: 'The Admin link for a member the administration does not admit: the viewer, and the handoff refused',
  needs: ['member'],
  async run(t) {
    await t.call('the viewer', 'GET', '/auth/me')
    await t.call('the handoff, for a member it does not admit', 'GET', '/auth/member-handoff')
    await t.call('the handoff, signed out', 'GET', '/auth/member-handoff', { as: 'anonymous' })
  },
}
