import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetViewer, getClient } from '../src/client.js'
import { Handles } from '../src/handles.js'
import { AGENT_REASON, openConversation, readAgent, UniwebError } from '../src/index.js'
import { BLUE_JPEG, LOOKUP, pdfOf, replyOf, squareOf } from '../recorder/agent.js'
import { markdownReader } from '../src/markdown.js'
import { withoutPrivateData } from '../src/media/private-data.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

/** The agent's three tapes, as one: their labels are their own. */
const all = { scenario: 'solution-agent', steps: ['solution-agent', 'solution-agent-off', 'solution-agent-limits'].flatMap((name) => tape(name).steps) }
const step = (label) => all.steps.find((s) => s.label === label)
/** What the tape's request sent the engine. */
const sent = (label) => step(label).request.body.request
/** The words of the reply a step streamed. */
const said = (label) => replyOf(step(label).response.body).content.filter((b) => b.type === 'text').map((b) => b.text).join('')

const MEMBER = Object.freeze({ status: 'authenticated', viewer: Object.freeze({ account: Object.freeze({ uuid: 'member' }) }), error: null })
const FISH = 'Name one fish that lives on a coral reef.'
const SYSTEM = sent('a message the model answers with a tool call, streamed').system
const QUESTION = sent('a message the model answers with a tool call, streamed').messages[0].content[0].text
const lookup = (run) => ({ lookup_word: { description: LOOKUP.description, input_schema: LOOKUP.input_schema, run } })

/** A site with an engine and a member signed in, its engine answering from the tapes in order. */
function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const client = getClient()
  client.session = MEMBER
  client.fetchFn = answering(all, ...labels)
  return client.fetchFn
}

/** The answers as a network gives them: a stream a frame at a time, failing once its request is stopped. */
function slowly(fetchFn) {
  async function slow(url, init = {}) {
    const res = await fetchFn(url, init)
    if (!/event-stream/.test(res.headers.get('content-type') ?? '')) return res
    const frames = (await res.text()).split(/(?<=\n\n)/)
    const encoder = new TextEncoder()
    const body = new ReadableStream({
      async pull(controller) {
        await new Promise((done) => setTimeout(done, 1))
        if (init.signal?.aborted) controller.error(init.signal.reason)
        else if (frames.length) controller.enqueue(encoder.encode(frames.shift()))
        else controller.close()
      },
    })
    return new Response(body, { status: res.status, headers: res.headers })
  }
  getClient().fetchFn = Object.assign(slow, { calls: fetchFn.calls })
  return fetchFn
}

/**
 * The answers as a network gives them when the connection drops: the first stream's first `kept`
 * frames, or `frames` in their place, then a failure, as a reply broken off; every answer after it
 * whole.
 */
function breaking(fetchFn, kept, frames) {
  let broken = false
  async function cut(url, init = {}) {
    const res = await fetchFn(url, init)
    if (broken || !/event-stream/.test(res.headers.get('content-type') ?? '')) return res
    broken = true
    const left = frames ?? (await res.text()).split(/(?<=\n\n)/).slice(0, kept)
    const encoder = new TextEncoder()
    const body = new ReadableStream({
      pull(controller) {
        if (left.length) controller.enqueue(encoder.encode(left.shift()))
        else controller.error(new TypeError('terminated'))
      },
    })
    return new Response(body, { status: res.status, headers: res.headers })
  }
  getClient().fetchFn = Object.assign(cut, { calls: fetchFn.calls })
  return fetchFn
}

/** A stream a step recorded, as its events, each `{ event, data }`. */
const eventsIn = (label) =>
  step(label)
    .response.body.split('\n\n')
    .filter(Boolean)
    .map((frame) => ({ event: frame.match(/^event: (.*)$/m)[1], data: JSON.parse(frame.match(/^data: (.*)$/m)[1]) }))
/** An event as a stream carries it. */
const frameOf = ({ event, data }) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

/** What `sending` comes to, the pauses before each call made again run at once. */
async function pausing(sending) {
  let settled = false
  sending.then(
    () => (settled = true),
    () => (settled = true),
  )
  for (let i = 0; !settled && i < 100; i += 1) await vi.advanceTimersByTimeAsync(500)
  return sending
}

const kinds = (chat) => chat.state.turns.map((turn) => turn.kind)

/** Markdown as stored rich text, by the reader the conversation reads the agent's words with, loaded first. */
let rich
beforeAll(async () => {
  rich = await markdownReader()
})
const file = (bytes, name, type) => new File([bytes], name, { type })

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the agent, as its owner offers it', () => {
  it('is ready for a member the owner admitted, with the tools, model and credits it names', async () => {
    site('the door, to a member the owner admitted')
    const { status, agent } = await readAgent()
    expect(status).toBe('ready')
    expect(agent).toMatchObject({ tools: ['lookup_word'], model: expect.any(String), credits: { period: expect.any(String), used: expect.any(Number), allowance: expect.any(Number) } })
  })

  it('is forbidden to a member the owner did not admit, with no credits', async () => {
    site('the door, to a member the owner did not admit')
    expect(await readAgent()).toMatchObject({ status: 'forbidden', agent: { credits: null } })
  })

  it('is none while the owner has it off', async () => {
    site('the door, while the owner has it off')
    expect((await readAgent()).status).toBe('none')
  })

  it('is absent to a visitor not signed in, whose session ends', async () => {
    site('the door, to a visitor not signed in')
    expect(await readAgent()).toEqual({ status: 'absent', agent: null })
    expect(getClient().session.status).toBe('anonymous')
  })

  it('is absent on a site with no engine, asking nothing', async () => {
    globalThis.uniweb = undefined
    createUniweb(WITHOUT_ENGINE)
    const fetchFn = (getClient().fetchFn = answering(all))
    expect(await readAgent()).toEqual({ status: 'absent', agent: null })
    expect(fetchFn.calls).toHaveLength(0)
  })

  it("says the member's own month, never the site's", async () => {
    site("the door, the member's month spent", "the door, the site's month spent")
    const mine = (await readAgent()).agent.credits
    expect(mine.used).toBeGreaterThanOrEqual(mine.allowance)
    const site_ = (await readAgent()).agent.credits
    expect(site_.used).toBeLessThan(site_.allowance)
  })
})

