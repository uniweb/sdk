/**
 * Who holds an entry, having bought it or been given it: read, given to someone, the gift ended,
 * the gifts offered to an address nobody has signed up with, and a message to everyone who holds
 * it. No React.
 *
 * To hold an entry is to be able to read it: a course a learner bought, a membership a club gave.
 * Whoever administers the entry does all of this: its owner, someone given `admin` on it, or a team
 * that administers its type, once its member confirms who they are (`useElevation`).
 */
import { HOLDERS, PARAM } from './engine.js'
import { readingClient, requireClient, send } from './client.js'
import { invalidate } from './cache.js'
import { lastSecondOf, startOf } from './moments.js'
import { readPaged } from './paged.js'
import { accountUuidOf, typedPerson } from './people.js'
import { withTypeName } from './types.js'
import { UniwebError } from './errors.js'

/** How many entries are read at once, where a call names several. */
const AT_ONCE = 6

/** An entry's uuid, from the uuid or from a row that carries it. */
export const uuidOf = (entry) => (typeof entry === 'string' ? entry : (entry?.uuid ?? null))

/** The uuids of a call's `entries`, each once. */
function uuidsOf(entries, caller) {
  const uuids = Array.isArray(entries) ? entries.map(uuidOf) : [null]
  const wrong = uuids.findIndex((uuid) => !uuid)
  if (wrong !== -1) {
    throw UniwebError.invalid('No Entries', `${caller}: entries is a list of entries, each its uuid or a row carrying it; got ${JSON.stringify(Array.isArray(entries) ? entries[wrong] : entries)}`)
  }
  return [...new Set(uuids)]
}

/**
 * The entries a call is about: the one its `uuid` names, or the `several` of its `entries`.
 *
 * @param {object} options - its type named in full already
 * @param {string} caller
 * @returns {{ schema: string, uuids: string[], several: boolean }}
 */
export function entriesOf({ schema, uuid, entries } = {}, caller) {
  if (!schema) throw UniwebError.invalid('No Type', `${caller} needs a schema, the entry's type`)
  if (entries != null) return { schema, uuids: uuidsOf(entries, caller), several: true }
  if (!uuid) throw UniwebError.invalid('No Entry', `${caller} needs the uuid of an entry, or several of a type as entries`)
  return { schema, uuids: [uuid], several: false }
}

/** The one entry an action is about, and the query that names its type. */
function entryOf(options, caller) {
  const { schema, uuid, signal } = withTypeName(options, caller)
  if (!schema) throw UniwebError.invalid('No Type', `${caller} needs a schema, the entry's type`)
  if (!uuid) throw UniwebError.invalid('No Entry', `${caller} needs the uuid of an entry`)
  return { schema, uuid, signal, query: { [PARAM.type]: schema } }
}

/** The work for each of a list, a few at a time, answered in the list's order. */
async function forEach(list, work) {
  const answers = new Array(list.length)
  let at = 0
  const next = async () => {
    while (at < list.length) {
      const mine = at++
      answers[mine] = await work(list[mine])
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, next))
  } finally {
    // One that failed fails them all, so the rest aren't asked.
    at = list.length
  }
  return answers
}

/** A row about an entry, saying which: the engine's row, with `entry` as the engine names one elsewhere. */
const about = (row, schema, uuid) => (row ? { [HOLDERS.entry]: { uuid, model_name: schema }, ...row } : null)

/** A refusal a read answers with a state: `forbidden`, or `absent` for no entry there and nobody signed in. */
function stateOfRefusal(error) {
  if (error.kind === 'forbidden') return 'forbidden'
  if (error.kind === 'absent' || error.kind === 'auth') return 'absent'
  throw error
}

/** The state of several reads: `ready` where any could be read, or none was asked for. */
function stateOfAll(reads) {
  if (!reads.length || reads.some((read) => read.status === 'ready')) return 'ready'
  return reads.some((read) => read.status === 'forbidden') ? 'forbidden' : 'absent'
}

/** Several entries' counts added up, or `null` where none is known. */
function addedUp(reads) {
  const known = reads.map((read) => read.counts).filter(Boolean)
  if (!known.length) return null
  const total = {}
  for (const counts of known) for (const [name, n] of Object.entries(counts)) total[name] = (total[name] ?? 0) + n
  return total
}

