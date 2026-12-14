import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { mayDo, readMayCreate } from '../src/index.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const account = tape('account')
const team = tape('team-access')
const entries = tape('entries')

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('what the viewer may do', () => {
  it('to an entry: now, once they confirm who they are, or not', () => {
    const own = entries.steps.find((s) => s.label === 'the list, one page of two').response.body.entities[0]
    const teams = team.steps.find((s) => s.label === "the member's note, read by the team").response.body
    expect(mayDo(own, 'delete')).toBe('now')
    expect(mayDo(teams, 'edit')).toBe('once-elevated')
    expect(mayDo(teams, 'delete')).toBe('no')
    expect(mayDo({ uuid: 'x' })).toBeNull()
    expect(() => mayDo(own, 'publish')).toThrow(/edit, delete, share, draft or run/)
  })

  it('create: by type, null for a type the engine does not have', async () => {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    getClient().fetchFn = answering(account, 'what the viewer may create')
    const { status, types } = await readMayCreate({ schemas: ['@std/article', '@uniweb/conversation', '@std/nothing-by-this-name'] })
    expect(status).toBe('ready')
    expect(types).toEqual({ '@std/article': 'now', '@uniweb/conversation': 'now', '@std/nothing-by-this-name': null })
  })

  it('create: answers under the name asked, which a published build names in full', async () => {
    vi.stubGlobal('__FOUNDATION_SCOPE__', '@std')
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    const fetchFn = answering(account, 'what the viewer may create')
    getClient().fetchFn = fetchFn
    const { types } = await readMayCreate({ schemas: ['@/article', '@uniweb/conversation', '@/nothing-by-this-name'] })
    expect(fetchFn.calls[0].query.models).toBe('@std/article,@uniweb/conversation,@std/nothing-by-this-name')
    expect(types).toEqual({ '@/article': 'now', '@uniweb/conversation': 'now', '@/nothing-by-this-name': null })
  })

  it('create: absent with no engine, asking nothing', async () => {
    globalThis.uniweb = undefined
    createUniweb(WITHOUT_ENGINE)
    const fetchFn = answering(account)
    getClient().fetchFn = fetchFn
    expect((await readMayCreate({ schemas: ['@std/article'] })).types).toEqual({ '@std/article': null })
    expect(fetchFn.calls).toHaveLength(0)
  })
})