describe('a conversation', () => {
  it("holds the agent's words as rich text too, where the page asks, as far as they came each time", async () => {
    slowly(site('a message, streamed'))
    const chat = openConversation('rich', { richText: true })
    const grew = []
    chat.subscribe(() => {
      const last = chat.state.turns.at(-1)
      if (last?.kind === 'agent') grew.push(last)
    })
    await chat.send(FISH)
    expect(chat.state.turns.at(-1)).toEqual({ kind: 'agent', text: said('a message, streamed'), richText: rich(said('a message, streamed')), streaming: false })
    expect(grew.filter((turn) => turn.streaming).length).toBeGreaterThan(1)
    for (const turn of grew) expect(turn.richText).toEqual(rich(turn.text))
  })

  it("sends the member's words, and streams the agent's reply with what it cost", async () => {
    const fetchFn = slowly(site('a message, streamed'))
    const chat = openConversation('fish')
    const grew = []
    chat.subscribe(() => {
      const last = chat.state.turns.at(-1)
      if (last?.kind === 'agent') grew.push(last)
    })
    await chat.send(`  ${FISH} `)
    expect(chat.state.status).toBe('done')
    expect(chat.state.turns).toEqual([
      { kind: 'member', text: FISH, files: [] },
      { kind: 'agent', text: said('a message, streamed'), streaming: false },
    ])
    expect(grew.some((turn) => turn.streaming && turn.text.length < said('a message, streamed').length)).toBe(true)
    expect(chat.state.credits).toMatchObject({ charged: expect.any(Number), used: expect.any(Number), allowance: expect.any(Number) })
    // No tools, so the agent's offer isn't read; the model is the owner's, so none is named; and the
    // call asks the provider to keep it cached for an hour.
    expect(fetchFn.calls).toHaveLength(1)
    expect(fetchFn.calls[0].body).toEqual({
      request: { messages: [{ role: 'user', content: [{ type: 'text', text: FISH }] }], stream: true, cache_control: { type: 'ephemeral', ttl: '1h' } },
    })
    expect(fetchFn.calls[0].headers.accept).toBe('text/event-stream')
  })

  it("runs the tool the agent asks for, as the page gives it, and sends the reply back as it came", async () => {
    const fetchFn = site('the door, to a member the owner admitted', 'a message the model answers with a tool call, its input streamed as written', "the tool's answer, streamed")
    const definition = 'a ridge of rock, sand or coral near the surface of the sea.'
    const run = vi.fn(async ({ word }) => `${word}: ${definition}`)
    const chat = openConversation('glossary', { instructions: SYSTEM, tools: lookup(run), maxTokens: 2048 })
    await chat.send(QUESTION)
    expect(run).toHaveBeenCalledWith({ word: 'reef' }, { signal: expect.any(AbortSignal), handles: expect.any(Handles), files: new Map(), confirm: expect.any(Function), title: expect.any(Function), agent: null })
    const [, first, second] = fetchFn.calls
    // What the tape shows the engine taking, to the key.
    expect(first.body.request).toEqual(sent('a message the model answers with a tool call, its input streamed as written'))
    const recorded = sent("the tool's answer, streamed").messages
    const call = replyOf(step('a message the model answers with a tool call, its input streamed as written').response.body).content[0]
    expect(second.body.request.messages).toEqual([
      recorded[0],
      { role: 'assistant', content: [call] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, content: `reef: ${definition}` }] },
    ])
    expect(second.body.request.tools).toEqual(first.body.request.tools)
    expect(kinds(chat)).toEqual(['member', 'tool', 'agent'])
    expect(chat.state.turns[1]).toEqual({ kind: 'tool', id: call.id, name: 'lookup_word', input: { word: 'reef' }, status: 'done', answer: `reef: ${definition}`, problems: null })
    expect(chat.state.turns[2].text).toBe(said("the tool's answer, streamed"))
  })

  it("shows a tool's input as the agent writes it, then the tool at work", async () => {
    slowly(site('the door, to a member the owner admitted', 'a message the model answers with a tool call, its input streamed as written', "the tool's answer, streamed"))
    const states = []
    const chat = openConversation('glossary', { tools: lookup(async () => 'reef: a ridge.') })
    chat.subscribe(() => {
      const tool = chat.state.turns.find((turn) => turn.kind === 'tool')
      if (tool && states.at(-1)?.status !== tool.status) states.push(tool)
    })
    await chat.send(QUESTION)
    expect(states.map((s) => s.status)).toEqual(['writing', 'asked', 'working', 'done'])
    expect(states[0]).toMatchObject({ input: null, written: expect.any(Number) })
    expect(states[1].input).toEqual({ word: 'reef' })
  })

  it('sends a schema a tool makes when the first message fixes the tools, made once and checked against', async () => {
    const fetchFn = site('the door, to a member the owner admitted', 'a message the model answers with a tool call, its input streamed as written', "the tool's answer, streamed")
    const made = vi.fn(async () => LOOKUP.input_schema)
    const run = vi.fn(async ({ word }) => `${word}: a ridge.`)
    const chat = openConversation('glossary', { instructions: SYSTEM, tools: { lookup_word: { description: LOOKUP.description, input_schema: made, run } }, maxTokens: 2048 })
    expect(made).not.toHaveBeenCalled()
    await chat.send(QUESTION)
    expect(made).toHaveBeenCalledTimes(1)
    expect(fetchFn.calls[1].body.request).toEqual(sent('a message the model answers with a tool call, its input streamed as written'))
    expect(fetchFn.calls[2].body.request.tools).toEqual(fetchFn.calls[1].body.request.tools)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('refuses a message whose tool makes no schema, keeping it to ask again', async () => {
    site('the door, to a member the owner admitted')
    const chat = openConversation('glossary', { tools: { lookup_word: { description: LOOKUP.description, input_schema: async () => null, run: async () => '' } } })
    await expect(chat.send(QUESTION)).rejects.toMatchObject({ kind: 'invalid', title: 'Tool Input' })
    expect(chat.state).toMatchObject({ status: 'error', turns: [{ kind: 'member', text: QUESTION }] })
  })

  it('sends only the tools the owner offers', async () => {
    const fetchFn = site('the door, to a member the owner admitted', 'a message, streamed')
    const tools = { ...lookup(async () => ''), delete_course: { description: 'Delete a course.', run: async () => '' } }
    await openConversation('fish', { tools }).send(FISH)
    expect(fetchFn.calls[1].body.request.tools.map((tool) => tool.name)).toEqual(['lookup_word'])
  })

  it("answers an input that doesn't fit the tool's schema with its problems, never running the tool", async () => {
    const fetchFn = site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, streamed")
    const run = vi.fn()
    const strict = { ...LOOKUP.input_schema, properties: { word: { type: 'string', maxLength: 3 } }, additionalProperties: false }
    const chat = openConversation('glossary', { tools: { lookup_word: { description: LOOKUP.description, input_schema: strict, run } } })
    await chat.send(QUESTION)
    expect(run).not.toHaveBeenCalled()
    const [result] = fetchFn.calls[2].body.request.messages.at(-1).content
    expect(result).toMatchObject({ type: 'tool_result', is_error: true })
    expect(result.content).toBe("Not run: the input doesn't fit this tool's input_schema. Correct these, then call it again:\n- word: is 4 characters long, more than 3")
    expect(chat.state.turns[1]).toMatchObject({ kind: 'tool', status: 'error', answer: result.content, problems: ['word: is 4 characters long, more than 3'] })
  })

  it('shows the problems a tool throws on its turn, and tells the agent them after its message', async () => {
    const fetchFn = site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, an error, streamed")
    const refuse = async () => {
      throw Object.assign(new Error('Not drafted.'), { problems: ['modules[1].title: is required', 'weeks: is 0,\nwhere 1 or more is expected', ''] })
    }
    const chat = openConversation('glossary', { instructions: SYSTEM, tools: lookup(refuse) })
    await chat.send(QUESTION)
    const problems = ['modules[1].title: is required', 'weeks: is 0, where 1 or more is expected']
    const told = `Not drafted. Correct these, then call it again:\n- ${problems.join('\n- ')}`
    expect(fetchFn.calls[2].body.request.messages.at(-1).content[0]).toMatchObject({ type: 'tool_result', is_error: true, content: told })
    expect(chat.state.turns[1]).toMatchObject({ status: 'error', answer: told, problems })
  })

  it('tells a thrown message that names its problems as it is, and leads them with one ending in a colon', async () => {
    const asked = (error) => {
      const fetchFn = site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, an error, streamed")
      const chat = openConversation('glossary', {
        instructions: SYSTEM,
        tools: lookup(async () => {
          throw error
        }),
      })
      return chat.send(QUESTION).then(() => ({ told: fetchFn.calls[2].body.request.messages.at(-1).content[0].content, turn: chat.state.turns[1] }))
    }
    const whole = Object.assign(new Error('Not added. Fix these first:\n- title: is required'), { problems: ['title: is required'] })
    expect(await asked(whole)).toMatchObject({ told: whole.message, turn: { problems: ['title: is required'] } })
    const led = Object.assign(new Error('Not added. Fix these first:'), { problems: ['title: is required'] })
    expect((await asked(led)).told).toBe('Not added. Fix these first:\n- title: is required')
    const bare = Object.assign(new Error(''), { problems: ['title: is required'] })
    expect((await asked(bare)).told).toBe('Not done. Correct these, then call it again:\n- title: is required')
  })

  it('shows no problems for a refusal that names none', async () => {
    site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, an error, streamed")
    const chat = openConversation('glossary', {
      instructions: SYSTEM,
      tools: lookup(async () => {
        throw Object.assign(new Error('The glossary is closed.'), { problems: [] })
      }),
    })
    await chat.send(QUESTION)
    expect(chat.state.turns[1]).toMatchObject({ status: 'error', answer: 'The glossary is closed.', problems: null })
  })

  it("tells the agent a tool's refusal in words, as an error", async () => {
    const fetchFn = site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, an error, streamed")
    const refuse = async () => {
      throw new UniwebError({ status: 403, title: 'Forbidden', detail: 'the glossary is closed to this member.' })
    }
    const chat = openConversation('glossary', { instructions: SYSTEM, tools: lookup(refuse) })
    await chat.send(QUESTION)
    expect(fetchFn.calls[2].body.request.messages.at(-1)).toEqual(sent("the tool's answer, an error, streamed").messages.at(-1))
    expect(chat.state.turns[1]).toMatchObject({ status: 'error', answer: 'Refused (forbidden): the glossary is closed to this member.' })
    expect(chat.state.status).toBe('done')
  })

  it("shows the agent's thinking when asked, and sends it back with its signature", async () => {
    const fetchFn = site('a message with its thinking summarized, streamed', 'a message after a reply with its thinking, streamed')
    const chat = openConversation('depth', { showThinking: true, maxTokens: 1024 })
    await chat.send(sent('a message with its thinking summarized, streamed').messages[0].content[0].text)
    expect(kinds(chat)).toEqual(['member', 'thinking', 'agent'])
    expect(fetchFn.calls[0].body.request).toEqual(sent('a message with its thinking summarized, streamed'))
    await chat.send('And for an advanced diver?')
    expect(fetchFn.calls[1].body.request).toEqual(sent('a message after a reply with its thinking, streamed'))
  })

  it('asks for the effort it is given', async () => {
    const fetchFn = site('a message at a lower effort, streamed')
    await openConversation('fish', { effort: 'low' }).send(FISH)
    expect(fetchFn.calls[0].body.request.output_config).toEqual(sent('a message at a lower effort, streamed').output_config)
  })

  it('notes a reply cut off at its bound', async () => {
    const fetchFn = site('a message cut off at its bound, streamed')
    const chat = openConversation('reef', { maxTokens: 16 })
    await chat.send('Describe a coral reef in three sentences.')
    expect(fetchFn.calls[0].body.request.max_tokens).toBe(16)
    expect(chat.state.turns.at(-1)).toEqual({ kind: 'note', note: 'cut-off' })
    expect(chat.state.turns.at(-2)).toMatchObject({ kind: 'agent', text: said('a message cut off at its bound, streamed'), streaming: false })
  })

  it('leaves a declined reply, and the message it answered, out of the conversation', async () => {
    // The provider documents `refusal` for a reply its safeguards decline; no tape shows one, so a
    // recorded reply stands in, its stop reason that one.
    const fetchFn = site('a message, streamed', 'a message, streamed')
    const declined = step('a message, streamed').response.body.replace('"stop_reason":"end_turn"', '"stop_reason":"refusal"')
    const replay = getClient().fetchFn
    let first = true
    getClient().fetchFn = Object.assign(
      async (url, init) => {
        const res = await replay(url, init)
        if (!first) return res
        first = false
        return new Response(declined, { status: 200, headers: res.headers })
      },
      { calls: fetchFn.calls },
    )
    const chat = openConversation('fish')
    await chat.send('Something it declines.')
    expect(chat.state.turns.at(-1)).toEqual({ kind: 'note', note: 'declined' })
    await chat.send(FISH)
    expect(fetchFn.calls[1].body.request.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: FISH }] }])
  })

  it('keeps what the agent did when a reply after a tool is declined, and answers the call with the next message', async () => {
    // As above, a recorded reply stands in for a declined one, after the tool's answer.
    const fetchFn = site(
      'the door, to a member the owner admitted',
      'a message the model answers with a tool call, streamed',
      "the tool's answer, streamed",
      "the tool's answer with the member's words after it, streamed",
    )
    const declined = step("the tool's answer, streamed").response.body.replace('"stop_reason":"end_turn"', '"stop_reason":"refusal"')
    const replay = getClient().fetchFn
    getClient().fetchFn = Object.assign(
      async (url, init) => {
        const res = await replay(url, init)
        return fetchFn.calls.length === 3 ? new Response(declined, { status: 200, headers: res.headers }) : res
      },
      { calls: fetchFn.calls },
    )
    const chat = openConversation('glossary', { tools: lookup(async ({ word }) => `${word}: a ridge.`) })
    await chat.send(QUESTION)
    expect(kinds(chat)).toEqual(['member', 'tool', 'agent', 'note'])
    expect(chat.state.turns[1]).toMatchObject({ status: 'done', answer: 'reef: a ridge.' })
    expect(chat.state.turns.at(-1)).toEqual({ kind: 'note', note: 'declined' })
    await chat.send('Go on.')
    const call = replyOf(step('a message the model answers with a tool call, streamed').response.body).content.find((b) => b.type === 'tool_use')
    // The member's question and the agent's call stay; the results the declined reply read are not
    // in the conversation, and the call is answered so.
    expect(fetchFn.calls[3].body.request.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: QUESTION }] },
      { role: 'assistant', content: fetchFn.calls[2].body.request.messages[1].content },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: call.id,
            content: 'This call’s result is not in the conversation, so whether it did its work is unknown: check before doing it again.',
            is_error: true,
          },
          { type: 'text', text: 'Go on.' },
        ],
      },
    ])
  })
})

