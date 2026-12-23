// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import {
  acceptInvitation,
  archiveUnit,
  claimOffer,
  declineInvitation,
  elevate,
  grantUnitEntryGrant,
  grantUnitRole,
  listInvitations,
  listUnitEntryGrants,
  listUnitRoles,
  lower,
  readMailedLink,
  restoreUnit,
  revokeUnitEntryGrant,
  revokeUnitRole,
  useInvitations,
  useMailedLink,
} from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const staff = tape('unit-staff')
const invites = tape('invitations')
const stepIn = (recording, label) => recording.steps.find((s) => s.label === label)
const COURSE = stepIn(staff, 'the units the administrator is placed in').response.body.units.find((u) => u.handle.endsWith(':sailing-course')).unit
const MEMBER = stepIn(staff, 'who the second account is').response.body.account.uuid

function site(recording, ...labels) {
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
  cleanup()
  vi.unstubAllGlobals()
})

describe("a unit's administration", () => {
  it('is absent until its administrator confirms who they are, with their second factor', async () => {
    const fetchFn = site(staff, "the course's roles, before they confirm who they are", 'the administrator confirms who they are', 'the administrator, confirmed', "the course's roles")
    expect(await listUnitRoles({ unit: COURSE })).toEqual({ status: 'absent', roles: [] })
    await elevate({ password: 'the password', code: '123456' })
    expect(fetchFn.calls[1].body).toEqual({ password: 'the password', code: '123456' })
    const { roles } = await listUnitRoles({ unit: COURSE })
    expect(roles.find((r) => r.handle === 'dee')).toMatchObject({ role: 'unit_admin' })
  })

  it('gives a role and takes it back, and refuses its administration to someone not placed there', async () => {
    site(staff, 'a content editor given at the course', "the course's roles, with the editor", "the course's administration, given to someone with no second factor", "the editor's role, taken back")
    await grantUnitRole({ unit: COURSE, account: MEMBER, role: 'content_editor' })
    expect((await listUnitRoles({ unit: COURSE })).roles.find((r) => r.account === MEMBER)).toMatchObject({ role: 'content_editor' })
    const refused = await grantUnitRole({ unit: COURSE, account: MEMBER, role: 'unit_admin' }).catch((e) => e)
    expect(refused).toMatchObject({ kind: 'rule', status: 409, reason: 'not_an_org_member' })
    await revokeUnitRole({ unit: COURSE, account: MEMBER, role: 'content_editor' })
  })

  it("gives a type's entries at the unit to an account and to its members, and takes them back", async () => {
    const fetchFn = site(
      staff,
      "the course's entry grants on notes",
      'notes at the course, given to the member to read',
      "notes at the course, given to the course's members to edit",
      "the course's entry grants on notes, given",
      "the member's grant, taken back",
      "the members' grant, taken back",
    )
    expect((await listUnitEntryGrants({ unit: COURSE, schema: NOTE })).grants).toEqual([])
    expect(await grantUnitEntryGrant({ unit: COURSE, schema: NOTE, to: { account: MEMBER }, permission: 'read' })).toMatchObject({ holder: 'account', permission: 'read' })
    await grantUnitEntryGrant({ unit: COURSE, schema: NOTE, to: { members: true }, permission: 'edit' })
    expect(fetchFn.calls[2]).toMatchObject({ path: `/unit/${COURSE}/entry-grants/members`, query: { model: NOTE }, body: { permission: 'edit' } })
    expect((await listUnitEntryGrants({ unit: COURSE, schema: NOTE })).grants.map((g) => g.holder)).toEqual(['account', 'members'])
    await revokeUnitEntryGrant({ unit: COURSE, schema: NOTE, to: { account: MEMBER } })
    await revokeUnitEntryGrant({ unit: COURSE, schema: NOTE, to: { members: true } })
    await expect(grantUnitEntryGrant({ unit: COURSE, schema: NOTE, to: {}, permission: 'read' })).rejects.toMatchObject({ title: 'No Holder' })
  })

  it('archives the unit and restores it, the session read again each time', async () => {
    site(staff, 'the course archived', 'the administrator, the course archived', 'the course restored', 'the administrator, the course restored', 'the administrator done confirming', 'the administrator, no longer confirmed')
    expect(await archiveUnit({ unit: COURSE })).toEqual({ archived: true, archivedAt: expect.any(String) })
    expect(await restoreUnit({ unit: COURSE })).toEqual({ archived: false })
    await lower()
  })
})

describe('invitations, as a member answers them', () => {
  it('lists one waiting, accepts it, and refuses it accepted again', async () => {
    site(invites, 'the invitations waiting', 'the invitation, accepted', 'the invitee, after accepting', 'the invitation, accepted again')
    const { invitations } = await listInvitations()
    expect(invitations.map((i) => i.unit_name)).toEqual(['Sailing course'])
    expect(await acceptInvitation(invitations[0].id)).toMatchObject({ status: 'accepted' })
    await expect(acceptInvitation(invitations[0].id)).rejects.toMatchObject({ kind: 'rule', status: 409 })
  })

  it('claims an offer for the member signed in, and declines what it left waiting', async () => {
    const claim = stepIn(invites, 'the offer, claimed by a member signed in with another address')
    const fetchFn = site(invites, claim.label, "the claimer's invitations waiting", 'the claimed invitation, declined')
    expect(await claimOffer('the-token')).toEqual({ invitations: 1, grants: 0, recipients: 0 })
    expect(fetchFn.calls[0].body).toEqual({ token: 'the-token' })
    const { invitations } = await listInvitations()
    expect(await declineInvitation(invitations[0].id)).toMatchObject({ status: 'declined' })
  })

  it("is absent where the invitation isn't the viewer's", async () => {
    const step = stepIn(invites, "an invitation that isn't theirs, accepted")
    site(invites, step.label)
    await expect(acceptInvitation(step.request.path.split('/')[3])).rejects.toMatchObject({ kind: 'absent', extensions: { kind: 'invitation' } })
  })

  it("an offer's link waits for a sign-in, then is claimed", async () => {
    expect(readMailedLink('?offer=an%2Doffer')).toEqual({ step: 'offer', token: 'an-offer', from: null })
    const fetchFn = site(invites, 'the invitee, after accepting', 'the offer, claimed by a member signed in with another address')
    vi.stubGlobal('location', new URL('https://site.test/?offer=an%2Doffer'))
    const { result } = renderHook(() => useMailedLink())
    expect(result.current.step).toBe('offer')
    await waitFor(() => expect(result.current.status).toBe('done'))
    expect(fetchFn.calls.map((c) => c.path)).toEqual(['/auth/me', '/offers/claim'])
    expect(fetchFn.calls[1].body).toEqual({ token: 'an-offer' })
  })

  it('useInvitations lists, and accepts', async () => {
    site(invites, 'the invitee, after accepting', 'the invitations waiting', 'the invitation, accepted', 'the invitee, after accepting')
    const { result } = renderHook(() => useInvitations())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => result.current.accept(result.current.invitations[0].id))
    expect(result.current.working).toBe(false)
    expect(result.current.actionError).toBeNull()
  })
})
