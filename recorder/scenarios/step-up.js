/**
 * A route that weakens a sign-in, asked long after it: a first second factor's enrollment refused
 * `403 Step-Up Required`; the member, who holds nothing beyond reading, confirms who they are with
 * the password, as an elevation, and their session says until when; and the enrollment is then
 * taken, though never finished, so the account keeps no factor. Each recording signs up a member of
 * its own and waits out the time a sign-in counts as recent.
 */
import { randomBytes } from 'node:crypto'

const VERIFY = /(https?:\/\/[^\s]+[?&]verify=[A-Za-z0-9._~-]+)/
/**
 * Past the time a sign-in counts as recent: five minutes on a local engine, measured 2026-11-30 (a
 * first enrollment taken at 270 s and refused at 300 s), and twenty seconds more. An engine that
 * keeps another time is given it in `SDK_RECORD_STEP_UP_WAIT_MS`.
 */
const STALE_MS = Number(process.env.SDK_RECORD_STEP_UP_WAIT_MS ?? 320_000)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export default {
  name: 'step-up',
  about: 'A change to how a member signs in, asked long after they signed in, and confirmed again',
  needs: ['mailbox'],
  async run(t) {
    const email = t.address('stale')
    const password = randomBytes(12).toString('hex')
    const member = { as: 'stale' }
    const seen = await t.mailbox.seen(email)
    await t.call('a visitor signs up', 'POST', '/auth/register', { ...member, body: { email, password } })
    const token = new URL(await t.mailbox.mailed(email, VERIFY, { seen })).searchParams.get('verify')
    await t.call('the address confirmed', 'GET', '/auth/verify', { ...member, query: { token } })
    await t.call('the member signs in', 'POST', '/auth/login', { ...member, body: { username: email, password } })
    await wait(STALE_MS)
    await t.call('the viewer, long after the sign-in', 'GET', '/auth/me', member)
    await t.call('a first second factor, long after the sign-in', 'POST', '/auth/2fa/totp/enroll', member)
    await t.call('the member confirms who they are', 'POST', '/auth/elevate', { ...member, body: { password } })
    await t.call('the viewer, confirmed', 'GET', '/auth/me', member)
    await t.call('the enrollment, asked again', 'POST', '/auth/2fa/totp/enroll', member)
  },
}