/**
 * Who holds an entry, as an instructor's roster or a club's list of members reads it, a page at a
 * time, oldest account first.
 *
 * ```js
 * const { status, holders, counts } = await listHolders({ schema: '@/course', uuid, all: true })
 * const club = await listHolders({ schema: '@/level', entries: levels, endedSince: '2027-01-01' })
 * ```
 *
 * Each holder is as the engine lists them, with the `entry` they hold (`{ uuid, model_name }`):
 *
 * - `account`, `{ account_id, uuid, handle, brief }`, `null` for one that no longer exists, and
 *   `email`, the address they verified, or `null`;
 * - `sources`, how they came to hold it: `purchase`, `subscription`, or `comp`, a gift; and `since`;
 * - `ends_at`, only where it ends by itself: a gift until a day, a subscription cancelled;
 * - `subscription`, only where they hold it by one: `{ status, renews_at }`, `past_due` while a
 *   payment that failed is tried again.
 *
 * `counts` is `{ active, dated }`: how many hold it, and for how many of them it ends.
 *
 * - **`endedSince`**, a day, lists too whoever has stopped holding it since then: their `sources` is
 *   empty, and `ended_at` says when it ended.
 * - **`all: true`** reads every page. Without it, `next` reads the page after, `after: next`, and is
 *   `null` on the last.
 * - **`entries`** reads several of the type, each whole, in one call: a club's levels, an
 *   instructor's courses. `holders` is every holding of them, so someone who holds two is listed
 *   twice, `counts` adds them up, and `entries` says of each its `{ uuid, status, counts }`. The
 *   answer is `ready` when any of them could be read.
 *
 * `forbidden` is for a viewer who may read the entry and not administer it, a buyer among them, and
 * for one whose team administers it until they confirm who they are.
 *
 * @param {{ schema: string, uuid?: string, entries?: Array<string|object>, endedSince?: string|Date, all?: boolean,
 *   after?: number|string, limit?: number, signal?: AbortSignal }} options - `entries`: uuids, or rows that carry
 *   one; `endedSince`: a day, `'2027-01-01'` or a `Date`, or a moment as ISO text; `limit`: how many a page holds,
 *   50 by default, at most 200
 * @returns {Promise<{ status: 'ready'|'forbidden'|'absent', holders: object[], counts: object|null,
 *   next: number|string|null, entries?: Array<{ uuid: string, status: string, counts: object|null }> }>}
 */
export async function listHolders(options) {
  const named = withTypeName(options, 'listHolders')
  const { schema, uuids, several } = entriesOf(named, 'listHolders')
  const { all, after, limit, signal } = named
  if (several && after != null) throw UniwebError.invalid('No Such Page', 'listHolders: after reads the page after of one entry, by its uuid; several, as entries, are read whole')
  const query = { [PARAM.type]: schema, [HOLDERS.endedSince]: startOf(named.endedSince, "listHolders's endedSince") }
  const client = readingClient()
  const read = async (uuid, how) => {
    if (!client) return { status: 'absent', holders: [], counts: null, next: null }
    try {
      const { rows, next, body } = await readPaged(client, HOLDERS.one(uuid), { rows: HOLDERS.rows, query, signal, ...how })
      return { status: 'ready', holders: rows.map((row) => about(row, schema, uuid)), counts: body?.[HOLDERS.counts] ?? null, next }
    } catch (error) {
      return { status: stateOfRefusal(error), holders: [], counts: null, next: null }
    }
  }
  if (!several) return read(uuids[0], { all, after, limit })
  const reads = await forEach(uuids, (uuid) => read(uuid, { all: true, limit }))
  return {
    status: client ? stateOfAll(reads) : 'absent',
    holders: reads.flatMap((one) => one.holders),
    counts: addedUp(reads),
    next: null,
    entries: reads.map((one, i) => ({ uuid: uuids[i], status: one.status, counts: one.counts })),
  }
}

/** Whether a person, as a gift's route was sent them or as it answered them, is the viewer. */
function isViewer(client, person) {
  const me = client.session.viewer?.account
  if (!me) return false
  if (person[HOLDERS.accountUuid]) return person[HOLDERS.accountUuid] === me.uuid
  const same = (key) => person[key] && String(person[key]).toLowerCase() === String(me[key] ?? '').toLowerCase()
  return Boolean(same(HOLDERS.handle) || same(HOLDERS.email))
}

/**
 * After a gift changed: who holds the entry and the gifts offered of it are read again, and what
 * the viewer holds and may buy where the gift is theirs.
 */
function giftChanged(client, uuid, person) {
  const mine = person !== null && isViewer(client, person)
  invalidate(client, (spec) => spec.holders?.includes(uuid) || (mine && (spec.entitlements === true || spec.store === true)))
}

/** A person as a gift's route takes them: by their account's uuid, their handle or their address. */
function personOf(to, caller) {
  const uuid = accountUuidOf(to)
  if (uuid) return { [HOLDERS.accountUuid]: uuid }
  if (typeof to === 'string') {
    const typed = typedPerson(to)
    if (typed) return typed
  }
  const key = [HOLDERS.handle, HOLDERS.email].find((name) => typeof to?.[name] === 'string' && to[name].trim() !== '')
  if (key) return { [key]: to[key].trim() }
  throw UniwebError.invalid('No Person', `${caller}: a person by what someone typed, an address or a handle, by { email } or { handle }, or by a row that carries their account; got ${JSON.stringify(to)}`)
}

