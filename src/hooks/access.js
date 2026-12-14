/** Who has access to an entry, in a component, and the controls to give it and take it back. */
import { GRANTS } from '../engine.js'
import { cacheKey } from '../cache.js'
import { grantAccess, leaveAccess, listAccess, revokeAccess } from '../access.js'
import { typeName } from '../types.js'
import { useWork } from './action.js'
import { stateOf, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * Who has access to an entry (`listAccess`), and `grant(to, permission)`, `revoke(from)` and
 * `leave()` over it.
 *
 * ```jsx
 * const { status, grants, pending, grant, revoke } = useAccess({ schema: '@/course', uuid })
 * if (status !== 'ready') return null   // 'forbidden': not this viewer's to give
 * ```
 *
 * `grant` takes a person by account id, `{ handle }` or `{ email }` (`grantAccess`), and `revoke`
 * a grant, or an offer among `pending` that an address with no account was mailed (`revokeAccess`).
 *
 * `status` is `ready` for whoever administers the entry, `forbidden` for a viewer who may read it
 * and not give access to it, and `absent` with no engine, no one signed in, or no entry named.
 * After each change, the list is read again. `working` is true while one is out, and `actionError`
 * holds the last refusal.
 *
 * @param {{ schema: string, uuid: string } | null} target
 */
export function useAccess(target) {
  let schema = null
  let refused = null
  try {
    schema = typeName(target?.schema, 'useAccess')
  } catch (error) {
    refused = error
  }
  const uuid = target?.uuid ?? null
  const read = useRead({
    keyOf: (client) => (schema && uuid && !refused ? cacheKey(client, GRANTS.access(uuid), { schema }) : null),
    run: () => listAccess({ schema, uuid }),
    spec: { schema, access: uuid },
  })
  const state = stateOf(read, refused, Boolean(target?.schema && uuid), { owner: null, grants: NONE, pending: NONE })
  const { act, working, actionError } = useWork()
  return {
    ...state,
    grant: (to, permission) => act(() => grantAccess({ schema, uuid, to, permission })),
    revoke: (from) => act(() => revokeAccess({ schema, uuid, from })),
    leave: () => act(() => leaveAccess({ schema, uuid })),
    working,
    actionError,
  }
}
