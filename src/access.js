/**
 * Access to one entry, given to people and taken back. No React.
 *
 * The engine calls each of these a grant: `read`, `edit` or `admin` on the entry, held by one
 * person, and what a site calls it is its own: shared with, enrolled, course staff. An entry the
 * viewer reaches this way lists with `via: 'grant'`. Whoever administers the entry gives it: its
 * owner, someone given `admin`, or a team that reaches it, once its member confirms who they are.
 * Given to an address no account holds, it is an offer mailed there, pending until claimed.
 */
import { GRANTS, PARAM } from './engine.js'
import { readingClient, requireClient, send } from './client.js'
import { invalidate } from './cache.js'
import { withTypeName } from './types.js'
import { UniwebError } from './errors.js'

const PERMISSIONS = new Set(['read', 'edit', 'admin'])

function entryOf(options, caller) {
  const { schema, uuid, signal } = withTypeName(options, caller)
  if (!uuid) throw UniwebError.invalid('No Entry', `${caller} needs the uuid of an entry`)
  if (!schema) throw UniwebError.invalid('No Type', `${caller} needs a schema, the entry's type`)
  return { schema, uuid, signal, query: { [PARAM.type]: schema } }
}

/** A person as a grant's route takes them: by account id, from a number or anything carrying `account_id`. */
function accountOf(person, caller, others = '') {
  const id = Number.isInteger(person) ? person : person?.[GRANTS.account]
  if (Number.isInteger(id)) return id
  throw UniwebError.invalid('No Person', `${caller}: a person by account id, a number or a candidate or grant carrying account_id${others}; got ${JSON.stringify(person)}`)
}

/** A read of the entry's access, answering `absent` and `forbidden` as states. */
async function readAccess(caller, options, route, shape) {
  const { uuid, signal, query } = entryOf(options, caller)
  const client = readingClient()
  if (!client) return { status: 'absent', ...shape(null) }
  try {
    return { status: 'ready', ...shape(await send(client, 'GET', route(uuid), { query, signal })) }
  } catch (error) {
    if (error.kind === 'absent' || error.kind === 'auth') return { status: 'absent', ...shape(null) }
    if (error.kind === 'forbidden') return { status: 'forbidden', ...shape(null) }
    throw error
  }
}

/**
 * Who has access to an entry: its `owner`, the `grants` given, and the `pending` offers, each mailed
 * to an address no account held when it was given (`email`, `permission`), until someone claims it
 * or it is withdrawn (`revokeAccess`). `ready` for whoever administers the entry, and `forbidden`
 * for a viewer who may read it but not give access to it.
 *
 * @param {{ schema: string, uuid: string, signal?: AbortSignal }} options
 * @returns {Promise<{ status: 'ready'|'absent'|'forbidden', owner: object|null, grants: object[], pending: object[] }>}
 */
export function listAccess(options) {
  return readAccess('listAccess', options, GRANTS.access, (body) => ({
    owner: body?.[GRANTS.owner] ?? null,
    grants: Array.isArray(body?.[GRANTS.grants]) ? body[GRANTS.grants] : [],
    pending: Array.isArray(body?.[GRANTS.pending]) ? body[GRANTS.pending] : [],
  }))
}

/**
 * The people an entry may be shared with, as the engine lists them, each carrying its
 * `account_id`, which `grantAccess` takes.
 *
 * @param {{ schema: string, uuid: string, signal?: AbortSignal }} options
 * @returns {Promise<{ status: 'ready'|'absent'|'forbidden', candidates: object[] }>}
 */
export function listAccessCandidates(options) {
  return readAccess('listAccessCandidates', options, GRANTS.candidates, (body) => ({ candidates: Array.isArray(body) ? body : [] }))
}

