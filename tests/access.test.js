import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { grantAccess, inLanguage, languagesOf, leaveAccess, listAccess, listAccessCandidates, revokeAccess, withLanguage } from '../src/index.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const ARTICLE = '@std/article'
const access = tape('access')
const translations = tape('translations')
const stepOf = (recording, label) => recording.steps.find((s) => s.label === label)
const ENTRY = stepOf(access, 'an entry to share').request.body.uuid

function site(content, recording, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(content)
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

describe('access to one entry', () => {
  it('shares it by handle, lists who has it, changes it and takes it back', async () => {
    const fetchFn = site(WITH_ENGINE, access, 'the people it can be shared with', 'shared with the second account, to read', 'who has access', 'changed to edit', 'taken back')
    expect(await listAccessCandidates({ schema: ARTICLE, uuid: ENTRY })).toEqual({ status: 'ready', candidates: [] })
    const given = await grantAccess({ schema: ARTICLE, uuid: ENTRY, to: { handle: 'bob' }, permission: 'read' })
    expect(given).toMatchObject({ outcome: 'grant', permission: 'read' })
    expect(fetchFn.calls[1].body).toEqual({ handle: 'bob', permission: 'read' })

    const { status, owner, grants } = await listAccess({ schema: ARTICLE, uuid: ENTRY })
    expect(status).toBe('ready')
    expect(owner.handle).toBe('alice')
    expect(grants[0]).toMatchObject({ permission: 'read', account: { handle: 'bob' } })

    await grantAccess({ schema: ARTICLE, uuid: ENTRY, to: grants[0].account, permission: 'edit' })
    expect(fetchFn.calls[3]).toMatchObject({ method: 'PUT', path: `/grants/${ENTRY}/${grants[0].account_id}`, body: { permission: 'edit' } })
    await revokeAccess({ schema: ARTICLE, uuid: ENTRY, from: grants[0] })
    expect(fetchFn.calls[4]).toMatchObject({ method: 'DELETE', path: `/grants/${ENTRY}/${grants[0].account_id}` })
  })

  it('gives it to an account by its id, and the account gives it up', async () => {
    const again = stepOf(access, 'given again, to the account by its id')
    const fetchFn = site(WITH_ENGINE, access, again.label, 'given up by the second account')
    const account = Number(again.request.path.split('/').pop())
    expect(await grantAccess({ schema: ARTICLE, uuid: ENTRY, to: account, permission: 'read' })).toMatchObject({ account_id: account })
    await leaveAccess({ schema: ARTICLE, uuid: ENTRY })
    expect(fetchFn.calls[1]).toMatchObject({ method: 'DELETE', path: `/grants/me/${ENTRY}` })
  })

  it('is a rule for an owner, who has nothing to give up', async () => {
    site(WITH_ENGINE, access, 'given up by its owner')
    await expect(leaveAccess({ schema: ARTICLE, uuid: ENTRY })).rejects.toMatchObject({ kind: 'rule', reason: 'owner_cannot_leave' })
  })

  it('refuses what it cannot send, asking nothing, and is absent with no engine', async () => {
    const fetchFn = site(WITH_ENGINE, access)
    await expect(grantAccess({ schema: ARTICLE, uuid: ENTRY, to: { handle: 'bob' }, permission: 'owner' })).rejects.toMatchObject({ kind: 'invalid' })
    await expect(revokeAccess({ schema: ARTICLE, uuid: ENTRY, from: 'bob' })).rejects.toMatchObject({ kind: 'invalid' })
    expect(fetchFn.calls).toHaveLength(0)
    site(WITHOUT_ENGINE, access)
    expect((await listAccess({ schema: ARTICLE, uuid: ENTRY })).status).toBe('absent')
  })
})

describe("a translated value's own metadata", () => {
  const whole = stepOf(translations, 'read whole').response.body.hydrated.items[0].data.title

  it('names no language, and comes through a change of one language whole', () => {
    expect(whole['@']).toEqual({ fr: { status: 'pending' } })
    expect(languagesOf(whole).sort()).toEqual(['en', 'fr'])
    expect(inLanguage(whole, 'fr')).toBe('Pain frais')
    expect(withLanguage(whole, 'fr', 'Pain frais du jour')['@']).toEqual(whole['@'])
  })

  it('is left out of a read in one language', () => {
    expect(stepOf(translations, 'read in French').response.body.hydrated.items[0].data.title).toBe('Pain frais')
  })
})
