/**
 * The payments the site's store took. No React.
 *
 * The site's owner reads every payment, and a member those for the types whose payments the
 * blueprint gives a team of theirs (`access: { '@/course': { payments: [treasurer] } }`), once they
 * confirm who they are (`useElevation`). Administering a type's entries doesn't include its payments.
 */
import { PARAM, PAYMENTS } from './engine.js'
import { readingClient } from './client.js'
import { endOf, startOf } from './moments.js'
import { readConfirmed } from './paged.js'
import { withTypeName } from './types.js'

/**
 * A page of the payments the store took, newest first.
 *
 * ```js
 * const { status, payments, next } = await listPayments({ since: '2027-01-01', all: true })
 * ```
 *
 * Each payment is as the engine sends it: `{ kind, paid_at, amount, currency, person, records: [{
 * uuid, model, title }], refund }`. `kind` is `purchase` for one bought outright, and `first` or
 * `renewal` for a subscription; `amount` is in the currency's smallest unit, `4900` for 49.00 in one
 * of two decimals, and `currency` its code in lower case; `person` who paid, `null` once their
 * account is gone; `records` the entries it paid for; and `refund`, where some of it was given back,
 * `{ at, amount }`.
 *
 * @param {{ schema?: string, since?: string|Date, until?: string|Date, all?: boolean, after?: number|string,
 *   limit?: number, signal?: AbortSignal }} [options] - `schema`: only those for one type's entries; `since` and
 *   `until`: the first day and the last, each `'2027-01-01'` or a `Date`, or a moment as ISO text; `all`: every page;
 *   `after`: a page's `next`; `limit`: how many a page holds, 50 by default, at most 200
 * @returns {Promise<{ status: 'ready'|'forbidden'|'absent', payments: object[], next: number|string|null }>}
 *   `forbidden` for a viewer who hasn't confirmed who they are, which reading them needs. Confirmed,
 *   someone nobody gave them to reads an empty list
 */
export async function listPayments(options) {
  const { schema, since, until, all, after, limit, signal } = withTypeName(options, 'listPayments')
  const query = {
    [PARAM.type]: schema,
    [PAYMENTS.since]: startOf(since, "listPayments's since"),
    [PAYMENTS.until]: endOf(until, "listPayments's until"),
  }
  const client = readingClient()
  if (!client) return { status: 'absent', payments: [], next: null }
  const { status, rows, next } = await readConfirmed(client, PAYMENTS.route, { rows: PAYMENTS.rows, query, all, after, limit, signal })
  return { status, payments: rows, next }
}
