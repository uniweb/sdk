/** Who has access to an entry, in a component, and the controls to give it and take it back. */
import { useCallback, useState } from 'react'
import { GRANTS } from '../engine.js'
import { cacheKey } from '../cache.js'
import { grantAccess, leaveAccess, listAccess, revokeAccess } from '../access.js'
import { typeName } from '../types.js'
import { stateOf, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * Who has access to an entry (`listAccess`), and `grant(to, permission)`, `revoke(from)` and
 * `leave()` over it.
 *
 * ```jsx
 * const { status, grants, grant, revoke } = useAccess({ schema: '@/course', uuid })
 * if (status !== 'ready') return null   // 'forbidden': not this viewer's to give
 * ```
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
  const [work, setWork] = useState({ working: false, error: null })
  const act = useCallback(async (call) => {
    setWork({ working: true, error: null })
    try {
      const answer = await call()
      setWork({ working: false, error: null })
      return answer
    } catch (error) {
      setWork({ working: false, error })
      throw error
    }
  }, [])
  return {
    ...state,
    grant: (to, permission) => act(() => grantAccess({ schema, uuid, to, permission })),
    revoke: (from) => act(() => revokeAccess({ schema, uuid, from })),
    leave: () => act(() => leaveAccess({ schema, uuid })),
    working: work.working,
    actionError: work.error,
  }
}
