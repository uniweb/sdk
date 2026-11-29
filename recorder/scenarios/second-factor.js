/**
 * Signing in an account whose second factor is a code from an authenticator app: the password, then
 * a wrong code, which spends the sign-in's challenge, so the right one is refused on it too; the
 * password again, and the code; and the same after an emailed code. On an
 * account with a TOTP factor enrolled (`SDK_RECORD_FACTOR`), signed in as a visitor of its own each
 * time. No password, code or challenge reaches the tape.
 */
import { MAILED_CODE } from '../engine.js'
import { totpCode, untilNextWindow } from '../totp.js'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export default {
  name: 'second-factor',
  about: 'An account with a second factor signs in by password and by an emailed code, each finished with the code its authenticator shows',
  needs: ['factor', 'mailbox'],
  async run(t) {
    const { username, password, totp } = t.factor
    const visitor = { as: 'visitor' }
    // A code once used is not taken again: start in a window of its own.
    await wait(untilNextWindow())
    const asked = await t.call('a sign-in, its second factor asked', 'POST', '/auth/login', { ...visitor, body: { username, password } })
    const challenge = asked.body?.challenge_token
    await t.call('the viewer, before the second factor', 'GET', '/auth/me', visitor)
    await t.call('a wrong code', 'POST', '/auth/login/challenge', { ...visitor, body: { challenge_token: challenge, code: '000000' } })
    await t.call('the right code, on the challenge the wrong one spent', 'POST', '/auth/login/challenge', { ...visitor, body: { challenge_token: challenge, code: totpCode(totp) } })
    const again = await t.call('a sign-in again', 'POST', '/auth/login', { ...visitor, body: { username, password } })
    await wait(untilNextWindow())
    await t.call('the code', 'POST', '/auth/login/challenge', { ...visitor, body: { challenge_token: again.body?.challenge_token, code: totpCode(totp) } })
    await t.call('the viewer, signed in', 'GET', '/auth/me', visitor)
    await t.call('signed out', 'POST', '/auth/logout', visitor)

    const second = { as: 'by-code' }
    const seen = await t.mailbox.seen(username)
    const mailed = await t.call('a code to sign in, asked', 'POST', '/auth/email-code/request', { ...second, body: { email: username } })
    const code = await t.mailbox.mailed(username, MAILED_CODE, { seen })
    const confirmed = await t.call('the emailed code, its second factor asked', 'POST', '/auth/email-code/confirm', { ...second, body: { challenge_token: mailed.body?.challenge_token, code } })
    await wait(untilNextWindow())
    await t.call('the code after the emailed one', 'POST', '/auth/login/challenge', { ...second, body: { challenge_token: confirmed.body?.challenge_token, code: totpCode(totp) } })
    await t.call('the viewer, signed in by both', 'GET', '/auth/me', second)
    await t.call('signed out at the end', 'POST', '/auth/logout', second)
  },
}