/**
 * Give someone an entry to hold, for good or until a day: a course to a colleague, a membership to
 * someone who paid by cheque. Given again, it ends when this says, whatever was said before: one
 * given for good, then until a day, ends that day. Where a list of people is brought in, leave out
 * those `listHolders` shows holding it with no `ends_at`.
 *
 * ```js
 * await giveGift({ schema: '@/level', uuid, to: 'ada@example.com', until: '2027-12-31' })
 * ```
 *
 * `to` is what a person typed, an address or a handle; `{ email }` or `{ handle }`; or anything that
 * carries their account, such as one of `listHolders`' holders. `until` is the last day they hold
 * it, and leaving it out, or an empty date field, gives it for good. A day already past ends what
 * they were given.
 *
 * An address nobody has signed up with holds nothing yet, so the gift waits as an offer, `offered`,
 * and whoever signs up with the address holds the entry from then (`listGiftOffers`). The engine
 * mails nobody about a gift: tell them yourself.
 *
 * @param {{ schema: string, uuid: string, to: string|object, until?: string|Date|null, signal?: AbortSignal }} options -
 *   `until`: a day, `'2027-12-31'` or a `Date`, or a moment as ISO text
 * @returns {Promise<{ holder: object|null, offered: object|null, counts: object|null }>} `holder`: who
 *   holds it now, as `listHolders` lists them; `offered`: `{ entry, email, offered_at, ends_at }`,
 *   for an address nobody has signed up with
 * @throws {UniwebError} `absent` for a handle nobody has; `forbidden` for a viewer who doesn't
 *   administer the entry, or hasn't confirmed who they are
 */
export async function giveGift(options) {
  const { schema, uuid, signal, query } = entryOf(options, 'giveGift')
  const person = personOf(options.to, 'giveGift')
  const until = lastSecondOf(options.until, "giveGift's until")
  const client = requireClient()
  const answer = await send(client, 'POST', HOLDERS.give(uuid), { query, signal, body: until ? { ...person, [HOLDERS.endsAt]: until } : person })
  giftChanged(client, uuid, person)
  return {
    holder: about(answer?.[HOLDERS.holder], schema, uuid),
    offered: about(answer?.[HOLDERS.offered], schema, uuid),
    counts: answer?.[HOLDERS.counts] ?? null,
  }
}

/**
 * End what someone was given: they hold the entry no more, unless they bought it too. Ending a gift
 * that has ended changes nothing.
 *
 * @param {{ schema: string, uuid: string, account: string|object, signal?: AbortSignal }} options -
 *   `account`: whose, by their account's uuid or by anything that carries it, such as one of
 *   `listHolders`' holders
 * @returns {Promise<{ holder: object|null, counts: object|null }>} `holder`: how they hold it still, or `null`
 * @throws {UniwebError} `absent` for an account nobody has; `forbidden` for a viewer who doesn't
 *   administer the entry, or hasn't confirmed who they are
 */
export async function endGift(options) {
  const { schema, uuid, signal, query } = entryOf(options, 'endGift')
  const account = accountUuidOf(options.account)
  if (!account) throw UniwebError.invalid('No Person', `endGift: account is a person's account, its uuid or a row that carries it; got ${JSON.stringify(options.account)}`)
  const client = requireClient()
  const answer = await send(client, 'DELETE', HOLDERS.end(uuid, account), { query, signal })
  giftChanged(client, uuid, { [HOLDERS.accountUuid]: account })
  return { holder: about(answer?.[HOLDERS.holder], schema, uuid), counts: answer?.[HOLDERS.counts] ?? null }
}

/**
 * The gifts of an entry waiting for someone to sign up: each `{ entry, email, offered_at, ends_at }`,
 * given to an address nobody has verified here. Whoever signs up with it holds the entry, and the
 * offer leaves the list.
 *
 * @param {{ schema: string, uuid?: string, entries?: Array<string|object>, signal?: AbortSignal }} options - one entry
 *   by its `uuid`, or several of the type as `entries`, uuids or rows that carry one
 * @returns {Promise<{ status: 'ready'|'forbidden'|'absent', offers: object[] }>} `forbidden` and `absent` as
 *   `listHolders` answers them
 */