describe('a tool that holds its work for the member to confirm', () => {
  /** A conversation whose tool asks the member to confirm, answered as `answer` says once its turn is held. */
  function held(answer) {
    const fetchFn = site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, streamed")
    const run = vi.fn(async ({ word }, { confirm }) => ((await confirm({ define: word })) ? `${word}: a ridge.` : `Not looked up: the member cancelled it.`))
    const chat = openConversation('glossary', { tools: lookup(run) })
    const seen = []
    chat.subscribe(() => {
      const tool = chat.state.turns.find((turn) => turn.kind === 'tool')
      if (tool && seen.at(-1) !== tool.status) {
        seen.push(tool.status)
        if (tool.status === 'held') answer(chat, tool)
      }
    })
    return { fetchFn, run, chat, seen }
  }

  it('shows what it holds until the member confirms it, then runs on', async () => {
    const { fetchFn, chat, seen } = held((chat, tool) => setTimeout(() => chat.confirm(tool.id), 1))
    await chat.send(QUESTION)
    expect(seen).toEqual(['writing', 'asked', 'working', 'held', 'working', 'done'])
    expect(chat.state.turns[1]).toMatchObject({ kind: 'tool', status: 'done', held: { define: 'reef' }, confirmed: true, answer: 'reef: a ridge.' })
    expect(fetchFn.calls[2].body.request.messages.at(-1).content[0]).toMatchObject({ type: 'tool_result', content: 'reef: a ridge.' })
  })

  it('tells the tool when the member cancels, and the agent what the tool says of it', async () => {
    const { fetchFn, chat } = held((chat, tool) => setTimeout(() => chat.cancel(tool.id), 1))
    await chat.send(QUESTION)
    expect(chat.state.turns[1]).toMatchObject({ status: 'done', held: { define: 'reef' }, confirmed: false, answer: 'Not looked up: the member cancelled it.' })
    expect(fetchFn.calls[2].body.request.messages.at(-1).content[0].content).toBe('Not looked up: the member cancelled it.')
  })

  it("takes the member's message as their answer: the work cancelled, and the message after the tool's answer", async () => {
    const words = 'Make it a ridge of coral instead.'
    let sending
    const { fetchFn, chat } = held((chat) => setTimeout(() => (sending = chat.send(words)), 1))
    await chat.send(QUESTION)
    await sending
    expect(chat.state.status).toBe('done')
    expect(chat.state.turns.slice(1, 3)).toMatchObject([
      { kind: 'tool', status: 'done', confirmed: false, answer: 'Not looked up: the member cancelled it.' },
      { kind: 'member', text: words, files: [] },
    ])
    expect(fetchFn.calls[2].body.request.messages.at(-1).content).toMatchObject([
      { type: 'tool_result', content: 'Not looked up: the member cancelled it.' },
      { type: 'text', text: words },
    ])
  })

  it("declines what the turn's tools would hold after the member's message, too", async () => {
    let sending
    const answers = []
    site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, streamed")
    const chat = openConversation('glossary', {
      tools: lookup(async ({ word }, { confirm }) => {
        answers.push(await confirm({ define: word }), await confirm({ spell: word }))
        return 'Not looked up: the member cancelled it.'
      }),
    })
    chat.subscribe(() => {
      if (!sending && chat.state.turns.some((turn) => turn.kind === 'tool' && turn.status === 'held')) sending = chat.send('Never mind.')
    })
    await chat.send(QUESTION)
    await sending
    expect(answers).toEqual([false, false])
  })

  it('still refuses a message while the agent answers and nothing is held', async () => {
    const run = vi.fn(async () => {
      await expect(chat.send('And another?')).rejects.toMatchObject({ kind: 'invalid' })
      return 'reef: a ridge.'
    })
    site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, streamed")
    const chat = openConversation('glossary', { tools: lookup(run) })
    await chat.send(QUESTION)
    expect(run).toHaveBeenCalled()
    expect(chat.state.status).toBe('done')
  })

  it('confirms nothing for a member who stops instead', async () => {
    let confirmed
    site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed')
    const chat = openConversation('glossary', {
      tools: lookup(async (input, { confirm }) => {
        confirmed = await confirm({ define: input.word })
        return 'never sent'
      }),
    })
    chat.subscribe(() => {
      if (chat.state.turns.some((turn) => turn.kind === 'tool' && turn.status === 'held')) chat.stop()
    })
    await chat.send(QUESTION)
    expect(confirmed).toBe(false)
    expect(chat.state.turns.slice(-2)).toMatchObject([
      { kind: 'tool', status: 'stopped', confirmed: false, answer: 'The member stopped the work while this waited for them to confirm it, so they did not confirm it.' },
      { kind: 'note', note: 'stopped' },
    ])
    // An answer after the stop finds nothing held.
    chat.confirm(chat.state.turns[1].id)
    expect(chat.state.turns[1].confirmed).toBe(false)
  })
})

