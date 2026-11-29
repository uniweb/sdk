/**
 * The member's own name, which the engine shows them by: set, and refused empty and too long. Each
 * recording sets the same name, so the engine is left as the next recording finds it.
 */
export default {
  name: 'account-name',
  about: "The member's own name set, and refused empty and too long",
  needs: ['member'],
  async run(t) {
    await t.call('a name', 'PUT', '/account/name', { body: { display_name: 'Cy Young' } })
    await t.call('the viewer, named', 'GET', '/auth/me')
    await t.call('an empty name', 'PUT', '/account/name', { body: { display_name: '   ' } })
    await t.call('a name too long', 'PUT', '/account/name', { body: { display_name: 'x'.repeat(101) } })
  },
}
