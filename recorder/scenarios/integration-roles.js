/**
 * An integration that names the role a person needs to run it: listed for an editor who hasn't
 * confirmed who they are as one they could run once they do, and refused before; run once they
 * have; and left out for a member with no role, whose run of it is refused. Each run is a preview,
 * which writes nothing.
 *
 * On the fixture site's third file integration, "Notes for editors", which needs `content_editor`
 * (`recorder/fixture/`). The member is an editor in the home org, with a password to confirm who
 * they are with; the second account is a member with no role.
 */
const CSV = 'text/csv'

export default {
  name: 'integration-roles',
  about: 'An integration that needs a role: an editor runs it once they confirm who they are, and a member with no role is not offered it',
  needs: ['member', 'second', 'fixture'],
  async run(t) {
    const second = { as: 'second' }
    const file = 'id,title,body\nr1,Rigging,Blocks and tackles\n'
    const before = await t.call('the integrations, for an editor not yet confirmed', 'GET', '/integrations')
    const editors = (before.body?.integrations ?? []).find((i) => i.requires_role)
    if (!editors) return
    await t.call('an import that needs the role, before the editor confirms who they are', 'POST', `/integrations/${editors.uuid}/imports`, { text: file, headers: { 'content-type': CSV } })
    try {
      await t.call('the editor confirms who they are', 'POST', '/auth/elevate', { body: { password: t.logins.member?.password } })
      await t.call('the editor, confirmed', 'GET', '/auth/me')
      await t.call('the integrations, for the editor confirmed', 'GET', '/integrations')
      await t.call('an import that needs the role, by the editor confirmed', 'POST', `/integrations/${editors.uuid}/imports`, { text: file, headers: { 'content-type': CSV } })
    } finally {
      await t.call('the editor done confirming', 'DELETE', '/auth/elevate')
      await t.call('the editor, no longer confirmed', 'GET', '/auth/me')
    }
    await t.call('the integrations, for a member with no role', 'GET', '/integrations', second)
    await t.call('an import that needs the role, by a member with no role', 'POST', `/integrations/${editors.uuid}/imports`, { ...second, text: file, headers: { 'content-type': CSV } })
  },
}
