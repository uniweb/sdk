import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { openConversation } from '../src/index.js'
import { loadedMarkdownReader, markdownReader } from '../src/markdown.js'
import { replyOf } from '../recorder/agent.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

// A file of its own, so the Markdown reader is loaded only by what these do, in this order.
const agentTape = tape('solution-agent')
const step = agentTape.steps.find((s) => s.label === 'a message, streamed')
const SAID = replyOf(step.response.body)
  .content.filter((b) => b.type === 'text')
  .map((b) => b.text)
  .join('')
const MEMBER = Object.freeze({ status: 'authenticated', viewer: Object.freeze({ account: Object.freeze({ uuid: 'member' }) }), error: null })
const FISH = 'Name one fish that lives on a coral reef.'

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const client = getClient()
  client.session = MEMBER
  client.fetchFn = answering(agentTape, 'a message, streamed')
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe("the agent's words as rich text", () => {
  it('are not read for a page that does not ask, which loads no reader', async () => {
    const chat = openConversation('plain')
    await chat.send(FISH)
    expect(chat.state.turns.at(-1)).toEqual({ kind: 'agent', text: SAID, streaming: false })
    expect(loadedMarkdownReader()).toBe(null)
  })

  it('are null until the reader has loaded, as the first message loads it, and the turns are shown again with them', async () => {
    expect(loadedMarkdownReader()).toBe(null)
    const chat = openConversation('rich', { richText: true })
    const shown = []
    // Each agent turn as it was shown, and whether the reader had loaded by then.
    chat.subscribe(() => {
      const last = chat.state.turns.at(-1)
      if (last?.kind === 'agent') shown.push({ turn: last, loaded: loadedMarkdownReader() !== null })
    })
    await chat.send(FISH)
    const read = await markdownReader()

    for (const { turn, loaded } of shown) expect(turn.richText).toEqual(loaded ? read(turn.text) : null)
    expect(chat.state.turns.at(-1)).toEqual({ kind: 'agent', text: SAID, richText: read(SAID), streaming: false })
    expect(read(SAID)).toMatchObject({ type: 'doc', content: expect.any(Array) })
  })
})