describe("a member's files", () => {
  const png = Buffer.from(squareOf(32, [220, 30, 30]), 'base64')
  const jpeg = Buffer.from(BLUE_JPEG, 'base64')
  const latin1 = (bytes) => Buffer.from(bytes).toString('latin1')
  /** The private values the media fixtures carry, as they appear in their bytes. */
  const PRIVATE = ['TestCam', 'Test Lens', '45.4215', '45,25']
  /**
   * A block as the tape sent it, a picture as the SDK sends it: the recorded JPEG carries EXIF and
   * IPTC data, which the SDK leaves out, its pixels untouched.
   */
  const withoutPrivate = (block) =>
    block.type === 'image'
      ? { ...block, source: { ...block.source, data: Buffer.from(withoutPrivateData(new Uint8Array(Buffer.from(block.source.data, 'base64')), 'jpeg')).toString('base64') } }
      : block

  it.each([
    ['a picture', 'a message with a picture, streamed', () => file(png, 'square.png', 'image/png'), 'picture'],
    ['a JPEG picture', 'a message with a JPEG picture, streamed', () => file(jpeg, 'square.jpg', 'image/jpeg'), 'picture'],
    ['a PDF', 'a message with a PDF, streamed', () => file(Buffer.from(pdfOf('Coral grows about one centimetre a year.'), 'base64'), 'notes.pdf', 'application/pdf'), 'pdf'],
    ['a text', 'a message with a text, streamed', () => file(sent('a message with a text, streamed').messages[0].content[0].source.data, 'plan.txt', 'text/plain'), 'text'],
  ])('go as the engine takes %s', async (_, label, made, kind) => {
    const fetchFn = site(label)
    const chat = openConversation('files')
    const picked = made()
    const recorded = sent(label).messages[0].content
    await chat.send(recorded.at(-1).text, { files: [picked] })
    expect(fetchFn.calls[0].body.request.messages[0].content).toEqual(recorded.map(withoutPrivate))
    expect(chat.state.turns[0].files).toEqual([{ name: picked.name, kind, file: picked }])
  })

  it('a picture sent as it is goes without its location and camera data', async () => {
    const fetchFn = site('a message with a JPEG picture, streamed')
    const photo = new Uint8Array(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'media', 'upright.jpg')))
    expect(PRIVATE.filter((s) => latin1(photo).includes(s))).toEqual(['TestCam', 'Test Lens'])
    await openConversation('files').send('What is it?', { files: [file(photo, 'upright.jpg', 'image/jpeg')] })
    const sentBytes = Buffer.from(fetchFn.calls[0].body.request.messages[0].content[1].source.data, 'base64')
    expect(PRIVATE.filter((s) => latin1(sentBytes).includes(s))).toEqual([])
    expect(sentBytes.length).toBeLessThan(photo.length)
  })

  it('are read by their bytes, never their name', async () => {
    const fetchFn = site('a message with a picture, streamed')
    await openConversation('files').send('What colour is this square?', { files: [file(png, 'notes.txt', 'text/plain')] })
    const [named, picture] = fetchFn.calls[0].body.request.messages[0].content
    expect(named).toEqual({ type: 'text', text: 'Attached "notes.txt":' })
    expect(picture.type).toBe('image')
  })

  it('are each named once in the conversation, which a tool is given them by', async () => {
    const fetchFn = site(
      'the door, to a member the owner admitted',
      'a message with a picture, streamed',
      'a message the model answers with a tool call, its input streamed as written',
      "the tool's answer, streamed",
    )
    const run = vi.fn(async ({ word }, { files }) => `${word}: ${[...files.keys()].join(', ')}`)
    const chat = openConversation('named', { tools: lookup(run) })
    await chat.send('What colour are these squares?', { files: [file(png, 'square.png', 'image/png'), file(png, 'square.png', 'image/png')] })
    const content = fetchFn.calls[1].body.request.messages[0].content
    expect(content.filter((block) => block.type === 'text').map((block) => block.text)).toEqual([
      'Attached "square.png":',
      'Attached "square (2).png":',
      'What colour are these squares?',
    ])
    const text = file(sent('a message with a text, streamed').messages[0].content[0].source.data, 'square.png', 'text/plain')
    await chat.send(QUESTION, { files: [text] })
    // A PDF or a text is titled with its name, the picture before it having taken the file's own.
    expect(fetchFn.calls[2].body.request.messages.at(-1).content[0]).toMatchObject({ type: 'document', title: 'square (3).png' })
    expect(chat.state.turns.filter((turn) => turn.kind === 'member').flatMap((turn) => turn.files.map((each) => each.name))).toEqual(['square.png', 'square (2).png', 'square (3).png'])
    const [, { files }] = run.mock.calls[0]
    expect([...files.keys()]).toEqual(['square.png', 'square (2).png', 'square (3).png'])
    expect(files.get('square (3).png')).toEqual({ name: 'square (3).png', kind: 'text', file: text })
  })

  it("are refused before anything is sent when the agent doesn't read them", async () => {
    const fetchFn = site()
    const chat = openConversation('files')
    const zip = file(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0xfe, 0x00, 0x01]), 'notes.zip', 'application/zip')
    await expect(chat.send('Read this.', { files: [zip] })).rejects.toMatchObject({ kind: 'invalid', status: 0, extensions: { file: 'notes.zip' } })
    await expect(chat.send('Read this.', { files: [file(new Uint8Array(0), 'empty.txt', 'text/plain')] })).rejects.toMatchObject({ kind: 'invalid' })
    expect(fetchFn.calls).toHaveLength(0)
    expect(chat.state).toMatchObject({ status: 'error', turns: [] })
  })
})

