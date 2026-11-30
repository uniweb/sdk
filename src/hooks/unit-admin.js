/** A unit's administration, in a component: its staff, its entry grants, and its archive. */
import { UNIT_ADMIN } from '../engine.js'
import { cacheKey } from '../cache.js'
import { typeName } from '../types.js'
import { archiveUnit, grantUnitEntryGrant, grantUnitRole, listUnitEntryGrants, listUnitRoles, restoreUnit, revokeUnitEntryGrant, revokeUnitRole } from '../unit-admin.js'
import { useWork } from './invitations.js'
import { stateOf, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * A unit's staff, for its administrator: who holds which role there (`listUnitRoles`), each given
 * and taken back, and the unit archived when its use ends.
 *
 * ```jsx
 * const elevation = useElevation()
 * const staff = useUnitStaff({ unit: course.unit })
 * if (staff.status === 'absent') return elevation.available ? <ConfirmItsYou /> : null
 * staff.roles.map((r) => <Row key={r.account + r.role} who={r.handle} role={r.role} onRemove={() => staff.revoke(r)} />)
 * staff.grant({ account: ta.uuid, role: 'content_editor' })
 * ```
 *
 * `status` is `absent` until the session is elevated by someone who administers the unit, and to
 * anyone else; it reads again by itself once the session elevates. `grant` and `revoke` take `{
 * account, role }`, the account by its uuid; `archive()` and `restore()` the unit and every unit
 * below it.
 *
 * @param {{ unit: string } | null} target
 */
export function useUnitStaff(target) {
  const unit = target?.unit ?? null
  const read = useRead({
    keyOf: (client) => (unit ? cacheKey(client, UNIT_ADMIN.roles(unit)) : null),
    run: () => listUnitRoles({ unit }),
    spec: { unitRoles: unit },
  })
  const { act, working, actionError } = useWork()
  return {
    ...stateOf(read, null, Boolean(unit), { roles: NONE }),
    grant: ({ account, role }) => act(() => grantUnitRole({ unit, account, role })),
    revoke: ({ account, role }) => act(() => revokeUnitRole({ unit, account, role })),
    archive: () => act(() => archiveUnit({ unit })),
    restore: () => act(() => restoreUnit({ unit })),
    working,
    actionError,
  }
}

/**
 * Who reads, edits or administers a type's entries at a unit (`listUnitEntryGrants`), each given
 * and taken back, for the unit's administrator.
 *
 * ```jsx
 * const grants = useUnitEntryGrants({ unit: course.unit, schema: '@/lesson' })
 * grants.grant({ members: true }, 'read')
 * grants.revoke({ account: ta.uuid })
 * ```
 *
 * @param {{ unit: string, schema: string } | null} target
 */
export function useUnitEntryGrants(target) {
  const unit = target?.unit ?? null
  let schema = null
  let refused = null
  try {
    schema = target?.schema ? typeName(target.schema, 'useUnitEntryGrants') : null
  } catch (error) {
    refused = error
  }
  const read = useRead({
    keyOf: (client) => (unit && schema && !refused ? cacheKey(client, UNIT_ADMIN.entryGrants(unit), { schema }) : null),
    run: () => listUnitEntryGrants({ unit, schema }),
    spec: { unitGrants: unit, schema },
  })
  const { act, working, actionError } = useWork()
  return {
    ...stateOf(read, refused, Boolean(unit && target?.schema), { grants: NONE }),
    grant: (to, permission) => act(() => grantUnitEntryGrant({ unit, schema, to, permission })),
    revoke: (to) => act(() => revokeUnitEntryGrant({ unit, schema, to })),
    working,
    actionError,
  }
}
