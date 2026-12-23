/** What was done to the site's entries, and the payments its store took, in a component. */
import { CHANGE_LOG, PAYMENTS } from '../engine.js'
import { cacheKey } from '../cache.js'
import { listChanges } from '../change-log.js'
import { endOf, startOf } from '../moments.js'
import { listPayments } from '../store-payments.js'
import { withTypeName } from '../types.js'
import { laterPage, stateOf, useMorePages, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * A log in a component: its first page read under a key that names its days as moments, so a `Date`
 * made on each render asks nothing new, and the pages after it.
 *
 * @param {object|null} options - the hook's
 * @param {{ caller: string, route: string, rows: string, list: Function, spec: object }} how
 */
function useLog(options, { caller, route, rows, list, spec }) {
  let asked = null
  let refused = null
  try {
    if (options) {
      const { schema, uuid, since, until, all, limit } = withTypeName(options, caller)
      asked = { schema, uuid, since: startOf(since, `${caller}'s since`), until: endOf(until, `${caller}'s until`), all, limit }
    }
  } catch (error) {
    refused = error
  }
  const read = useRead({
    keyOf: (client) => (asked ? cacheKey(client, route, asked) : null),
    run: () => list(asked),
    spec,
    afresh: true,
  })
  const state = stateOf(read, refused, Boolean(options), { [rows]: NONE, next: null })
  const pages = useMorePages({
    first: state.status === 'ready' ? state[rows] : null,
    next: state.next,
    page: async (after) => laterPage(await list({ ...asked, after }), rows),
  })
  return {
    ...state,
    [rows]: pages.rows ?? NONE,
    next: pages.next,
    more: pages.more,
    loadingMore: pages.loadingMore,
    moreError: pages.moreError,
  }
}

/**
 * Who changed what (`listChanges`), newest first, for whoever administers a type: an entry made,
 * edited, deleted or made a draft, one given to someone, and a gift ended.
 *
 * ```jsx
 * const { available } = useElevation()
 * const { status, changes, next, more } = useChanges({ schema: '@/level', since: '2027-01-01' })
 * if (status === 'forbidden') return available ? <ConfirmItIsYou /> : null
 * changes.map((c) => <li key={`${c.at} ${c.act} ${c.entry.uuid}`}>{c.actor?.handle} {words[c.act]} {c.entry.title}</li>)
 * ```
 *
 * With no options it reads every type's the viewer administers; `null` asks nothing. `changes` grows
 * a page at a time with `more()`, while `next` says there is another, or `all: true` reads them all.
 * A component that comes to show it reads it again, and shows what was read before until then.
 *
 * `status` is `forbidden` until the viewer confirms who they are (`useElevation`), and the list is
 * read by itself once they do.
 *
 * @param {{ schema?: string, uuid?: string, since?: string|Date, until?: string|Date, all?: boolean, limit?: number } | null} [options] -
 *   as `listChanges` takes them: `uuid` for one entry's, `since` and `until` the first day and the last
 */
export function useChanges(options = {}) {
  return useLog(options, { caller: 'useChanges', route: CHANGE_LOG.route, rows: 'changes', list: listChanges, spec: { changeLog: true } })
}

/**
 * The payments the site's store took (`listPayments`), newest first, for the site's owner and the
 * team its blueprint gives them to: a treasurer's list.
 *
 * ```jsx
 * const { status, payments, next, more } = usePayments({ since: '2027-01-01' })
 * payments.map((p) => <li key={`${p.paid_at} ${p.person?.uuid}`}>{p.person?.handle} {p.amount} {p.currency}</li>)
 * ```
 *
 * It answers as `useChanges` does: `forbidden` until the viewer confirms who they are, a page at a
 * time with `more()` or every one with `all: true`, and read again as a component comes to show it.
 *
 * @param {{ schema?: string, since?: string|Date, until?: string|Date, all?: boolean, limit?: number } | null} [options] -
 *   as `listPayments` takes them: `since` and `until` the first day and the last
 */
export function usePayments(options = {}) {
  return useLog(options, { caller: 'usePayments', route: PAYMENTS.route, rows: 'payments', list: listPayments, spec: { payments: true } })
}