describe("the engine's refusals", () => {
  it.each([
    ['a message offering a tool the owner does not', { kind: 'invalid', status: 400, reason: AGENT_REASON.toolNotAllowed, extensions: { tool: 'delete_course' } }],
    ['a message from a member the owner did not admit', { kind: 'forbidden', status: 403, reason: AGENT_REASON.notAllowed }],
    ['a message, while the owner has it off', { kind: 'unavailable', status: 503 }],
    ["a message past the member's month", { kind: 'spent', status: 402, reason: AGENT_REASON.creditsSpent, extensions: { limit: 'member' } }],
    ["a message past the site's month", { kind: 'spent', status: 402, reason: AGENT_REASON.creditsSpent, extensions: { limit: 'site' } }],
    ['a message from a visitor not signed in', { kind: 'auth', status: 401 }],
  ])('%s', async (label, error) => {
    site(label)
    const chat = openConversation('refused')
    await expect(chat.send('Hello.')).rejects.toMatchObject(error)
    expect(chat.state).toMatchObject({ status: 'error', error })
    expect(kinds(chat)).toEqual(['member'])
    // None of these is changed by a moment: asking again won't bring an answer.
    expect(chat.state.canRetry).toBe(false)
  })

  it('a conversation past the size the engine takes, which leaves the message out', async () => {
    const fetchFn = site('a message past the size the engine takes', 'a message, streamed')
    const chat = openConversation('large')
    const picture = () => file(Buffer.from(squareOf(32, [220, 30, 30]), 'base64'), 'square.png', 'image/png')
    await expect(chat.send('A very long message.', { files: [picture()] })).rejects.toMatchObject({ kind: 'too-large', status: 413 })
    expect(chat.state).toMatchObject({ status: 'error', turns: [], canRetry: false })
    await chat.retry()
    expect(fetchFn.calls).toHaveLength(1)
    // The file left out with its message: its name is free again.
    await chat.send(FISH, { files: [picture()] })
    expect(fetchFn.calls[1].body.request.messages[0].content[0]).toEqual({ type: 'text', text: 'Attached "square.png":' })
    expect(fetchFn.calls[1].body.request.messages[0].content.at(-1)).toEqual({ type: 'text', text: FISH })
  })

  it('a message the engine refused is asked again by retry, as it was', async () => {
    const fetchFn = site('a message, while the owner has it off', 'a message, streamed')
    const chat = openConversation('again')
    await expect(chat.send(FISH)).rejects.toMatchObject({ kind: 'unavailable' })
    await chat.retry()
    expect(fetchFn.calls[1].body).toEqual(fetchFn.calls[0].body)
    expect(chat.state).toMatchObject({ status: 'done', error: null })
    expect(kinds(chat)).toEqual(['member', 'agent'])
    await chat.retry()
    expect(fetchFn.calls).toHaveLength(2)
  })
})

