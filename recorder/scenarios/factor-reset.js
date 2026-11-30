/**
 * A password reset for an account with a second factor: asked, the mailed link's reset refused
 * without the account's code, which spends the link; a new link, and the reset done with the code;
 * then a sign-in with the password, which asks the second factor as before. The password is set to the one it had, so the account stays as found.
 *
 * As the fixture's account with a TOTP second factor (`SDK_RECORD_FACTOR`), whose address the
 * mailbox reads.
 */
import { totpCode, untilNextWindow } from '../totp.js'

const RESET = /(https?:\/\/[^\s]+[?&]reset=[A-Za-z0-9._~-]+)/
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export default {
  name: 'factor-reset',
  about: 'An account with a second factor resets its password from the mailed link, with its code',
  needs: ['factor', 'mailbox'],
  async run(t) {
    const { username: email, password, totp } = t.factor
    const visitor = { as: 'resetter' }
    const link = async (label) => {
      const seen = await t.mailbox.seen(email)
      await t.call(label, 'POST', '/auth/reset/request', { ...visitor, body: { email } })
      return new URL(await t.mailbox.mailed(email, RESET, { seen })).searchParams.get('reset')
    }
    const first = await link('a reset, asked')
    await t.call('the reset, without the code', 'POST', '/auth/reset/confirm', { ...visitor, body: { token: first, new_password: password } })
    // A code once used is not taken again: start in a window of its own.
    await wait(untilNextWindow())
    await t.call('the same link, with the code', 'POST', '/auth/reset/confirm', { ...visitor, body: { token: first, new_password: password, code: totpCode(totp) } })
    const second = await link('a reset, asked again')
    await t.call('the reset, with the code', 'POST', '/auth/reset/confirm', { ...visitor, body: { token: second, new_password: password, code: totpCode(totp) } })
    await t.call('a sign-in with the password, after the reset', 'POST', '/auth/login', { ...visitor, body: { username: email, password } })
  },
}