export async function listGiftOffers(options) {
  const named = withTypeName(options, 'listGiftOffers')
  const { schema, uuids } = entriesOf(named, 'listGiftOffers')
  const client = readingClient()
  if (!client) return { status: 'absent', offers: [] }
  const reads = await forEach(uuids, async (uuid) => {
    try {
      const body = await send(client, 'GET', HOLDERS.offers(uuid), { query: { [PARAM.type]: schema }, signal: named.signal })
      const offers = Array.isArray(body?.[HOLDERS.offerRows]) ? body[HOLDERS.offerRows] : []
      return { status: 'ready', offers: offers.map((row) => about(row, schema, uuid)) }
    } catch (error) {
      return { status: stateOfRefusal(error), offers: [] }
    }
  })
  return { status: stateOfAll(reads), offers: reads.flatMap((one) => one.offers) }
}

/**
 * Take back a gift that waits for someone to sign up: whoever signs up with the address then holds
 * nothing by it.
 *
 * @param {{ schema: string, uuid: string, email: string, signal?: AbortSignal }} options - `email`: the address it was
 *   given to, as `listGiftOffers` lists it
 * @returns {Promise<{ withdrawn: boolean }>} `false` when none was waiting there, such as once someone
 *   signed up with the address, who holds the entry: end their gift (`endGift`)
 */
export async function withdrawGiftOffer(options) {
  const { uuid, signal, query } = entryOf(options, 'withdrawGiftOffer')
  const email = typeof options.email === 'string' ? options.email.trim() : ''
  if (!email) throw UniwebError.invalid('No Address', 'withdrawGiftOffer needs the address the gift was offered to')
  const client = requireClient()
  const answer = await send(client, 'DELETE', HOLDERS.offers(uuid), { query: { ...query, [HOLDERS.email]: email }, signal })
  giftChanged(client, uuid, null)
  return { withdrawn: answer?.[HOLDERS.withdrawn] === true }
}

/**
 * Write to the people who hold an entry, or any of several: a course's learners, a club's members.
 * Each gets it in their inbox (`useNotifications`), where it is `kind: 'holder_message'`, its payload
 * the `subject`, the `body`, the `records` it is about and the `sender_name`, and by email, unless
 * they turned those emails off. Someone who holds two of the entries gets it once, and its sender
 * never does.
 *
 * ```js
 * const { recipients } = await messageHolders({ entries: [course.uuid], subject, body })
 * ```
 *
 * @param {{ entries: Array<string|object>, subject: string, body: string, accounts?: Array<string|object>, signal?: AbortSignal }} options -
 *   `entries`: uuids, or rows that carry one, at most 50; `subject`: at most 200 characters; `body`:
 *   plain text, at most 20,000, its paragraphs apart by a blank line; `accounts`: only these of the
 *   people who hold one, at most 1000, each their account's uuid or a row that carries it, such as
 *   one of `listHolders`' holders. One whose account is gone is left out. Leave `accounts` out to
 *   reach everyone
 * @returns {Promise<object>} the engine's answer: `{ id, recipients, emailed, created_at }`, how many
 *   people it reached, and how many of them by email
 * @throws {UniwebError} `invalid` for `accounts` naming nobody, or someone who holds none of the
 *   entries, and for no subject or no body; `forbidden` for a viewer who doesn't administer every
 *   entry, or hasn't confirmed who they are
 */
export async function messageHolders({ entries, subject, body, accounts, signal } = {}) {
  const records = uuidsOf(entries, 'messageHolders')
  if (!records.length) throw UniwebError.invalid('No Entry', 'messageHolders needs the entries whose holders to write to')
  if (!String(subject ?? '').trim() || !String(body ?? '').trim()) throw UniwebError.invalid('No Message', 'messageHolders needs a subject and a body')
  const message = { [HOLDERS.records]: records, [HOLDERS.subject]: String(subject), [HOLDERS.body]: String(body) }
  if (accounts != null) message[HOLDERS.accounts] = chosenOf(accounts)
  return send(requireClient(), 'POST', HOLDERS.message, { body: message, signal })
}

/**
 * The accounts a message is for, each once, without those that are gone. A choice with nobody left
 * in it is refused: a message that names no account reaches everyone, which an empty choice never
 * means.
 */
function chosenOf(accounts) {
  const people = (Array.isArray(accounts) ? accounts : [accounts]).filter((person) => person?.account !== null)
  const uuids = people.map(accountUuidOf)
  const wrong = uuids.indexOf(null)
  if (wrong !== -1) throw UniwebError.invalid('No Person', `messageHolders: accounts are people's accounts, each its uuid or a row that carries it; got ${JSON.stringify(people[wrong])}`)
  if (!uuids.length) throw UniwebError.invalid('No One', 'messageHolders: accounts names nobody; leave it out to write to everyone who holds an entry')
  return [...new Set(uuids)]
}
