/**
 * A unit's administration, from the solution's own screens: who holds which role at a unit, who
 * reads or edits a type's entries there, and archiving it when its use ends, a course at the end
 * of its term. No React.
 *
 * Each answers only an administrator of the unit whose session is elevated (`useElevation`).
 * Before, and to anyone else, the unit reads as `absent`, the same as one that doesn't exist.
 */
import { PARAM, UNIT_ADMIN } from './engine.js'
import { readingClient, requireClient, send } from './client.js'
import { invalidate } from './cache.js'
import { refreshSession } from './session.js'
import { withTypeName } from './types.js'
import { UniwebError } from './errors.js'

const needsUnit = (unit, name) => {
  if (!unit) throw UniwebError.invalid('No Unit', `${name} needs the unit, its uuid`)
}

/** Whom an entry grant is for: `{ account }`, `{ team }`, or `{ members: true }`, the unit's members. */
function holderOf(to, name) {
  if (to?.account != null) return { account: to.account }
  if (to?.team != null) return { team: to.team }
  if (to?.members === true) return { members: true }
  throw UniwebError.invalid('No Holder', `${name} gives to { account }, { team } or { members: true }`)
}

/**
 * The roles held at a unit, each `{ account, account_id, handle, role }`. One held above the unit
 * reaches it too, and is listed at its own unit.
 *
 * @param {{ unit: string, signal?: AbortSignal }} options
 * @returns {Promise<{ status: 'ready'|'absent', roles: object[] }>}
 */
export async function listUnitRoles({ unit, signal } = {}) {
  needsUnit(unit, 'listUnitRoles')
  const client = readingClient()
  if (!client) return { status: 'absent', roles: [] }
  try {
    const body = await send(client, 'GET', UNIT_ADMIN.roles(unit), { signal })
    return { status: 'ready', roles: Array.isArray(body?.[UNIT_ADMIN.rolesList]) ? body[UNIT_ADMIN.rolesList] : [] }
  } catch (error) {
    if (error.kind === 'absent' || error.kind === 'auth') return { status: 'absent', roles: [] }
    throw error
  }
}

/**
 * Give an account a role at a unit: `content_reader`, `content_editor` or `unit_admin`. Giving one
 * held changes nothing.
 *
 * @param {{ unit: string, account: string, role: 'content_reader'|'content_editor'|'unit_admin' }} options -
 *   `account` by its uuid
 * @throws {UniwebError} `rule` with `reason: 'not_an_org_member'` for a `unit_admin` to someone not
 *   placed in the unit, or another role to someone outside its organization; `forbidden` for one
 *   not the administrator's to give, or a `unit_admin` to someone with no second factor; `absent`
 *   as `listUnitRoles`
 */
export async function grantUnitRole({ unit, account, role } = {}) {
  needsUnit(unit, 'grantUnitRole')
  if (!account || !role) throw UniwebError.invalid('No Role', 'grantUnitRole needs the account, its uuid, and the role')
  const client = requireClient()
  await send(client, 'PUT', UNIT_ADMIN.role(unit, account, role))
  invalidate(client, (spec) => spec.unitRoles === unit)
}

/**
 * Take a role at a unit back. Taking one not held changes nothing.
 *
 * @param {{ unit: string, account: string, role: string }} options
 */
export async function revokeUnitRole({ unit, account, role } = {}) {
  needsUnit(unit, 'revokeUnitRole')
  if (!account || !role) throw UniwebError.invalid('No Role', 'revokeUnitRole needs the account, its uuid, and the role')
  const client = requireClient()
  await send(client, 'DELETE', UNIT_ADMIN.role(unit, account, role))
  invalidate(client, (spec) => spec.unitRoles === unit)
}

/**
 * Who reads, edits or administers a type's entries at a unit, each grant as the engine lists it,
 * `{ model, unit, holder, account_id?, permission, granted_by, granted_at, … }`, `holder` being
 * `account`, `team` or `members`.
 *
 * @param {{ unit: string, schema: string, signal?: AbortSignal }} options
 * @returns {Promise<{ status: 'ready'|'absent', grants: object[] }>}
 */
