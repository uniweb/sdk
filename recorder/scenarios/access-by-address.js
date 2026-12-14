/**
 * Access to an entry given by an address. The address an account here has verified reaches that
 * account at once. An address no account holds is mailed an offer, which waits among the entry's
 * pending until someone signed in claims it with the link's token, whatever their own address, or
 * whoever gave it withdraws it. Withdrawing one no longer pending, withdrawn or claimed, changes
 * nothing, and a claim's grant stays. An organization's entry goes only to its members, so an
 * address no account here has verified is refused there, and a member's verified address reaches
 * them.
 *
 * The member's own entry is theirs alone. The organization's is made in the one `--scope` names,
 * where both accounts are placed, through that organization's workspace (`x-uniweb-workspace`),
 * as a backend that also keeps personal entries asks. On a site's engine every entry is its
 * organization's, and no header is needed.
 */
const MODEL = '@std/article'
const OFFER = /(https?:\/\/[^\s]+[?&]offer=[A-Za-z0-9._~%-]+)/
const WORKSPACE = 'x-uniweb-workspace'

export default {
  name: 'access-by-address',
  about: `An entry of ${MODEL} shared by address: one an account verified, ones no account holds, and an organization's entry`,
  needs: ['member', 'second', 'mailbox', 'fixture'],
  async run(t) {
    const q = { model: MODEL }
    const brief = (title) => [{ section: 'brief', data: { title: { en: title } } }]
    const other = await t.call('who the second account is', 'GET', '/auth/me', { as: 'second' })
    const address = other.body?.account?.email
    const uuid = t.uuid()
    const made = await t.call("the member's own entry", 'POST', '/entities', { query: q, body: { uuid, items: brief('Shared by address') } })
    if (made.status !== 201) return
    const org = t.uuid()
    const inOrg = { [WORKSPACE]: t.scope }
    let orgMade = false
    try {
      // The address the second account verified: a grant, at once.
      const shared = await t.call('shared by the address the second account verified, to read', 'POST', `/grants/${uuid}/share`, {
        query: q,
        body: { email: address, permission: 'read' },
      })
      await t.call('read by the second account, shared', 'GET', `/entities/${uuid}`, { query: q, as: 'second' })
      const account = shared.body?.account_id
      if (account != null) await t.call('taken back', 'DELETE', `/grants/${uuid}/${account}`, { query: q })

      // Addresses no account holds: an offer, mailed to each.
      const claimed = t.address('claimed')
      const seen = await t.mailbox.seen(claimed)
      const offered = await t.call('shared with an address no account holds, to read', 'POST', `/grants/${uuid}/share`, {
        query: q,
        body: { email: claimed, permission: 'read' },
      })
      const sent = await t.call('shared with another address no account holds, to edit', 'POST', `/grants/${uuid}/share`, {
        query: q,
        body: { email: t.address('withdrawn'), permission: 'edit' },
      })
      const link = new URL(await t.mailbox.mailed(claimed, OFFER, { seen }))
      t.note(`The link an entry's offer is mailed with: the site's ${link.pathname} with ?offer=<token>`)
      await t.call('who has access, with two offers pending', 'GET', `/grants/${uuid}/access`, { query: q })
      const offer = sent.body?.offer?.id
      if (offer != null) {
        await t.call('the second offer, withdrawn', 'DELETE', `/offers/${offer}`)
        await t.call('the second offer, withdrawn again', 'DELETE', `/offers/${offer}`)
      }
      await t.call('the first offer, claimed by the second account, signed in with another address', 'POST', '/offers/claim', {
        as: 'second',
        body: { token: link.searchParams.get('offer') },
      })
      await t.call('read by the second account, claimed', 'GET', `/entities/${uuid}`, { query: q, as: 'second' })
      // Withdrawn after it was claimed, as from a screen that still listed it as pending.
      const first = offered.body?.offer?.id
      if (first != null) await t.call('the first offer, withdrawn after it was claimed', 'DELETE', `/offers/${first}`)
      await t.call('who has access, after', 'GET', `/grants/${uuid}/access`, { query: q })

      // An organization's entry: only its members.
      const made2 = await t.call("an entry of the member's organization", 'POST', '/entities', {
        query: q,
        headers: inOrg,
        body: { uuid: org, items: brief('Shared within the organization') },
      })
      orgMade = made2.status === 201
      if (!orgMade) return
      await t.call("the organization's entry, shared with an address no account holds", 'POST', `/grants/${org}/share`, {
        query: q,
        headers: inOrg,
        body: { email: t.address('outside'), permission: 'read' },
      })
      await t.call("the organization's entry, shared by the address the second account verified", 'POST', `/grants/${org}/share`, {
        query: q,
        headers: inOrg,
        body: { email: address, permission: 'read' },
      })
    } finally {
      if (orgMade) await t.call("the organization's entry, deleted", 'DELETE', `/entities/${org}`, { headers: inOrg })
      await t.call("the member's own entry, deleted", 'DELETE', `/entities/${uuid}`)
    }
  },
}
