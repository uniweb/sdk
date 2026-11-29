// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import {
  countNotifications,
  createEntity,
  currentSession,
  deleteEntity,
  dismissNotification,
  elevate,
  elevateWithCode,
  isElevated,
  listEntities,
  listNotifications,
  listUnits,
  lower,
  markAllNotificationsRead,
  markNotificationRead,
  readSession,
  requestElevationCode,
  setAccountName,
  useElevation,
  useNotifications,
  writeItems,
} from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const team = tape('team-access')
const inbox = tape('inbox')
const units = tape('units')
const stepOf = (recording, label) => recording.steps.find((s) => s.label === label)
const NOTE_ENTRY = stepOf(team, "a member's note").request.body.uuid
const NOTE_ITEM = stepOf(team, "the member's note, read by the team").response.body.hydrated.items[0]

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

describe("confirming who the viewer is, on a site's engine", () => {
  it('asks a code, confirms with it, and reads the session again', async () => {
    const fetchFn = site(team, 'the viewer made by a code, in the team', 'a code to confirm who they are, asked', 'the code', 'the viewer, confirmed')
    const { viewer } = await readSession()
    expect(viewer.elevation).toEqual({ available: true, has_password: false, email_code: true })
    expect(await requestElevationCode()).toEqual({ expiresAt: expect.any(String), resendAfterSeconds: 60 })
    const { until } = await elevateWithCode({ code: '12345678' })
    expect(until).toBe(stepOf(team, 'the code').response.body.elevated_until)
    // The challenge the engine answered is what confirms the code; the page never holds it.
    expect(fetchFn.calls[2].body).toEqual({ challenge_token: stepOf(team, 'a code to confirm who they are, asked').response.body.challenge_token, code: '12345678' })
    expect(currentSession().viewer.elevation.until).toBe(until)
    expect(isElevated(currentSession().viewer, Date.parse(until) - 1000)).toBe(true)
    expect(isElevated(currentSession().viewer, Date.parse(until) + 1000)).toBe(false)
  })

  it('refuses a wrong code, saying how many tries are left', async () => {
    site(team, 'a code to confirm who they are, asked', 'a wrong code')
    await requestElevationCode()
    const wrong = await elevateWithCode({ code: '00000000' }).catch((e) => e)
    expect(wrong).toMatchObject({ kind: 'invalid', reason: 'email_code_wrong', extensions: { tries_left: 4 } })
  })

  it('asks for a code before it confirms one', async () => {
    const fetchFn = site(team)
    await expect(elevateWithCode({ code: '1' })).rejects.toMatchObject({ kind: 'invalid', title: 'No Code Asked' })
    expect(fetchFn.calls).toHaveLength(0)
  })

  it('ends the confirmation, and reads the session again', async () => {
    site(team, 'the team member done confirming', 'the viewer, no longer confirmed')
    expect(await lower()).toEqual({ until: null })
    expect(currentSession().viewer.elevation.until).toBeUndefined()
  })
})

describe("a team's reach over every entry of a type", () => {
  it('lists another member’s entry, saying it may write it once confirmed', async () => {
    site(team, 'the newest note, as the team lists them')
    const { entities } = await listEntities({ schema: NOTE, limit: 1 })
    expect(entities[0]).toMatchObject({ via: 'rbac', can: { edit: false, if_elevated: { edit: true, delete: false } } })
  })

  it('writes it once its member confirms who they are, and never deletes it', async () => {
    site(team, "the team's write, before its member confirms who they are", 'a code to confirm who they are, asked', 'the code', 'the viewer, confirmed', "the team's write, its member confirmed", "the team's delete of the member's note")
    const op = { kind: 'update', item: NOTE_ITEM.id, data: { title: 'Shopping', body: 'Bread, milk and eggs' } }
    const before = await writeItems({ schema: NOTE, uuid: NOTE_ENTRY, ops: op }).catch((e) => e)
    expect(before).toMatchObject({ kind: 'forbidden', extensions: { op: 'edit' } })
    await requestElevationCode()
    await elevateWithCode({ code: '12345678' })
    expect((await writeItems({ schema: NOTE, uuid: NOTE_ENTRY, ops: op })).item_id).toBe(NOTE_ITEM.id)
    await expect(deleteEntity({ schema: NOTE, uuid: NOTE_ENTRY })).rejects.toMatchObject({ kind: 'forbidden', extensions: { op: 'delete' } })
  })
})