describe('stopping', () => {
  it('stops a reply as it streams, keeping it as far as it came, and goes on from it', async () => {
    const fetchFn = slowly(site('a message, streamed', 'a message, streamed'))
    const chat = openConversation('stop')
    let stopped = false
    chat.subscribe(() => {
      const last = chat.state.turns.at(-1)
      if (!stopped && last?.kind === 'agent' && last.text) {
        stopped = true
        chat.stop()
      }
    })
    await chat.send(FISH)
    expect(chat.state.status).toBe('done')
    const text = chat.state.turns[1].text
    expect(chat.state.turns).toEqual([
      { kind: 'member', text: FISH, files: [] },
      { kind: 'agent', text, streaming: false },
      { kind: 'note', note: 'stopped' },
    ])
    expect(chat.state.canRetry).toBe(false)
    // The agent answered, as far as it came: nothing is asked again.
    await chat.retry()
    expect(fetchFn.calls).toHaveLength(1)
    await chat.send('And another?')
    expect(fetchFn.calls[1].body.request.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: FISH }] },
      { role: 'assistant', content: [{ type: 'text', text }] },
      { role: 'user', content: [{ type: 'text', text: 'And another?' }] },
    ])
  })

  it('skips the calls of a reply the member stops', async () => {
    const run = vi.fn()
    const fetchFn = slowly(site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed'))
    const chat = openConversation('glossary', { tools: lookup(run) })
    let stopped = false
    chat.subscribe(() => {
      const tool = chat.state.turns.find((turn) => turn.kind === 'tool')
      // The call is asked for once its block ends; the reply goes on to its end.
      if (!stopped && tool?.status === 'asked') {
        stopped = true
        chat.stop()
      }
    })
    await chat.send(QUESTION)
    expect(run).not.toHaveBeenCalled()
    expect(chat.state.turns.slice(1)).toMatchObject([{ kind: 'tool', status: 'skipped' }, { kind: 'note', note: 'stopped' }])
    expect(fetchFn.calls).toHaveLength(2)
  })

  it("stops a tool as it runs, telling the agent, and sends the member's next words after its result", async () => {
    const fetchFn = site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer with the member's words after it, streamed")
    let chat
    const run = (input, { signal }) => {
      setTimeout(() => chat.stop(), 1)
      return new Promise((_, refuse) => signal.addEventListener('abort', () => refuse(signal.reason)))
    }
    chat = openConversation('glossary', { instructions: SYSTEM, tools: lookup(run) })
    await chat.send(QUESTION)
    expect(chat.state.turns.at(-2)).toMatchObject({ kind: 'tool', status: 'stopped' })
    expect(chat.state.turns.at(-1)).toEqual({ kind: 'note', note: 'stopped' })
    const words = sent("the tool's answer with the member's words after it, streamed").messages.at(-1).content.at(-1).text
    await chat.send(words)
    const last = fetchFn.calls.at(-1).body.request.messages.at(-1).content
    expect(last).toEqual([{ type: 'tool_result', tool_use_id: expect.any(String), content: expect.any(String), is_error: true }, { type: 'text', text: words }])
  })

  it('waits no longer for a tool that runs on after the member stops', async () => {
    site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed')
    let chat
    const run = () => {
      setTimeout(() => chat.stop(), 1)
      return new Promise(() => {})
    }
    chat = openConversation('glossary', { tools: lookup(run) })
    await chat.send(QUESTION)
    expect(chat.state.turns.slice(-2)).toMatchObject([{ kind: 'tool', status: 'stopped' }, { kind: 'note', note: 'stopped' }])
  })

  it("answers a message's last round of tools without running them", async () => {
    const run = vi.fn()
    site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed')
    const chat = openConversation('rounds', { tools: lookup(run), maxRounds: 1 })
    await chat.send(QUESTION)
    expect(run).not.toHaveBeenCalled()
    expect(chat.state.turns.slice(-2)).toMatchObject([{ kind: 'tool', status: 'skipped' }, { kind: 'note', note: 'rounds' }])
  })

  it('refuses a message while the agent answers another', async () => {
    slowly(site('a message, streamed'))
    const chat = openConversation('busy')
    const first = chat.send(FISH)
    await expect(chat.send('And another?')).rejects.toMatchObject({ kind: 'invalid' })
    await first
  })
})

