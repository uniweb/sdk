import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { ACCESS_REASON, claimOffer, grantAccess, listAccess, revokeAccess } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const ARTICLE = '@std/article'
const recording = tape('access-by-address')
const stepOf = (label) => recording.steps.find((s) => s.label === label)
const ENTRY = stepOf("the member's own entry").request.body.uuid
const ORG_ENTRY = stepOf("an entry of the member's organization").request.body.uuid
const VERIFIED = stepOf('shared by the address the second account verified, to read').request.body.email

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('access given by an address', () => {
  it('reaches the account that verified it, at once', async () => {
    const fetchFn = site('shared by the address the second account verified, to read')
    const given = await grantAccess({ schema: ARTICLE, uuid: ENTRY, to: { email: VERIFIED }, permission: 'read' })
    expect(given).toMatchObject({ outcome: 'grant', permission: 'read' })
    expect(Number.isInteger(given.account_id)).toBe(true)
    expect(fetchFn.calls[0]).toMatchObject({ method: 'POST', path: `/grants/${ENTRY}/share`, query: { model: ARTICLE }, body: { email: VERIFIED, permission: 'read' } })
  })

  it('mails an address no account holds an offer, which waits among pending until withdrawn', async () => {
    const fetchFn = site(
      'shared with an address no account holds, to read',
      'shared with another address no account holds, to edit',
      'who has access, with two offers pending',
      'the second offer, withdrawn',
      'the second offer, withdrawn again',
    )
    const first = await grantAccess({ schema: ARTICLE, uuid: ENTRY, to: { email: 'claimed@example.com' }, permission: 'read' })
    expect(first).toMatchObject({ outcome: 'offer', offer: { email: 'claimed@example.com', permission: 'read' } })
    const second = await grantAccess({ schema: ARTICLE, uuid: ENTRY, to: { email: 'withdrawn@example.com' }, permission: 'edit' })
    expect(second.offer).toMatchObject({ email: 'withdrawn@example.com', permission: 'edit' })

    const { grants, pending } = await listAccess({ schema: ARTICLE, uuid: ENTRY })
    expect(grants).toEqual([])
    expect(pending.map((offer) => offer.email)).toEqual(['claimed@example.com', 'withdrawn@example.com'])

    await revokeAccess({ schema: ARTICLE, uuid: ENTRY, from: pending[1] })
    expect(fetchFn.calls[3]).toMatchObject({ method: 'DELETE', path: `/offers/${pending[1].id}`, query: {} })
    // The offer as the share answered it is the same offer; withdrawn already, no error.
    await revokeAccess({ schema: ARTICLE, uuid: ENTRY, from: second.offer })
    expect(fetchFn.calls[4]).toMatchObject({ method: 'DELETE', path: `/offers/${second.offer.id}` })
    expect(fetchFn.left()).toBe(0)
  })

  it('is claimed from its link by whoever is signed in, whatever their address', async () => {
    const fetchFn = site(
      'the first offer, claimed by the second account, signed in with another address',
      'the first offer, withdrawn after it was claimed',
      'who has access, after',
    )
    expect(await claimOffer('the-token')).toEqual({ invitations: 0, grants: 1, recipients: 0 })
    // Withdrawn from a screen that still lists it as pending: refused, and the claim's grant stays.
    const offered = stepOf('shared with an address no account holds, to read').response.body.offer
    await expect(revokeAccess({ schema: ARTICLE, uuid: ENTRY, from: offered })).rejects.toMatchObject({
      kind: 'rule',
      status: 409,
      reason: ACCESS_REASON.offerClaimed,
    })
    expect(fetchFn.calls[1]).toMatchObject({ method: 'DELETE', path: `/offers/${offered.id}` })
    const { grants, pending } = await listAccess({ schema: ARTICLE, uuid: ENTRY })
    expect(grants[0]).toMatchObject({ permission: 'read', account: { handle: 'bob' } })
    expect(pending).toEqual([])
  })

  it("refuses, for an organization's entry, an address no account here has verified", async () => {
    site("the organization's entry, shared with an address no account holds", "the organization's entry, shared by the address the second account verified")
    await expect(grantAccess({ schema: ARTICLE, uuid: ORG_ENTRY, to: { email: 'outside@example.com' }, permission: 'read' })).rejects.toMatchObject({
      kind: 'forbidden',
      status: 403,
      reason: ACCESS_REASON.emailReachesNoAccount,
    })
    expect(await grantAccess({ schema: ARTICLE, uuid: ORG_ENTRY, to: { email: VERIFIED }, permission: 'read' })).toMatchObject({ outcome: 'grant' })
  })

  it("refuses, for an organization's entry, someone outside it, by their verified address or their handle", async () => {
    site(
      "the organization's entry, shared with that address before it is confirmed",
      "the organization's entry, shared with the address someone outside it verified",
      "the organization's entry, shared with the handle of someone outside it",
    )
    const outsider = stepOf('someone outside the organization signs up').request.body.email
    const handle = stepOf('who someone outside the organization is').response.body.account.handle
    // Before they confirm it, the address reaches no account.
    await expect(grantAccess({ schema: ARTICLE, uuid: ORG_ENTRY, to: { email: outsider }, permission: 'read' })).rejects.toMatchObject({
      kind: 'forbidden',
      reason: ACCESS_REASON.emailReachesNoAccount,
    })
    const refused = await grantAccess({ schema: ARTICLE, uuid: ORG_ENTRY, to: { email: outsider }, permission: 'read' }).catch((e) => e)
    expect(refused).toMatchObject({ kind: 'rule', status: 409, reason: ACCESS_REASON.notAnOrgMember })
    expect(typeof refused.extensions.unit).toBe('string')
    await expect(grantAccess({ schema: ARTICLE, uuid: ORG_ENTRY, to: { handle }, permission: 'read' })).rejects.toMatchObject({
      kind: 'rule',
      reason: ACCESS_REASON.notAnOrgMember,
      extensions: { unit: refused.extensions.unit },
    })
  })

  it('asks by the address when the handle is empty, and refuses a person it cannot name', async () => {
    const fetchFn = site('shared by the address the second account verified, to read')
    await grantAccess({ schema: ARTICLE, uuid: ENTRY, to: { email: VERIFIED, handle: '' }, permission: 'read' })
    expect(fetchFn.calls[0].body).toEqual({ email: VERIFIED, permission: 'read' })
    await expect(grantAccess({ schema: ARTICLE, uuid: ENTRY, to: { email: '  ' }, permission: 'read' })).rejects.toMatchObject({ kind: 'invalid' })
    await expect(revokeAccess({ schema: ARTICLE, uuid: ENTRY, from: { email: 'x@example.com' } })).rejects.toMatchObject({ kind: 'invalid' })
  })
})
