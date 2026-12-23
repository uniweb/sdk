/**
 * An entry given to people by whoever administers it: to an account by its id, again until a day,
 * and again for good, by a username and by a verified address; to a username nobody has; and until a
 * moment past, which ends it then. Who holds it, and who has held it since a day once a gift ends;
 * who holds another entry, and one that isn't there. A gift ended, ended again, and ended for an
 * account nobody has. The same asked by someone who reads the entry and doesn't administer it.
 *
 * And an entry given to an address no account has verified, which is an offer until someone does:
 * offered, offered again until a day, listed, withdrawn, and withdrawn again; and another, held by
 * whoever signs up with the address, who reads the entry until their gift ends.
 *
 * It needs the mailbox, for the member it signs up with the offered address; an account can't be
 * deleted, so each recording's stays on the engine.
 */
import { randomBytes } from 'node:crypto'

const VERIFY = /(https?:\/\/[^\s]+[?&]verify=[A-Za-z0-9._~%-]+)/
const DAY = 86_400_000

export default {
  name: 'gifts',
  about: 'An entry given to people, for good and until a day, taken back, and offered to an address nobody has signed up with',
  needs: ['member', 'second', 'mailbox', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const q = { model: NOTE }
    const inDays = (n) => new Date(Date.now() + n * DAY).toISOString()
    await t.call('who gives it', 'GET', '/auth/me')
    const other = await t.call('who the second account is', 'GET', '/auth/me', { as: 'second' })
    const { handle, email, uuid: account } = other.body?.account ?? {}
    const note = t.uuid()
    const another = t.uuid()
    const make = (label, uuid, title) =>
      t.call(label, 'POST', '/entities', { query: q, body: { uuid, items: [{ section: 'brief', data: { title } }] } })
    const made = await make('a note to give', note, 'A note to give')
    if (made.status !== 201) return
    const holdersOf = (label, uuid, more = {}, as) => t.call(label, 'GET', `/entitlements/${uuid}`, { query: { ...q, ...more }, as })
    const holders = (label, more, as) => holdersOf(label, note, more, as)
    const give = (label, body, as) => t.call(label, 'POST', `/entitlements/${note}/comps`, { query: q, body, as })
    const end = (label, who, as) => t.call(label, 'DELETE', `/entitlements/${note}/comps/${who}`, { query: q, as })
    const offers = (label, as) => t.call(label, 'GET', `/entitlements/${note}/offers`, { query: q, as })
    const withdraw = (label, email) => t.call(label, 'DELETE', `/entitlements/${note}/offers`, { query: { ...q, email } })
    try {
      const before = inDays(-1)
      await holders('who holds it, before')
      await give('given to an account by its id', { account_uuid: account })
      await give('given again, until a day', { account_uuid: account, ends_at: inDays(30) })
      await holders('who holds it, until a day')
      await holders('who holds it, read whole', { limit: 200 })
      await make('another note', another, 'Another note')
      await holdersOf('who holds the other, read whole', another, { limit: 200 })
      await holdersOf('who holds one that isn’t there, read whole', t.uuid(), { limit: 200 })
      await t.call('what the second account holds, until a day', 'GET', '/entitlements/me', { as: 'second' })
      await give('given again, by the username, for good', { handle })
      await give('given again, by a verified address', { email })
      await holders('who holds it, asked by someone who reads it', {}, 'second')
      await give('given by someone who reads it', { account_uuid: account }, 'second')
      await offers('the offers of it, asked by someone who reads it', 'second')
      await give('given to a username nobody has', { handle: 'nobody-of-that-name' })
      await give('given to nobody', {})
      await give('given until no time at all', { account_uuid: account, ends_at: 'June' })
      await holders('who holds it, and who has held it since a day', { ended_since: before })
      await end('the gift ended', account)
      await end('the gift ended again', account)
      await end('a gift ended for an account nobody has', t.uuid())
      await holders('who holds it, after')
      await holders('who holds it, and who has held it since a day, after', { ended_since: before })
      await holders('who holds it, and who has held it since a day, read whole', { ended_since: before, limit: 200 })
      await holders('who holds it, and who has held it since a moment not yet reached', { ended_since: inDays(1) })
      await give('given until a moment past', { account_uuid: account, ends_at: before })
      await holders('who holds it, and who has held it since a day, given until a moment past', { ended_since: before })

      const offered = t.address('offered')
      await offers('the offers of it, before')
      await give('given to an address no account has verified', { email: offered })
      await give('given again to that address, until a day', { email: offered, ends_at: inDays(30) })
      await offers('the offers of it')
      await t.call('the offers of the other', 'GET', `/entitlements/${another}/offers`, { query: q })
      await holders('who holds it, while it is offered')
      await withdraw('the offer withdrawn', offered)
      await withdraw('the offer withdrawn again', offered)

      const joining = t.address('joining')
      const joiner = { as: 'joiner' }
      await give('given to an address someone will sign up with', { email: joining })
      const seen = await t.mailbox.seen(joining)
      const password = randomBytes(12).toString('hex')
      await t.call('someone signs up with the address', 'POST', '/auth/register', { ...joiner, body: { email: joining, password } })
      const link = new URL(await t.mailbox.mailed(joining, VERIFY, { seen }))
      await t.call('they confirm the address', 'GET', '/auth/verify', { ...joiner, query: { token: link.searchParams.get('verify') } })
      const signed = await t.call('they sign in', 'POST', '/auth/login', { ...joiner, body: { username: joining, password } })
      await t.call('what they hold', 'GET', '/entitlements/me', joiner)
      await holders('who holds it, once they signed up')
      await offers('the offers of it, once they signed up')
      await end('their gift ended', signed.body?.account?.uuid)
      await t.call('what they hold, their gift ended', 'GET', '/entitlements/me', joiner)
      await holders('who holds it, asked by someone who can’t read it', {}, 'joiner')
    } finally {
      await t.call('the delete', 'DELETE', `/entities/${note}`)
      await t.call('the other’s delete', 'DELETE', `/entities/${another}`)
    }
  },
}
