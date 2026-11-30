/**
 * Invitations to join a unit, as a member answers them: those waiting, accepted or declined, and an
 * offer claimed, the invitation sent to an address with no account that its link takes up for the
 * member signed in. No React.
 */
import { INVITES } from './engine.js'
import { readingClient, requireClient, send } from './client.js'
import { invalidate } from './cache.js'
import { refreshSession } from './session.js'
import { UniwebError } from './errors.js'

/**
 * The invitations waiting for the viewer's answer, each as the engine lists it: `{ id, unit_uuid,
 * unit_handle, unit_name, invited_by_account_id, created_at }`. One answered, or withdrawn by its
 * unit, leaves the list.
 *
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'absent', invitations: object[] }>}
 */
export async function listInvitations({ signal } = {}) {
  const client = readingClient()
  if (!client) return { status: 'absent', invitations: [] }
  try {
    const body = await send(client, 'GET', INVITES.mine, { signal })
    return { status: 'ready', invitations: Array.isArray(body?.[INVITES.rows]) ? body[INVITES.rows] : [] }
  } catch (error) {
    if (error.kind === 'auth') return { status: 'absent', invitations: [] }
    throw error
  }
}

/** After an answer: the invitations read again; after an accept, everything the viewer has read, and the session. */
async function answered(client, accepted) {
  if (accepted) {
    invalidate(client, (spec) => spec.definition !== true)
    await refreshSession()
  } else invalidate(client, (spec) => spec.invitations === true)
}

const needsId = (id, name) => {
  if (id === undefined || id === null || id === '') throw UniwebError.invalid('No Invitation', `${name} needs the invitation's id`)
}

/**
 * Accept an invitation: the viewer joins its unit, which their units then list.
 *
 * @param {number|string} id
 * @returns {Promise<object>} the invitation, `status: 'accepted'`
 * @throws {UniwebError} `rule` for one answered already; `absent` for one that isn't the viewer's
 */
export async function acceptInvitation(id) {
  needsId(id, 'acceptInvitation')
  const client = requireClient()
  const answer = await send(client, 'POST', INVITES.accept(id))
  await answered(client, true)
  return answer
}

/**
 * Decline an invitation.
 *
 * @param {number|string} id
 * @returns {Promise<object>} the invitation, `status: 'declined'`
 * @throws {UniwebError} `rule` for one answered already; `absent` for one that isn't the viewer's
 */
export async function declineInvitation(id) {
  needsId(id, 'declineInvitation')
  const client = requireClient()
  const answer = await send(client, 'POST', INVITES.decline(id))
  await answered(client, false)
  return answer
}

/**
 * Claim an offer with the token of the link it was mailed with (`readMailedLink`, step `offer`),
 * for the member signed in, whatever their own address. An offer holds what was sent to an address
 * before it had an account here: invitations, which then wait for the member's answer
 * (`listInvitations`); entries shared with it, which they read at once; and an integration's mail,
 * which waits for them to accept it (`listRecipients`). Everything the member has read is read again.
 *
 * @param {string} token
 * @returns {Promise<{ invitations: number, grants: number, recipients: number }>} what the offer
 *   held, counted
 * @throws {UniwebError} `auth` with no one signed in, the link kept for after; `absent` for a token
 *   no offer has, or one another account claimed
 */
export async function claimOffer(token) {
  if (typeof token !== 'string' || !token.trim()) throw UniwebError.invalid('No Token', "claimOffer needs the link's token")
  const client = requireClient()
  const answer = await send(client, 'POST', INVITES.claim, { body: { [INVITES.token]: token.trim() } })
  invalidate(client, (spec) => spec.definition !== true)
  return answer
}