describe('a reply that broke off', () => {
  it('is kept as far as it came, with a note, and the member goes on from it', async () => {
    const fetchFn = breaking(site('a message, streamed', 'a message, streamed'), 4)
    const chat = openConversation('broken')
    await chat.send(FISH)
    expect(chat.state.status).toBe('done')
    expect(chat.state.turns).toEqual([
      { kind: 'member', text: FISH, files: [] },
      { kind: 'agent', text: said('a message, streamed'), streaming: false },
      { kind: 'note', note: 'interrupted' },
    ])
    await chat.send('Go on.')
    expect(fetchFn.calls[1].body.request.messages.slice(1)).toEqual([
      { role: 'assistant', content: [{ type: 'text', text: said('a message, streamed') }] },
      { role: 'user', content: [{ type: 'text', text: 'Go on.' }] },
    ])
  })

  it('keeps its thinking where the thinking came whole, signature and all', async () => {
    const thought = 'a message with its thinking summarized, streamed'
    const words = eventsIn(thought).findIndex((e) => e.data.content_block?.type === 'text')
    const fetchFn = breaking(site(thought, 'a message after a reply with its thinking, streamed'), words + 2)
    const chat = openConversation('depth', { showThinking: true, maxTokens: 1024 })
    await chat.send(sent(thought).messages[0].content[0].text)
    expect(kinds(chat)).toEqual(['member', 'thinking', 'agent', 'note'])
    await chat.send('And for an advanced diver?')
    const kept = fetchFn.calls[1].body.request.messages[1].content
    expect(kept.map((block) => block.type)).toEqual(['thinking', 'text'])
    expect(kept[0].signature).toEqual(sent('a message after a reply with its thinking, streamed').messages[1].content[0].signature)
  })

  it('answers a call it broke off in as not run, and the turn goes on', async () => {
    const run = vi.fn()
    // Words, then a call broken off while its input was written: the recorded call's events after
    // the recorded words', its block the reply's second.
    const call = eventsIn('a message the model answers with a tool call, its input streamed as written')
    const words = eventsIn('a message, streamed')
    const second = (e) => ({ ...e, data: { ...e.data, index: 1 } })
    const started = call.findIndex((e) => e.event === 'content_block_start')
    const frames = [call[0], ...words.slice(1, 5).filter((e) => e.event !== 'ping'), second(call[started]), second(call[started + 2])].map(frameOf)
    const fetchFn = breaking(
      site('the door, to a member the owner admitted', 'a message the model answers with a tool call, its input streamed as written', "the tool's answer, an error, streamed"),
      0,
      frames,
    )
    const chat = openConversation('glossary', { tools: lookup(run) })
    await chat.send(QUESTION)
    expect(run).not.toHaveBeenCalled()
    const broke = 'Not run: your reply broke off while you wrote this call, before its input was complete.'
    expect(chat.state.turns.slice(1, 3)).toMatchObject([{ kind: 'agent', text: said('a message, streamed') }, { kind: 'tool', status: 'error', answer: broke }])
    expect(chat.state.status).toBe('done')
    expect(fetchFn.calls[2].body.request.messages.slice(1)).toEqual([
      { role: 'assistant', content: [{ type: 'text', text: said('a message, streamed') }, { ...call[started].data.content_block, input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: call[started].data.content_block.id, content: broke, is_error: true }] },
    ])
  })
})

