/**
 * A visitor becoming a member, and signing in each way: signed up with a password, the address
 * confirmed from the mailed link, signed in and out; signed in by an emailed code, and by its link;
 * the password reset from a mailed link; and each code and link again, once used. Each recording signs up an address no account holds,
 * which its tape names `member@example.com`; an account can't be deleted, so each stays on the
 * engine. No code, link or password reaches the tape.
 */
import { randomBytes } from 'node:crypto'
import { MAILED_CODE } from '../engine.js'

/** A link in a mail, whole, that carries a token in the parameter `name`. */
const LINK = (name) => new RegExp(`(https?://[^\\s]+[?&]${name}=[A-Za-z0-9._~-]+)`)
const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000))

export default {
  name: 'members',
  about: 'A visitor signs up with a password, confirms the address and signs in; by an emailed code and by its link; and resets the password',
  needs: ['mailbox'],
  async run(t) {
    const email = t.address('member')
    const password = randomBytes(12).toString('hex')
    const visitor = { as: 'visitor' }
    const mailed = async (pattern, after) => t.mailbox.mailed(email, pattern, { seen: after })
    /** A mailed link's token, noting the link's shape on the tape with its origin and token left out. */
    const link = async (name, after, what) => {
      const url = new URL(await mailed(LINK(name), after))
      const token = url.searchParams.get(name)
      t.note(`${what}: the site's ${url.pathname} with ?${name}=<token>`)
      return token
    }

    await t.call('the sign-in options', 'GET', '/auth/providers', { as: 'anonymous' })
    await t.call('a sign-up with a password too short', 'POST', '/auth/register', { ...visitor, body: { email, password: 'short' } })
    let seen = await t.mailbox.seen(email)
    await t.call('a sign-up', 'POST', '/auth/register', { ...visitor, body: { email, password } })
    const first = await link('verify', seen, 'The link that confirms an address')
    await t.call('a sign-in before the address is confirmed', 'POST', '/auth/login', { ...visitor, body: { username: email, password } })
    seen = await t.mailbox.seen(email)
    await t.call('the confirmation mailed again', 'POST', '/auth/verify/request', { ...visitor, body: { username: email, password } })
    const again = await mailed(LINK('verify'), seen).then((url) => new URL(url).searchParams.get('verify')).catch(() => first)
    await t.call('the address confirmed', 'GET', '/auth/verify', { ...visitor, query: { token: again } })
    await t.call('the same link again', 'GET', '/auth/verify', { ...visitor, query: { token: again } })

    await t.call('a sign-in with a wrong password', 'POST', '/auth/login', { ...visitor, body: { username: email, password: `${password}x` } })
    await t.call('a sign-in', 'POST', '/auth/login', { ...visitor, body: { username: email, password } })
    await t.call('the viewer', 'GET', '/auth/me', visitor)
    await t.call('signed out', 'POST', '/auth/logout', visitor)

    seen = await t.mailbox.seen(email)
    const asked = await t.call('a code to sign in, asked', 'POST', '/auth/email-code/request', { ...visitor, body: { email } })
    const code = await mailed(MAILED_CODE, seen)
    const challenge = asked.body?.challenge_token
    await t.call('a wrong code', 'POST', '/auth/email-code/confirm', { ...visitor, body: { challenge_token: challenge, code: '00000000' } })
    await t.call('the code', 'POST', '/auth/email-code/confirm', { ...visitor, body: { challenge_token: challenge, code } })
    await t.call('the viewer, signed in by a code', 'GET', '/auth/me', visitor)
    await t.call('signed out after the code', 'POST', '/auth/logout', visitor)
    await t.call('the code again, once used', 'POST', '/auth/email-code/confirm', { ...visitor, body: { challenge_token: challenge, code } })

    // The engine mails an address a second code only after a while.
    await wait((asked.body?.resend_after_seconds ?? 0) + 1)
    seen = await t.mailbox.seen(email)
    await t.call('a code asked again, for its link', 'POST', '/auth/email-code/request', { ...visitor, body: { email } })
    const signin = await link('signin', seen, 'The link beside a sign-in code')
    await t.call('signed in by the mailed link', 'POST', '/auth/email-link/confirm', { ...visitor, body: { token: signin } })
    await t.call('the viewer, signed in by the link', 'GET', '/auth/me', visitor)
    await t.call('signed out after the link', 'POST', '/auth/logout', visitor)
    await t.call('the sign-in link again, once used', 'POST', '/auth/email-link/confirm', { ...visitor, body: { token: signin } })

    seen = await t.mailbox.seen(email)
    await t.call('a reset, asked', 'POST', '/auth/reset/request', { ...visitor, body: { email } })
    const reset = await link('reset', seen, 'The link that resets a password')
    await t.call('a reset to a password too short', 'POST', '/auth/reset/confirm', { ...visitor, body: { token: reset, new_password: 'short' } })
    const fresh = randomBytes(12).toString('hex')
    await t.call('the reset', 'POST', '/auth/reset/confirm', { ...visitor, body: { token: reset, new_password: fresh } })
    await t.call('the reset link again, once used', 'POST', '/auth/reset/confirm', { ...visitor, body: { token: reset, new_password: `${fresh}x` } })
    await t.call('a sign-in with the old password', 'POST', '/auth/login', { ...visitor, body: { username: email, password } })
    await t.call('a sign-in with the new one', 'POST', '/auth/login', { ...visitor, body: { username: email, password: fresh } })
    await t.call('signed out at the end', 'POST', '/auth/logout', visitor)
  },
}
