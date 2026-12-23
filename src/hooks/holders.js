/** Who holds an entry, in a component, with the gifts of it: given, ended, and offered to an address nobody has signed up with. */
import { HOLDERS } from '../engine.js'
import { cacheKey } from '../cache.js'
import { endGift, entriesOf, giveGift, listGiftOffers, listHolders, uuidOf, withdrawGiftOffer } from '../holders.js'
import { startOf } from '../moments.js'
import { withTypeName } from '../types.js'
import { UniwebError } from '../errors.js'
import { useWork } from './action.js'
import { laterPage, stateOf, useMorePages, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * What a hook was given to read: its type named in full, the entries, and the day as a moment, or
 * the refusal it renders as its error.
 */
function targetOf(target, caller) {
  const none = { wanted: false, refused: null, schema: null, uuids: NONE, several: false, since: undefined }
  if (!target?.schema || !(target.uuid || target.entries)) return none
  try {
    const named = withTypeName(target, caller)
    return { ...none, wanted: true, ...entriesOf(named, caller), since: startOf(named.endedSince, `${caller}'s endedSince`) }
  } catch (refused) {
    return { ...none, wanted: true, refused }
  }
}

/**
 * The entry an action is on: the one named, or the only one the hook reads. Where it reads several,
 * the one a row of theirs is about; a row from another list names a person, never an entry.
 */
function entryFor(uuids, named, row, caller) {
  const own = row?.[HOLDERS.entry]?.uuid
  const uuid = uuidOf(named) ?? (uuids.length === 1 ? uuids[0] : uuids.includes(own) ? own : null)
  if (!uuid) throw UniwebError.invalid('Which Entry', `${caller} ${uuids.length ? 'reads several entries' : 'reads no entry'}: name the one, as { entry }`)
  return uuid
}

/**
 * Who holds an entry (`listHolders`), for whoever administers it, and `give(to, options)` and
 * `end(holder)` over it: an instructor's roster, a club's members, a seller's buyers.
 *
 * ```jsx
 * const { status, holders, next, more, give, end } = useHolders({ schema: '@/course', uuid: course.uuid })
 * if (status === 'forbidden') return null
 * holders.map((h) => <li key={h.account?.uuid}>{h.account?.handle} <button onClick={() => end(h)}>End</button></li>)
 * {next != null && <button disabled={loadingMore} onClick={more}>More</button>}
 * <GiveForm onGive={(who, until) => give(who, { until })} />
 * ```
 *
 * It takes `listHolders`' options: `all: true` reads every holder, `endedSince` lists too whoever has
 * stopped holding it since a day, and `entries` reads several entries of the type, each whole, for a
 * page that shows a club's levels or an instructor's courses together. Each holder's `entry` says
 * which they hold, and `entries` says each one's own `status` and `counts`.
 *
 * Without `all`, `holders` grows a page at a time with `more()`, while `next` says there is another;
 * `loadingMore` is true while it reads, and `moreError` holds a page that failed.
 *
 * `give(to, { until })` gives the entry to someone, for good or until a day, or changes when a
 * holder's gift ends (`giveGift`), and `end(holder)` ends what they were given (`endGift`). Where the
 * hook reads several entries, `give` names the one, `{ entry }`, and a holder's own row says it.
 * After each, the list is read again. `working` is true while one is out, and `actionError` holds the
 * last refusal.
 *
 * Other people buy it and leave meanwhile, so a component that comes to show the list reads it again,
 * and shows what was read before until then, with `refreshing: true`.
 *
 * `status` is `forbidden` for a viewer who may not see who holds it: one who doesn't administer the
 * entry, or whose team does and who hasn't confirmed who they are, where `useElevation()` says
 * `available`.
 *
 * @param {{ schema: string, uuid?: string, entries?: Array<string|object>, endedSince?: string|Date, all?: boolean, limit?: number } | null} target -
 *   `limit`: how many a page holds
 */
export function useHolders(target) {
  const { wanted, refused, schema, uuids, several, since } = targetOf(target, 'useHolders')
  const { all, limit } = target ?? {}
  const about = several ? { schema, entries: uuids } : { schema, uuid: uuids[0] }
  const read = useRead({
    keyOf: (client) => (wanted && !refused ? cacheKey(client, HOLDERS.one(uuids.join(' ')), { schema, several, since, all, limit }) : null),
    run: () => listHolders({ ...about, endedSince: since, all, limit }),
    spec: { schema, uuid: several ? undefined : uuids[0], holders: uuids },
    afresh: true,
  })
  const state = stateOf(read, refused, wanted, { holders: NONE, counts: null, next: null, entries: NONE })

  // The pages after the first, kept until the first is read again.
  const pages = useMorePages({
    first: state.status === 'ready' ? state.holders : null,
    next: state.next,
    page: async (after) => laterPage(await listHolders({ ...about, endedSince: since, limit, after }), 'holders'),
  })
  const { act, working, actionError } = useWork()
  return {
    ...state,
    entries: state.entries ?? NONE,
    holders: pages.rows ?? NONE,
    next: pages.next,
    more: pages.more,
    loadingMore: pages.loadingMore,
    moreError: pages.moreError,
    give: (to, { until, entry } = {}) => act(async () => giveGift({ schema, uuid: entryFor(uuids, entry, to, 'useHolders'), to, until })),
    end: (holder, { entry } = {}) => act(async () => endGift({ schema, uuid: entryFor(uuids, entry, holder, 'useHolders'), account: holder })),
    working,
    actionError,
  }
}

/**
 * The gifts of an entry waiting for someone to sign up with the address they were given to
 * (`listGiftOffers`), and `withdraw(offer)`, which takes one back.
 *
 * ```jsx
 * const { offers, withdraw } = useGiftOffers({ schema: '@/level', entries: levels })
 * offers.map((o) => <li key={`${o.entry.uuid} ${o.email}`}>{o.email} <button onClick={() => withdraw(o)}>Take back</button></li>)
 * ```
 *
 * One is given with `useHolders`' `give`, or `giveGift`, to an address nobody has signed up with. The
 * list is read again after each change made here, and as a component comes to show it, since whoever
 * signs up leaves it. `working` is true while a withdrawal is out, and `actionError` holds the last
 * refusal.
 *
 * @param {{ schema: string, uuid?: string, entries?: Array<string|object> } | null} target - one entry, or several of
 *   the type, uuids or rows that carry one
 */
export function useGiftOffers(target) {
  const { wanted, refused, schema, uuids, several } = targetOf(target, 'useGiftOffers')
  const read = useRead({
    keyOf: (client) => (wanted && !refused ? cacheKey(client, HOLDERS.offers(uuids.join(' ')), { schema }) : null),
    run: () => listGiftOffers({ schema, entries: uuids }),
    spec: { schema, uuid: several ? undefined : uuids[0], holders: uuids },
    afresh: true,
  })
  const { act, working, actionError } = useWork()
  return {
    ...stateOf(read, refused, wanted, { offers: NONE }),
    withdraw: (offer, { entry } = {}) => act(async () => withdrawGiftOffer({ schema, uuid: entryFor(uuids, entry, offer, 'useGiftOffers'), email: offer?.[HOLDERS.email] })),
    working,
    actionError,
  }
}