describe('the inbox, through the site', () => {
  const share = stepOf(inbox, 'the inbox, the share in it').response.body.notifications[0]

  it('lists a share, counts it, and leaves out what was dismissed', async () => {
    const fetchFn = site(
      inbox,
      'the inbox, the share in it',
      'the inbox, counted',
      'the share marked read',
      'the inbox, counted after',
      'the share dismissed',
      'the inbox, after the dismissal',
      'every one marked read',
    )
    const first = await listNotifications({ limit: 1 })
    expect(first.notifications.map((n) => n.kind)).toEqual(['entity_shared'])
    expect(first.notifications[0].payload).toMatchObject({ entity_model: NOTE, permission: 'read', actor_handle: 'ada' })
    expect(await countNotifications()).toEqual({ status: 'ready', unread: 1 })
    await markNotificationRead(share.id)
    expect((await countNotifications()).unread).toBe(0)
    await dismissNotification(share.id)
    expect((await listNotifications({ limit: 1 })).notifications).toEqual([])
    await markAllNotificationsRead()
    expect(fetchFn.left()).toBe(0)
  })

  it('lists only the unread when asked', async () => {
    site(inbox, 'the inbox, unread only')
    expect((await listNotifications({ onlyUnread: true })).notifications).toHaveLength(1)
  })
})

describe('where an entry lands', () => {
  it("lists the viewer's units, and makes an entry in one", async () => {
    const made = stepOf(units, 'a note made in a unit the viewer is placed in')
    const fetchFn = site(units, 'the units the viewer is placed in', made.label)
    const { units: placed } = await listUnits()
    expect(placed[0]).toMatchObject({ handle: 'home', depth: 1, primary: true })
    const row = await createEntity({ schema: NOTE, uuid: made.request.body.uuid, unit: placed[0].unit, items: made.request.body.items })
    expect(row.unit_id).toBe(placed[0].id)
    expect(fetchFn.calls[1].body.unit).toBe(placed[0].unit)
  })

  it('is absent in a unit there is none of, and refuses a unit that is no uuid', async () => {
    const step = stepOf(units, 'a note made in a unit there is none of')
    const fetchFn = site(units, step.label)
    const refused = await createEntity({ schema: NOTE, uuid: step.request.body.uuid, unit: step.request.body.unit, items: step.request.body.items }).catch((e) => e)
    expect(refused).toMatchObject({ kind: 'absent', extensions: { kind: 'unit' } })
    await expect(createEntity({ schema: NOTE, unit: 'home' })).rejects.toMatchObject({ kind: 'invalid', title: 'No Unit' })
    expect(fetchFn.calls).toHaveLength(1)
  })
})

describe('the hooks', () => {
  it('useElevation offers a code, confirms with it, and says until when', async () => {
    site(team, 'the viewer made by a code, in the team', 'a code to confirm who they are, asked', 'the code', 'the viewer, confirmed')
    const { result } = renderHook(() => useElevation())
    await waitFor(() => expect(result.current.available).toBe(true))
    expect(result.current.ways).toEqual({ password: false, emailCode: true })
    await act(() => result.current.requestCode())
    expect(result.current.codeSent).toMatchObject({ resendAfterSeconds: 60 })
    await act(() => result.current.elevateWithCode({ code: '12345678' }))
    expect(result.current.status).toBe('done')
    expect(result.current.until).toBe(stepOf(team, 'the code').response.body.elevated_until)
  })

  it('useNotifications counts and lists, and reads both again after a dismissal', async () => {
    const share = stepOf(inbox, 'the inbox, the share in it').response.body.notifications[0]
    const fetchFn = site(inbox, 'who the second account is', 'the inbox, counted', 'the inbox, the share in it', 'the share dismissed', 'the inbox, counted after', 'the inbox, after the dismissal')
    const { result } = renderHook(() => useNotifications({ limit: 1 }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.unread).toBe(1)
    expect(result.current.notifications).toHaveLength(1)
    await act(() => result.current.dismiss(share.id))
    await waitFor(() => expect(result.current.notifications).toHaveLength(0))
    expect(result.current.unread).toBe(0)
    expect(fetchFn.left()).toBe(0)
  })
})

describe('confirming who the viewer is by password', () => {
  const byPassword = tape('password-elevation')

  it('refuses a wrong password, the session still signed in, and confirms with the right one', async () => {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    const fetchFn = answering(byPassword, 'the viewer with a password, in the team', 'a wrong password', 'the viewer after a wrong password', 'the password', 'the viewer, confirmed')
    getClient().fetchFn = fetchFn
    expect((await readSession()).viewer.elevation).toEqual({ available: true, has_password: true, email_code: true })
    await expect(elevate({ password: 'wrong' })).rejects.toMatchObject({ kind: 'auth', status: 401 })
    expect(currentSession().status).toBe('authenticated')
    const { until } = await elevate({ password: 'right' })
    expect(currentSession().viewer.elevation.until).toBe(until)
    expect(fetchFn.calls[3].body).toEqual({ password: 'right' })
  })
})

describe("the member's own name", () => {
  const named = tape('account-name')

  it('is set, and the viewer carries it; an empty one is refused', async () => {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    getClient().fetchFn = answering(named, 'a name', 'the viewer, named', 'an empty name')
    expect(await setAccountName('Cy Young')).toBe('Cy Young')
    expect(currentSession().viewer.account.display_name).toBe('Cy Young')
    await expect(setAccountName('   ')).rejects.toMatchObject({ kind: 'invalid', status: 400 })
  })
})
