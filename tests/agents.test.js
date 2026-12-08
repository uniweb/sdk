/**
 * One of a foundation's agents, by its name (`src/agents/`): the read, a message and the saved
 * conversations of the agent a page names, `default` where it names none. On the tape
 * `solution-agents`.
 */
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { listConversations, openConversation, readAgent } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const agents = tape('solution-agents')
const MEMBER = Object.freeze({ status: 'authenticated', viewer: Object.freeze({ account: Object.freeze({ uuid: 'member' }) }), error: null })
const SAVED = agents.steps.find((s) => s.label === 'a conversation with the tutor begun').request.body.uuid

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const client = getClient()
  client.session = MEMBER
  client.fetchFn = answering(agents, ...labels)
  return client.fetchFn
}

beforeEach(() => vi.stubGlobal('__FOUNDATION_SCOPE__', null))
afterEach(() => vi.unstubAllGlobals())

describe("one of a foundation's agents", () => {
  it('is read by its name', async () => {
    const fetchFn = site('the door, to the tutor')
    expect((await readAgent({ agent: 'tutor' })).status).toBe('ready')
    expect(fetchFn.calls[0].query).toEqual({ agent: 'tutor' })
  })

  it('is absent where the foundation declares no agent of that name', async () => {
    site('the door, to an agent the foundation does not declare')
    await expect(readAgent({ agent: 'nobody' })).rejects.toMatchObject({ kind: 'absent' })
  })

  it('is named on every message of a conversation with it', async () => {
    const fetchFn = site('the door, to the tutor', 'a message to the tutor, streamed')
    const chat = openConversation('study', { agent: 'tutor' })
    await chat.send('Name one fish that lives on a coral reef.')
    expect(fetchFn.calls[1].body.agent).toBe('tutor')
    expect(chat.state.status).toBe('done')
  })

  it("is never another agent's conversation under the same name", () => {
    site()
    const tutor = openConversation('study', { agent: 'tutor' })
    expect(openConversation('study', { agent: 'tutor' })).toBe(tutor)
    expect(openConversation('study')).not.toBe(tutor)
  })

  it('names default by naming none', async () => {
    const fetchFn = site('the door, to the tutor')
    expect(openConversation('plain', { agent: 'default' }).agent).toBeNull()
    await readAgent({ agent: 'tutor' })
    expect(fetchFn.calls[0].query).toEqual({ agent: 'tutor' })
  })

  it('refuses a name that is no agent\'s', () => {
    site()
    expect(() => openConversation('study', { agent: 'a tutor' })).toThrow(expect.objectContaining({ kind: 'invalid' }))
  })

  it("lists the member's conversations with the agent named, and default's apart", async () => {
    site('the member’s conversations, the tutor’s among them', 'the member’s conversations, the tutor’s among them')
    const tutor = await listConversations({ agent: 'tutor' })
    expect(tutor.conversations.map((c) => c.id)).toContain(SAVED)
    expect((await listConversations()).conversations.map((c) => c.id)).not.toContain(SAVED)
  })
})
