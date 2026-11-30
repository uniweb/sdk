/** Invitations to join a unit, as a member answers them, in a component. */
import { useCallback, useState } from 'react'
import { INVITES } from '../engine.js'
import { cacheKey } from '../cache.js'
import { acceptInvitation, declineInvitation, listInvitations } from '../invitations.js'
import { stateOf, useRead } from './read.js'

const NONE = Object.freeze([])

/** An action's state beside a read's: `working` while it is out, and the last one refused. */
function useWork() {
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
  return { act, working: work.working, actionError: work.error }
}

/**
 * The invitations waiting for the viewer's answer (`listInvitations`), and the answers.
 *
 * ```jsx
 * const { status, invitations, accept, decline, working } = useInvitations()
 * invitations.map((i) => (
 *   <p key={i.id}>{i.unit_name} invited you.
 *     <button disabled={working} onClick={() => accept(i.id)}>Join</button>
 *     <button disabled={working} onClick={() => decline(i.id)}>Decline</button></p>
 * ))
 * ```
 *
 * Draw it wherever a signed-in member lands: an invitation sent to their account waits with no
 * link to follow. After an answer the list reads again, and after an accept everything the viewer
 * has read, since they are now placed in its unit.
 */
export function useInvitations() {
  const read = useRead({ keyOf: (client) => cacheKey(client, INVITES.mine), run: () => listInvitations(), spec: { invitations: true } })
  const { act, working, actionError } = useWork()
  return {
    ...stateOf(read, null, true, { invitations: NONE }),
    accept: (id) => act(() => acceptInvitation(id)),
    decline: (id) => act(() => declineInvitation(id)),
    working,
    actionError,
  }
}
export { useWork }
