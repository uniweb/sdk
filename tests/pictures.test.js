/**
 * `pictureTool` (`src/pictures.js`): the choices made into its input, a picture drawn and uploaded as
 * the member, the refusal where the owner holds no key for pictures, and a conversation that sends
 * the tool only to a member whose agent may draw. On the tape `solution-agent-pictures`, and a
 * message from `solution-agent`.
 */
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { AGENT_REASON, openConversation, UniwebError } from '../src/index.js'
import { pictureTool } from '../src/agent-tools.js'
import { LOOKUP } from '../recorder/agent.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const pictures = tape('solution-agent-pictures')
const all = { scenario: 'solution-agent-pictures', steps: [...pictures.steps, ...tape('solution-agent').steps] }
const step = (label) => all.steps.find((s) => s.label === label)
const MEMBER = Object.freeze({ status: 'authenticated', viewer: Object.freeze({ account: Object.freeze({ uuid: 'member' }) }), error: null })
const ASKED = step('a picture drawn').request.body
const tools = () => ({
  lookup_word: { description: LOOKUP.description, input_schema: LOOKUP.input_schema, run: async () => '' },
  draw_picture: pictureTool,
})

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const client = getClient()
  client.session = MEMBER
  client.fetchFn = answering(all, ...labels)
  return client.fetchFn
}

beforeEach(() => vi.stubGlobal('__FOUNDATION_SCOPE__', null))
afterEach(() => vi.unstubAllGlobals())

describe('pictureTool', () => {
  it('is a tool that uses pictures, its run with it', () => {
    expect(pictureTool).toMatchObject({ uses: 'pictures', description: expect.any(String) })
    expect(typeof pictureTool.run).toBe('function')
    expect(Object.isFrozen(pictureTool)).toBe(true)
  })

  it('takes a description, with the aspect ratios and formats the engine offers', async () => {
    site('the choices')
    const choices = step('the choices').response.body
    const schema = await pictureTool.input_schema()
    expect(schema).toMatchObject({ type: 'object', required: ['description'], additionalProperties: false })
    expect(schema.properties.aspect_ratio.enum).toEqual(choices.aspect_ratios)
    expect(schema.properties.format.enum).toEqual(choices.formats)
  })

  it('draws the picture, uploads it as the member, and answers where it is served', async () => {
    const fetchFn = site('a picture drawn', 'the picture planned', "the picture's bytes")
    const answer = await pictureTool.run(ASKED, {})
    const slot = step('the picture planned').response.body.uploads[0]
    expect(fetchFn.calls[0]).toMatchObject({ method: 'POST', path: '/solution-agent/pictures/draw', body: ASKED })
    expect(fetchFn.calls[1].body.entity).toBeUndefined()
    expect(answer).toEqual({ url: slot.serve_url, type: step('a picture drawn').response.body.picture.mime_type })
    expect(fetchFn.left()).toBe(0)
  })

  it('is refused pictures_unavailable where the owner holds no key for pictures', async () => {
    site('a picture, with no key for pictures')
    const error = await pictureTool.run(ASKED, {}).catch((e) => e)
    expect(error).toBeInstanceOf(UniwebError)
    expect(error.reason).toBe(AGENT_REASON.picturesUnavailable)
  })
})

describe('a conversation with pictureTool', () => {
  it('sends it to a member whose agent may draw', async () => {
    const fetchFn = site('the door, with a key for pictures', 'the choices', 'a message, streamed')
    await openConversation('drawing', { tools: tools() }).send('Hello.')
    expect(fetchFn.calls[2].body.request.tools.map((tool) => tool.name)).toEqual(['lookup_word', 'draw_picture'])
  })

  it('leaves it out where the owner holds no key for pictures', async () => {
    const fetchFn = site('the door, with no key for pictures', 'a message, streamed')
    await openConversation('drawing', { tools: tools() }).send('Hello.')
    expect(fetchFn.calls[1].body.request.tools.map((tool) => tool.name)).toEqual(['lookup_word'])
  })
})