export async function listUnitEntryGrants(options) {
  const { unit, schema, signal } = withTypeName(options, 'listUnitEntryGrants')
  needsUnit(unit, 'listUnitEntryGrants')
  if (!schema) throw UniwebError.invalid('No Type', 'listUnitEntryGrants needs the type, its schema')
  const client = readingClient()
  if (!client) return { status: 'absent', grants: [] }
  try {
    const body = await send(client, 'GET', UNIT_ADMIN.entryGrants(unit), { query: { [PARAM.type]: schema }, signal })
    return { status: 'ready', grants: Array.isArray(body?.[UNIT_ADMIN.grantsList]) ? body[UNIT_ADMIN.grantsList] : [] }
  } catch (error) {
    if (error.kind === 'absent' || error.kind === 'auth') return { status: 'absent', grants: [] }
    throw error
  }
}

/**
 * Give `read`, `edit` or `admin` on a type's entries at a unit, to an account, a team of the
 * organization, or the unit's members, replacing what that holder had.
 *
 * @param {{ unit: string, schema: string, to: { account: string } | { team: string } | { members: true }, permission: 'read'|'edit'|'admin' }} options
 * @returns {Promise<object>} the grant
 */
export async function grantUnitEntryGrant(options) {
  const { unit, schema, to, permission } = withTypeName(options, 'grantUnitEntryGrant')
  needsUnit(unit, 'grantUnitEntryGrant')
  if (!schema) throw UniwebError.invalid('No Type', 'grantUnitEntryGrant needs the type, its schema')
  const client = requireClient()
  const answer = await send(client, 'PUT', UNIT_ADMIN.entryGrantTo(unit, holderOf(to, 'grantUnitEntryGrant')), {
    query: { [PARAM.type]: schema },
    body: { [UNIT_ADMIN.permission]: permission },
  })
  invalidate(client, (spec) => spec.unitGrants === unit)
  return answer
}

/**
 * Take a type's entry grant at a unit back from its holder.
 *
 * @param {{ unit: string, schema: string, to: { account: string } | { team: string } | { members: true } }} options
 */
export async function revokeUnitEntryGrant(options) {
  const { unit, schema, to } = withTypeName(options, 'revokeUnitEntryGrant')
  needsUnit(unit, 'revokeUnitEntryGrant')
  if (!schema) throw UniwebError.invalid('No Type', 'revokeUnitEntryGrant needs the type, its schema')
  const client = requireClient()
  await send(client, 'DELETE', UNIT_ADMIN.entryGrantTo(unit, holderOf(to, 'revokeUnitEntryGrant')), { query: { [PARAM.type]: schema } })
  invalidate(client, (spec) => spec.unitGrants === unit)
}

/** After an archive or a restore: what the viewer has read, and their units, read again. */
async function archiveChanged(client) {
  invalidate(client, (spec) => spec.definition !== true)
  await refreshSession()
}

/**
 * Archive a unit, and every unit below it: their content reads, nothing in them changes, and they
 * leave the viewer's units, until restored.
 *
 * @param {{ unit: string }} options
 * @returns {Promise<{ archived: true, archivedAt: string|null }>}
 */
export async function archiveUnit({ unit } = {}) {
  needsUnit(unit, 'archiveUnit')
  const client = requireClient()
  const answer = await send(client, 'PUT', UNIT_ADMIN.archive(unit))
  await archiveChanged(client)
  return { archived: answer?.[UNIT_ADMIN.archived] === true, archivedAt: answer?.[UNIT_ADMIN.archivedAt] ?? null }
}

/**
 * Restore an archived unit, and the units below it.
 *
 * @param {{ unit: string }} options
 * @returns {Promise<{ archived: false }>}
 */
export async function restoreUnit({ unit } = {}) {
  needsUnit(unit, 'restoreUnit')
  const client = requireClient()
  await send(client, 'DELETE', UNIT_ADMIN.archive(unit))
  await archiveChanged(client)
  return { archived: false }
}