/**
 * Give a person access to an entry, or change what they hold.
 *
 * ```js
 * await grantAccess({ schema: '@/course', uuid, to: { handle: 'ada' }, permission: 'read' })
 * await grantAccess({ schema: '@/course', uuid, to: { email: 'ada@example.com' }, permission: 'read' })
 * await grantAccess({ schema: '@/course', uuid, to: grant.account, permission: 'edit' })
 * ```
 *
 * `to` is a person by their account id, a number or anything carrying `account_id`, such as a
 * candidate or a grant's `account`; by their handle, `{ handle }`; or by an address, `{ email }`,
 * which reaches the account that has verified it here. The answer is the engine's, its `outcome`
 * saying what happened:
 *
 * - `'grant'`: the person holds it now.
 * - `'offer'`: the entry is no organization's and the address reached no account, so the engine
 *   mailed it an offer instead (`offer`, with its `email` and `permission`), listed among
 *   `listAccess`'s `pending`. Someone signed in claims it from the link, whatever their own address
 *   (`claimOffer`, `useMailedLink`'s `offer` step); `revokeAccess` withdraws it.
 *
 * An organization's entry goes only to its members, and what a member creates on a site's engine
 * lands in its organization. There an address no account has verified is refused, `forbidden` with
 * `reason: 'email_reaches_no_account'` (`ACCESS_REASON.emailReachesNoAccount`), the same for a
 * member who hasn't verified theirs as for an address with no account, while a member's handle
 * still reaches them. Someone outside the organization, by the address they verified or by their
 * handle, is refused as well, a `rule` refusal with `reason: 'not_an_org_member'`
 * (`ACCESS_REASON.notAnOrgMember`), its `extensions.unit` the organization they would have to join
 * first. The entry's access, kept on the page, is read again.
 *
 * @param {{ schema: string, uuid: string, to: object|number, permission: 'read'|'edit'|'admin', signal?: AbortSignal }} options
 * @returns {Promise<object>} the engine's answer: `{ outcome: 'grant', account_id, permission, … }`,
 *   `{ outcome: 'offer', offer }`, or a grant changed by account id
 */
export async function grantAccess(options) {
  const { uuid, signal, query } = entryOf(options, 'grantAccess')
  const { to, permission } = options
  if (!PERMISSIONS.has(permission)) throw UniwebError.invalid('Permission', `grantAccess: permission is 'read', 'edit' or 'admin'; got ${JSON.stringify(permission)}`)
  const client = requireClient()
  // An account id names the account itself; a handle or an address is found by the share route.
  const byId = Number.isInteger(to) || Number.isInteger(to?.[GRANTS.account])
  const found = byId ? null : [GRANTS.handle, GRANTS.email].find((key) => typeof to?.[key] === 'string' && to[key].trim() !== '')
  const answer = found
    ? await send(client, 'POST', GRANTS.share(uuid), { query, signal, body: { [found]: to[found], [GRANTS.permission]: permission } })
    : await send(client, 'PUT', GRANTS.one(uuid, accountOf(to, 'grantAccess', ', or { handle } or { email }')), { query, signal, body: { [GRANTS.permission]: permission } })
  invalidate(client, (spec) => spec.access === uuid)
  return answer
}

/** An offer still pending, as `listAccess` lists it, or as a share by address answered it. */
const isOffer = (row) => row?.[GRANTS.offerKind] === GRANTS.entryOffer && Number.isInteger(row?.[GRANTS.offerId])

/**
 * Take back what a person was given on an entry: `from` is a grant, the person by account id, or
 * an offer still pending, one of `listAccess`'s `pending`, which is withdrawn, so its link claims
 * nothing. Withdrawing one withdrawn already is no error. One someone claimed since the page read
 * it is refused, a `rule` refusal with `reason: 'offer_claimed'` (`ACCESS_REASON.offerClaimed`):
 * whoever claimed it holds a grant, among `listAccess`'s `grants`, taken back like any other. The
 * entry's access, kept on the page, is read again, refused or not.
 *
 * @param {{ schema: string, uuid: string, from: object|number, signal?: AbortSignal }} options
 */
export async function revokeAccess(options) {
  const { uuid, signal, query } = entryOf(options, 'revokeAccess')
  const { from } = options
  const client = requireClient()
  const target = isOffer(from) ? null : accountOf(from, 'revokeAccess', ", or one of listAccess's pending")
  try {
    if (target == null) await send(client, 'DELETE', GRANTS.offer(from[GRANTS.offerId]), { signal })
    else await send(client, 'DELETE', GRANTS.one(uuid, target), { query, signal })
  } finally {
    // A refusal can mean the access changed since it was read, an offer claimed meanwhile.
    invalidate(client, (spec) => spec.access === uuid)
  }
}

/**
 * Give up what the viewer was given on an entry. It reads as `absent` to them after, unless they
 * reach it another way, and their reads of it, and of its type's lists, are read again. An owner
 * has nothing to give up: a `rule` refusal, `reason: 'owner_cannot_leave'`
 * (`ACCESS_REASON.ownerCannotLeave`).
 *
 * @param {{ schema: string, uuid: string, signal?: AbortSignal }} options
 */
export async function leaveAccess(options) {
  const { schema, uuid, signal, query } = entryOf(options, 'leaveAccess')
  const client = requireClient()
  await send(client, 'DELETE', GRANTS.mine(uuid), { query, signal })
  invalidate(client, (spec) => spec.uuid === uuid || spec.access === uuid || (spec.list === true && spec.schema === schema))
}