describe('asking again', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** The engine unreachable, `times` times, before the tapes answer. */
  function unreachable(fetchFn, times) {
    const reach = getClient().fetchFn
    getClient().fetchFn = Object.assign(
      async (url, init) => {
        if (times-- > 0) throw new TypeError('fetch failed')
        return reach(url, init)
      },
      { calls: reach.calls },
    )
    return fetchFn
  }

  it('asks again after a pause where the engine could not be reached', async () => {
    const fetchFn = unreachable(site('a message, streamed'), 2)
    const chat = openConversation('again')
    await pausing(chat.send(FISH))
    expect(chat.state.status).toBe('done')
    expect(kinds(chat)).toEqual(['member', 'agent'])
    expect(fetchFn.calls).toHaveLength(1)
  })

  it('asks again where the reply broke off before anything came, leaving nothing of it on the page', async () => {
    const thought = 'a message with its thinking summarized, streamed'
    // The thinking breaks off before its signature, so there is nothing to send back.
    const fetchFn = breaking(site(thought, thought), 6)
    const chat = openConversation('depth', { showThinking: true, maxTokens: 1024 })
    await pausing(chat.send(sent(thought).messages[0].content[0].text))
    expect(kinds(chat)).toEqual(['member', 'thinking', 'agent'])
    expect(fetchFn.calls).toHaveLength(2)
    expect(fetchFn.calls[1].body).toEqual(fetchFn.calls[0].body)
  })

  it('fails as unavailable once it has asked twice more, and the member asks again', async () => {
    const fetchFn = unreachable(site('a message, streamed'), 3)
    const chat = openConversation('again')
    await expect(pausing(chat.send(FISH))).rejects.toMatchObject({ kind: 'unavailable' })
    expect(chat.state).toMatchObject({ status: 'error', canRetry: true })
    expect(fetchFn.calls).toHaveLength(0)
    await chat.retry()
    expect(chat.state).toMatchObject({ status: 'done', canRetry: false })
  })

  it('never asks again while the owner has the agent off', async () => {
    const fetchFn = site('a message, while the owner has it off')
    const chat = openConversation('off')
    await expect(chat.send(FISH)).rejects.toMatchObject({ kind: 'unavailable', status: 503 })
    expect(fetchFn.calls).toHaveLength(1)
    expect(chat.state.canRetry).toBe(false)
  })

  it('waits no longer once the member stops', async () => {
    const fetchFn = unreachable(site('a message, streamed'), 1)
    const chat = openConversation('again')
    const sending = chat.send(FISH)
    await vi.advanceTimersByTimeAsync(10)
    chat.stop()
    await sending
    expect(chat.state.turns).toEqual([
      { kind: 'member', text: FISH, files: [] },
      { kind: 'note', note: 'stopped' },
    ])
    expect(fetchFn.calls).toHaveLength(0)
  })
})

describe("a tool's answer", () => {
  it('is sent whole up to 100,000 characters, and cut there, the agent told how long it was', async () => {
    const fetchFn = site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, streamed")
    const chat = openConversation('glossary', { tools: lookup(async () => 'reef '.repeat(30_000)) })
    await chat.send(QUESTION)
    const told = fetchFn.calls[2].body.request.messages.at(-1).content[0].content
    expect(told).toBe(`${'reef '.repeat(20_000)}\n\n[The answer is cut here: it held 150,000 characters, and an answer you are sent holds at most 100,000.]`)
    expect(chat.state.turns[1].answer).toBe(told)
  })

  it('is never cut between the halves of a character', async () => {
    const fetchFn = site('the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, streamed")
    const chat = openConversation('glossary', { tools: lookup(async () => `${'a'.repeat(99_999)}🐠 and more`) })
    await chat.send(QUESTION)
    const told = fetchFn.calls[2].body.request.messages.at(-1).content[0].content
    expect(told.startsWith(`${'a'.repeat(99_999)}\n\n[The answer is cut here`)).toBe(true)
  })
})

describe('where a conversation is kept', () => {
  it("is the site's, for the visit, by its page's name and the viewer's", () => {
    site()
    const chat = openConversation('kept')
    expect(openConversation('kept')).toBe(chat)
    expect(openConversation('another')).not.toBe(chat)
    getClient().session = Object.freeze({ ...MEMBER, viewer: { account: { uuid: 'someone-else' } } })
    expect(openConversation('kept')).not.toBe(chat)
  })

  it('keeps what a page gave it when another opens it with nothing', async () => {
    const fetchFn = site('the door, to a member the owner admitted', 'a message, streamed')
    openConversation('kept', { instructions: SYSTEM, tools: lookup(async () => ''), effort: 'low' })
    await openConversation('kept').send(FISH)
    expect(fetchFn.calls[1].body.request).toMatchObject({ system: SYSTEM, output_config: { effort: 'low' }, tools: [{ name: 'lookup_word' }] })
  })

  it('is forgotten when the viewer signs out, and closed by its page', () => {
    site()
    const chat = openConversation('kept')
    forgetViewer(getClient())
    expect(openConversation('kept')).not.toBe(chat)
    const next = openConversation('kept')
    next.close()
    expect(openConversation('kept')).not.toBe(next)
  })

  it('refuses to send on a site with no engine, and to open with no runtime', async () => {
    globalThis.uniweb = undefined
    createUniweb(WITHOUT_ENGINE)
    await expect(openConversation('none').send(FISH)).rejects.toMatchObject({ kind: 'disabled' })
    globalThis.uniweb = undefined
    expect(() => openConversation('none')).toThrow(expect.objectContaining({ kind: 'disabled' }))
  })

  it("refuses options that aren't, before anything is asked", () => {
    site()
    expect(() => openConversation('')).toThrow(expect.objectContaining({ kind: 'invalid' }))
    expect(() => openConversation('t', { tools: { 'not a name': { description: 'x', run() {} } } })).toThrow(expect.objectContaining({ kind: 'invalid' }))
    expect(() => openConversation('t', { tools: { lookup_word: { run() {} } } })).toThrow(expect.objectContaining({ kind: 'invalid' }))
    expect(() => openConversation('t', { tools: { lookup_word: { description: 'x' } } })).toThrow(expect.objectContaining({ kind: 'invalid' }))
    expect(() => openConversation('t', { maxRounds: 0 })).toThrow(expect.objectContaining({ kind: 'invalid' }))
  })
})
