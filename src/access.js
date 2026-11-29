/**
 * Access to one entry, given to people and taken back. No React.
 *
 * The engine calls each of these a grant: `read`, `edit` or `admin` on the entry, held by one
 * person, and what a site calls it is its own: shared with, enrolled, course staff. An entry the
 * viewer reaches this way lists with `via: 'grant'`. Whoever administers the entry gives it: its
 * owner, someone given `admin`, or a team that reaches it, once its member confirms who they are.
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
function accountOf(person, caller) {
  const id = Number.isInteger(person) ? person : person?.[GRANTS.account]
  if (Number.isInteger(id)) return id
  throw UniwebError.invalid('No Person', `${caller}: a person by account id, a number or a candidate or grant carrying account_id; got ${JSON.stringify(person)}`)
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
 * Who has access to an entry: its `owner`, the `grants` given, and the `pending` offers. `ready`
 * for whoever administers the entry, and `forbidden` for a viewer who may read it but not give
 * access to it.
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
 * await grantAccess({ schema: '@/course', uuid, to: grant.account, permission: 'edit' })
 * ```
 *
 * `to` is a person by their account id, a number or anything carrying `account_id`, such as a
 * candidate or a grant's `account`, or by their handle alone, `{ handle }`. The entry's access,
 * kept on the page, is read again.
 *
 * @param {{ schema: string, uuid: string, to: object|number, permission: 'read'|'edit'|'admin', signal?: AbortSignal }} options
 * @returns {Promise<object>} the grant, as the engine answers it
 */
export async function grantAccess(options) {
  const { uuid, signal, query } = entryOf(options, 'grantAccess')
  const { to, permission } = options
  if (!PERMISSIONS.has(permission)) throw UniwebError.invalid('Permission', `grantAccess: permission is 'read', 'edit' or 'admin'; got ${JSON.stringify(permission)}`)
  const client = requireClient()
  // An account id names the account itself; a handle alone is found by the share route.
  const byId = Number.isInteger(to) || Number.isInteger(to?.[GRANTS.account])
  const byHandle = !byId && typeof to?.[GRANTS.handle] === 'string' && to[GRANTS.handle] !== ''
  const answer = byHandle
    ? await send(client, 'POST', GRANTS.share(uuid), { query, signal, body: { [GRANTS.handle]: to[GRANTS.handle], [GRANTS.permission]: permission } })
    : await send(client, 'PUT', GRANTS.one(uuid, accountOf(to, 'grantAccess')), { query, signal, body: { [GRANTS.permission]: permission } })
  invalidate(client, (spec) => spec.access === uuid)
  return answer
}

/**
 * Take back what a person was given on an entry: `from` is a grant, or the person by account id.
 *
 * @param {{ schema: string, uuid: string, from: object|number, signal?: AbortSignal }} options
 */
export async function revokeAccess(options) {
  const { uuid, signal, query } = entryOf(options, 'revokeAccess')
  const client = requireClient()
  await send(client, 'DELETE', GRANTS.one(uuid, accountOf(options.from, 'revokeAccess')), { query, signal })
  invalidate(client, (spec) => spec.access === uuid)
}

/**
 * Give up what the viewer was given on an entry. It reads as `absent` to them after, unless they
 * reach it another way, and their reads of it, and of its type's lists, are read again. An owner
 * has nothing to give up: a `rule` refusal, `reason: 'owner_cannot_leave'`.
 *
 * @param {{ schema: string, uuid: string, signal?: AbortSignal }} options
 */
export async function leaveAccess(options) {
  const { schema, uuid, signal, query } = entryOf(options, 'leaveAccess')
  const client = requireClient()
  await send(client, 'DELETE', GRANTS.mine(uuid), { query, signal })
  invalidate(client, (spec) => spec.uuid === uuid || spec.access === uuid || (spec.list === true && spec.schema === schema))
}
