/**
 * A sign-up that names the account's username and the person's name: the address confirmed from
 * the mailed link, a sign-in by the username, and the session showing both; then a second sign-up
 * with the same username, and one with an empty name, refused. Each recording signs up new
 * addresses and a new username, since an account can't be deleted.
 */
import { randomBytes } from 'node:crypto'

const VERIFY = /(https?:\/\/[^\s]+[?&]verify=[A-Za-z0-9._~-]+)/

export default {
  name: 'sign-up-names',
  about: 'A visitor signs up with a username and a name, then signs in by the username; a taken username and an empty name refused',
  needs: ['mailbox'],
  async run(t) {
    const email = t.address('named')
    const username = email.split('@')[0]
    const password = randomBytes(12).toString('hex')
    const visitor = { as: 'named' }
    const seen = await t.mailbox.seen(email)
    await t.call('a visitor signs up with a username and a name', 'POST', '/auth/register', {
      ...visitor,
      body: { email, password, username, display_name: 'Named Member' },
    })
    const token = new URL(await t.mailbox.mailed(email, VERIFY, { seen })).searchParams.get('verify')
    await t.call('the address confirmed', 'GET', '/auth/verify', { ...visitor, query: { token } })
    await t.call('the member signs in by the username', 'POST', '/auth/login', { ...visitor, body: { username, password } })
    await t.call('who the member is', 'GET', '/auth/me', visitor)
    await t.call('another sign-up with the same username', 'POST', '/auth/register', {
      as: 'other',
      body: { email: t.address('other'), password, username },
    })
    await t.call('a sign-up with an empty name', 'POST', '/auth/register', {
      as: 'other',
      body: { email: t.address('unnamed'), password, display_name: '' },
    })
    await t.call('the member signs out', 'POST', '/auth/logout', visitor)
  },
}
