/**
 * Invitations to join a unit, as a member answers them: one sent to an address that has an account,
 * waiting at once, accepted, and refused accepted again; one sent to an address with no account, an
 * offer mailed there, claimed by a member signed in with another address, and declined; and one
 * that isn't theirs, refused.
 *
 * The inviter is the administrator of a unit under the home org, "Sailing course", an account with
 * a second factor (`SDK_RECORD_FACTOR`), who confirms who they are first (`recorder/fixture/`). Each
 * recording signs up the members it invites; an account can't be deleted, so each stays on the
 * engine, the first placed in the course.
 */
import { randomBytes } from 'node:crypto'
import { totpCode, untilNextWindow } from '../totp.js'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const VERIFY = /(https?:\/\/[^\s]+[?&]verify=[A-Za-z0-9._~%-]+)/
const OFFER = /(https?:\/\/[^\s]+[?&]offer=[A-Za-z0-9._~%-]+)/

export default {
  name: 'invitations',
  about: "Invitations to a unit: one accepted, one mailed as an offer, claimed by another account and declined, and one that isn't theirs",
  needs: ['factor', 'mailbox', 'fixture'],
  async run(t) {
    const { username, password, totp } = t.factor
    const admin = { as: 'admin' }
    /** A member of the site's engine, signed up and signed in as a persona of the scenario's. */
    const member = async (as, tag) => {
      const email = t.address(tag)
      const secret = randomBytes(12).toString('hex')
      const seen = await t.mailbox.seen(email)
      await t.call(`${tag} signs up`, 'POST', '/auth/register', { as, body: { email, password: secret } })
      const link = new URL(await t.mailbox.mailed(email, VERIFY, { seen }))
      await t.call(`${tag} confirms the address`, 'GET', '/auth/verify', { as, query: { token: link.searchParams.get('verify') } })
      await t.call(`${tag} signs in`, 'POST', '/auth/login', { as, body: { username: email, password: secret } })
      return email
    }

    await wait(untilNextWindow())
    const asked = await t.call('the administrator signs in', 'POST', '/auth/login', { ...admin, body: { username, password } })
    await t.call('the administrator, with their second factor', 'POST', '/auth/login/challenge', { ...admin, body: { challenge_token: asked.body?.challenge_token, code: totpCode(totp) } })
    const units = await t.call('the units the administrator is placed in', 'GET', '/unit/mine', admin)
    const course = (units.body?.units ?? []).find((u) => u.handle?.split(':').pop() === 'sailing-course')?.unit
    if (!course) return
    await wait(untilNextWindow())
    await t.call('the administrator confirms who they are', 'POST', '/auth/elevate', { ...admin, body: { password, code: totpCode(totp) } })
    try {
      // One sent to an address that has an account: waiting at once.
      const invitee = { as: 'invitee' }
      const address = await member('invitee', 'invitee')
      await t.call('an invitation, sent to an address with an account', 'POST', `/unit/${course}/invitations`, { ...admin, body: { email: address } })
      const waiting = await t.call('the invitations waiting', 'GET', '/invitations/me', invitee)
      const first = waiting.body?.invitations?.[0]?.id
      if (first == null) return
      await t.call('the invitation, accepted', 'POST', `/unit/invitations/${first}/accept`, invitee)
      await t.call('the invitee, after accepting', 'GET', '/auth/me', invitee)
      await t.call('the invitation, accepted again', 'POST', `/unit/invitations/${first}/accept`, invitee)
      await t.call("the invitee's units", 'GET', '/unit/mine', invitee)

      // One sent to an address with no account: an offer, claimed by a member signed in with another.
      const claimer = { as: 'claimer' }
      await member('claimer', 'claimer')
      const offered = t.address('offered')
      const seen = await t.mailbox.seen(offered)
      await t.call('an invitation, sent to an address with no account', 'POST', `/unit/${course}/invitations`, { ...admin, body: { email: offered } })
      const link = new URL(await t.mailbox.mailed(offered, OFFER, { seen }))
      t.note(`The link an offer is mailed with: the site's ${link.pathname} with ?offer=<token>`)
      const token = link.searchParams.get('offer')
      await t.call('the offer, claimed by a member signed in with another address', 'POST', '/offers/claim', { ...claimer, body: { token } })
      await t.call('the offer, claimed again', 'POST', '/offers/claim', { ...claimer, body: { token } })
      await t.call('the offer, claimed by another account', 'POST', '/offers/claim', { ...invitee, body: { token } })
      await t.call('an offer no one sent, claimed', 'POST', '/offers/claim', { ...claimer, body: { token: 'no-such-offer' } })
      const claimed = await t.call("the claimer's invitations waiting", 'GET', '/invitations/me', claimer)
      const second = claimed.body?.invitations?.[0]?.id
      if (second != null) await t.call('the claimed invitation, declined', 'POST', `/unit/invitations/${second}/decline`, claimer)
      await t.call("an invitation that isn't theirs, accepted", 'POST', `/unit/invitations/${first}/accept`, claimer)
    } finally {
      await t.call('the administrator done confirming', 'DELETE', '/auth/elevate', admin)
    }
  },
}
