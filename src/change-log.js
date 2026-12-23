/**
 * What was done to the site's entries, and by whom: its change log. No React.
 *
 * The engine writes it as entries are made, edited, deleted, made drafts and shown again, and as
 * they are given and the gifts ended. Someone reads the changes to the types they administer, once
 * they confirm who they are (`useElevation`).
 */
import { CHANGE_LOG, PARAM } from './engine.js'
import { readingClient } from './client.js'
import { endOf, startOf } from './moments.js'
import { readConfirmed } from './paged.js'
import { withTypeName } from './types.js'

/**
 * A page of the change log, newest first.
 *
 * ```js
 * const { status, changes, next } = await listChanges({ schema: '@/level', since: '2027-01-01' })
 * ```
 *
 * Each change is as the engine sends it: `{ act, at, actor, entry: { uuid, model_name, title },
 * subject, detail }`. `actor` is who did it, and `entry` what it was called then, so a deleted one
 * still reads by its title. `act` is one of:
 *
 * - `created`, `edited` (`detail.sections`, the sections changed), `deleted`, `disabled` for one
 *   made a draft and `enabled` for one shown again;
 * - `gift.given`, to the `subject`, until `detail.ends_at` where it ends, and with
 *   `detail.previous_ends_at` where it changed when it ends (`null` for one that had no end); and
 *   `gift.ended`. For a gift offered to an address nobody has signed up with, `subject` is `null` and
 *   `detail.email` names it;
 * - `subscription.ended`, whose `subject` held it.
 *
 * The acts grow, so word those you know and have a sentence for the rest.
 *
 * @param {{ schema?: string, uuid?: string, since?: string|Date, until?: string|Date, all?: boolean,
 *   after?: number|string, limit?: number, signal?: AbortSignal }} [options] - `schema`: only one type's; `uuid`: only
 *   one entry's; `since` and `until`: the first day and the last, each `'2027-01-01'` or a `Date`, or a moment as ISO
 *   text; `all`: every page; `after`: a page's `next`; `limit`: how many a page holds, 50 by default, at most 200
 * @returns {Promise<{ status: 'ready'|'forbidden'|'absent', changes: object[], next: number|string|null }>}
 *   `forbidden` for a viewer who hasn't confirmed who they are, which reading it needs. Confirmed,
 *   someone who administers no type reads an empty list
 */
export async function listChanges(options) {
  const { schema, uuid, since, until, all, after, limit, signal } = withTypeName(options, 'listChanges')
  const query = {
    [PARAM.type]: schema,
    [CHANGE_LOG.entry]: uuid,
    [CHANGE_LOG.since]: startOf(since, "listChanges's since"),
    [CHANGE_LOG.until]: endOf(until, "listChanges's until"),
  }
  const client = readingClient()
  if (!client) return { status: 'absent', changes: [], next: null }
  const { status, rows, next } = await readConfirmed(client, CHANGE_LOG.route, { rows: CHANGE_LOG.rows, query, all, after, limit, signal })
  return { status, changes: rows, next }
}
