import { createHash } from 'node:crypto'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachmentOf } from '../src/attachments.js'
import { getClient } from '../src/client.js'
import { markdownReader } from '../src/markdown.js'
import { listConversations, openConversation, removeConversation, renameConversation, resumeConversation } from '../src/index.js'
import { Saver, titleOf } from '../src/saved-conversations.js'
import { BLUE_JPEG, LOOKUP, replyOf, SPELL } from '../recorder/agent.js'
import { answering, BASE, tape, WITH_ENGINE } from './replay.js'

const agentTape = tape('solution-agent')
const chats = tape('saved-chats')
const kept = tape('conversations')
const step = (recording, label) => recording.steps.find((s) => s.label === label)
/** The words of the reply a step streamed. */
const said = (recording, label) =>
  replyOf(step(recording, label).response.body)
    .content.filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
/** The model a step named as it began its reply. */
const modelOf = (recording, label) => /"model":"([^"]+)"/.exec(step(recording, label).response.body)[1]
/** The version of the owner's instructions a step's answer named. */
const versionOf = (recording, label) => JSON.parse(/event: uniweb_credits\s*\ndata: (.*)/.exec(step(recording, label).response.body)[1]).instructions_version

const MEMBER = Object.freeze({ status: 'authenticated', viewer: Object.freeze({ account: Object.freeze({ uuid: 'member' }) }), error: null })
const FISH = 'Name one fish that lives on a coral reef.'
/** The conversation each tape kept, by its id on the tape. */
const KEPT = step(kept, 'a conversation begun, with its first exchange').request.body.uuid
const BEGUN = step(chats, 'a conversation begun with its card alone').request.body.uuid
/** The kept conversation as the member's list gives it. */
const LISTED = step(kept, 'the member’s conversations').response.body.entities.find((row) => row.uuid === KEPT)

/** Where the kept conversation keeps each file, and what each reads back as. */
const READ = step(kept, 'the conversation read whole').response.body.hydrated.items
const addressOf = (kind, title) => READ.find((item) => item.data?.kind === kind && (title === undefined || item.data.title === title)).data[kind]
const PICTURE = addressOf('image')
const PDF = addressOf('document', 'bread.pdf')
const TEXT_AT = addressOf('document', 'bread.txt')
const LOAF = step(kept, 'the picture read back from its address').response.base64
const BREAD_PDF = step(kept, 'the PDF read back from its address').response.base64
const BREAD_TEXT = step(kept, 'the text read back from its address').response.body
/** A conversation reopened: the entry read whole, its definition, and each of its files. */
const REOPENED = [
  'the conversation read whole',
  'the definition in English',
  'the picture read back from its address',
  'the PDF read back from its address',
  'the text read back from its address',
]

/**
 * A site with an engine and a member signed in: its agent answering from `agent`'s tape and the rest
 * from `store`'s, each with the steps named after it, in the order given. The entry a conversation
 * makes is the store tape's: the uuid it is made with stands for the tape's in what is asked after.
 */
function site({ agent = [agentTape], store = [kept] } = {}) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const client = getClient()
  client.session = MEMBER
  const toAgent = answering(...agent)
  const toStore = answering(...store)
  const entity = store[0] === chats ? BEGUN : KEPT
  let made = null
  client.fetchFn = (url, init = {}) => {
    const { pathname } = new URL(url, 'https://site.test')
    if (pathname.startsWith(`${BASE}/solution-agent`)) return toAgent(url, init)
    if (init.method === 'POST' && pathname === `${BASE}/entities`) made ??= JSON.parse(init.body).uuid
    return toStore(made ? url.replace(made, entity) : url, init)
  }
  return { toAgent, toStore }
}

/** Once every save the conversation began has ended. */
async function saves(chat) {
  while (chat.saver?.running) await chat.saver.running
}

/** Markdown as stored rich text, by the reader the conversation reads the agent's words with, loaded first. */
let rich
beforeAll(async () => {
  rich = await markdownReader()
})

const kinds = (items) => items.map((item) => item.section)
/** A section's name, by the id the type's definition gives it. */
const sectionNamed = (id) => step(chats, 'the definition in English').response.body.sections.find((section) => section.id === id)?.name
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** The conversation as the scenario sent it, and the engine keeps it. */
const SENT = [
  { role: 'user', content: [{ type: 'text', text: 'Plan a course on bread.' }] },
  {
    role: 'assistant',
    content: [
      { type: 'text', text: 'Let me see what you have.' },
      { type: 'tool_use', id: 'toolu_01', name: 'find_courses', input: { words: 'bread' }, caller: { type: 'direct' } },
    ],
  },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'No course is about bread yet.' }] },
  {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'There is none, so I plan one.', signature: 'a-signature' },
      { type: 'text', text: 'You have none yet. Here is a plan in four weeks.' },
    ],
  },
  {
    role: 'user',
    content: [
      { type: 'text', text: 'Attached "loaf.png":' },
      { type: 'image', source: { type: 'url', url: PICTURE } },
      { type: 'document', source: { type: 'url', url: PDF }, title: 'bread.pdf' },
      { type: 'document', source: { type: 'text', media_type: 'text/plain', data: BREAD_TEXT }, title: 'bread.txt' },
      { type: 'text', text: 'Use the picture for the cover, and the notes for the first lesson.' },
    ],
  },
  { role: 'system', content: [{ type: 'tool_removal', tool: { type: 'tool_reference', name: 'find_courses' } }] },
  { role: 'assistant', content: [{ type: 'text', text: 'Done: it is the cover, and the notes open the first lesson.' }] },
]

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a conversation sent again as the provider first saw it', () => {
  it('names the version of the owner’s instructions its first answer named, on every call after it', async () => {
    const { toAgent } = site({ agent: [chats, "a conversation's first message, streamed", 'the next message, naming the version it began with, streamed'] })
    const chat = openConversation('plain')
    await chat.send(FISH)
    await chat.send('And one more.')

    const [first, next] = toAgent.calls
    expect(first.body).not.toHaveProperty('instructions_version')
    expect(next.body.instructions_version).toBe(versionOf(chats, "a conversation's first message, streamed"))
    expect(chat.state).toMatchObject({ status: 'done', error: null })
  })

  it('takes away a tool the owner stopped offering, last, and asks again', async () => {
    const withDoor = { scenario: 'saved-chats, after the door', steps: [step(agentTape, 'the door, to a member the owner admitted'), ...chats.steps] }
    const { toAgent } = site({
      agent: [
        withDoor,
        'the door, to a member the owner admitted',
        "a conversation's first message, streamed",
        'a message whose tools hold one the owner withdrew',
        'the same message, the tool taken away last, streamed',
      ],
    })
    const chat = openConversation('plain', { tools: { lookup_word: { ...LOOKUP, run: () => 'a fish' } } })
    await chat.send(FISH)
    await chat.send('And one more.')

    const [, refused, again] = toAgent.calls.filter((call) => call.method === 'POST')
    expect(refused.body.request.tools.map((tool) => tool.name)).toEqual(['lookup_word'])
    // The same conversation and tools, the tool taken away by a message after the member's.
    expect(again.body.request.tools).toEqual(refused.body.request.tools)
    expect(again.body.request.messages).toEqual([
      ...refused.body.request.messages,
      { role: 'system', content: [{ type: 'tool_removal', tool: { type: 'tool_reference', name: 'lookup_word' } }] },
    ])
    expect(again.body.instructions_version).toBe(versionOf(chats, "a conversation's first message, streamed"))
    expect(chat.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user', 'system', 'assistant'])
    // The page shows none of it.
    expect(chat.state.turns.map((turn) => turn.kind)).toEqual(['member', 'agent', 'member', 'agent'])
    expect(chat.state).toMatchObject({ status: 'done', error: null })
  })
})

describe('a conversation the owner took two tools from', () => {
  it('takes away each tool a refusal names, asking again until none is refused, all in one message', async () => {
    const refused = ['a message whose tools hold two the owner withdrew', 'the same message, the tool its refusal named taken away last']
    const { toAgent } = site({
      agent: [chats, 'the door, offering two tools', "a conversation's first message, with two tools, streamed", ...refused, 'the same message, both tools taken away last, streamed'],
    })
    const chat = openConversation('plain', {
      tools: { lookup_word: { ...LOOKUP, run: () => 'a fish' }, spell_word: { ...SPELL, run: () => 'f-i-s-h' } },
    })
    await chat.send(FISH)
    await chat.send('And one more.')

    // Each refusal names one tool, the other one the second time.
    const [first, second] = refused.map((label) => step(chats, label).response.body.tool)
    expect([first, second].sort()).toEqual(['lookup_word', 'spell_word'])
    const removal = (...names) => ({ role: 'system', content: names.map((name) => ({ type: 'tool_removal', tool: { type: 'tool_reference', name } })) })
    const asked = toAgent.calls.filter((call) => call.method === 'POST').map((call) => call.body)
    expect(asked.map((body) => body.request.messages.at(-1))).toEqual([
      { role: 'user', content: [{ type: 'text', text: FISH }] },
      { role: 'user', content: [{ type: 'text', text: 'And one more.' }] },
      removal(first),
      removal(first, second),
    ])
    // Its tools as first sent, every call naming the version it began with.
    for (const body of asked.slice(1)) expect(body.request.tools.map((tool) => tool.name)).toEqual(['lookup_word', 'spell_word'])
    expect(new Set(asked.slice(1).map((body) => body.instructions_version))).toEqual(new Set([versionOf(chats, "a conversation's first message, with two tools, streamed")]))
    expect(chat.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user', 'system', 'assistant'])
    expect(chat.state).toMatchObject({ status: 'done', error: null })
  })
})

describe('a conversation saved as it goes', () => {
  it('is kept after its first reply, as it was sent, titled with the member’s words', async () => {
    const { toStore } = site({ agent: [agentTape, 'a message, streamed'], store: [kept, 'a conversation begun, with its first exchange'] })
    const chat = openConversation('kept', { save: true })
    await chat.send(FISH)
    await saves(chat)

    expect(toStore.left()).toBe(0)
    const [made] = toStore.calls
    expect(made).toMatchObject({ method: 'POST', path: '/entities', query: { model: '@uniweb/conversation' } })
    const { uuid, items } = made.body
    expect(chat.state).toMatchObject({ saved: { id: uuid, title: FISH }, saveError: null, saveStopped: false })
    expect(kinds(items)).toEqual(['brief', 'setup', 'messages', 'messages/parts', 'messages', 'messages/parts'])
    expect(items[0].data).toEqual({ title: FISH, agent: 'solution' })
    // The model that answered, and the version of the instructions its call carried, as the engine named them.
    const model = modelOf(agentTape, 'a message, streamed')
    expect(items[1].data).toEqual({ model, instructions_version: versionOf(agentTape, 'a message, streamed') })
    const [, , asked, words, reply, answer] = items
    expect(asked.data).toEqual({ index: 0, role: 'user', at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/) })
    expect(words).toMatchObject({ parent_item_uuid: asked.uuid, data: { index: 0, kind: 'text', text: FISH } })
    expect(reply.data).toMatchObject({ index: 1, role: 'assistant', stop_reason: 'end_turn', model })
    expect(answer).toMatchObject({ parent_item_uuid: reply.uuid, data: { index: 0, kind: 'text', text: said(agentTape, 'a message, streamed') } })
  })

  it('sends a picture the member attached by the address of its upload, kept with the conversation made before', async () => {
    const asked = 'a message with a picture by its address, streamed'
    const { toAgent, toStore } = site({
      agent: [chats, asked],
      store: [
        chats,
        'a conversation begun with its card alone',
        'a picture, a PDF and a text planned for it',
        'the bytes of square.jpg',
        'the definition in English',
        "the conversation's setup and first exchange added, after its card",
      ],
    })
    const chat = openConversation('kept', { save: true })
    const square = new File([Buffer.from(BLUE_JPEG, 'base64')], 'square.jpg', { type: 'image/jpeg' })
    await chat.send('What colour is it?', { files: [square] })
    await saves(chat)

    expect(toStore.left()).toBe(0)
    const [made, planned, , , added] = toStore.calls
    // The entry first, with its card alone: a file is kept with an entry that exists.
    expect(made.body.items).toEqual([{ section: 'brief', data: { title: 'What colour is it?', agent: 'solution' } }])
    const { block } = await attachmentOf(square)
    const bytes = Buffer.from(block.source.data, 'base64')
    expect(planned.body).toEqual({
      entity: made.body.uuid,
      files: [{ path: 'square.jpg', sha256: sha256(bytes), size: bytes.length, content_type: 'image/jpeg' }],
    })
    const where = step(chats, 'a picture, a PDF and a text planned for it').response.body.uploads.find((slot) => slot.path === 'square.jpg').serve_url
    expect(toAgent.calls[0].body.request.messages[0].content).toEqual([
      { type: 'text', text: 'Attached "square.jpg":' },
      { type: 'image', source: { type: 'url', url: where } },
      { type: 'text', text: 'What colour is it?' },
    ])
    // Its setup with the first exchange, the picture by the address it was sent by.
    expect(added.body.map((op) => op.data)).toEqual([
      { model: modelOf(chats, asked), instructions_version: versionOf(chats, asked) },
      { index: 0, role: 'user', at: expect.any(String) },
      { index: 0, kind: 'text', text: 'Attached "square.jpg":' },
      { index: 1, kind: 'image', image: where },
      { index: 2, kind: 'text', text: 'What colour is it?' },
      { index: 1, role: 'assistant', at: expect.any(String), stop_reason: 'end_turn', model: modelOf(chats, asked) },
      { index: 0, kind: 'text', text: said(chats, asked) },
    ])
    expect(chat.state).toMatchObject({ saved: { id: made.body.uuid, title: 'What colour is it?' }, saveError: null })
    // The page still holds the file the member attached.
    expect(chat.files.get('square.jpg')).toMatchObject({ name: 'square.jpg', kind: 'picture', file: square })
  })

  it('sends a text the member attached as its words, and keeps it with the conversation', async () => {
    const { toAgent, toStore } = site({
      agent: [agentTape, 'a message with a text, streamed'],
      store: [
        chats,
        'a conversation begun with its card alone',
        'a picture, a PDF and a text planned for it',
        'the bytes of reef.txt',
        'the definition in English',
        "the conversation's setup and first exchange added, after its card",
      ],
    })
    const chat = openConversation('kept', { save: true })
    const words = 'A reef is a ridge of rock, sand or coral near the surface of the sea.\n'
    await chat.send('What is a reef, in its words?', { files: [new File([words], 'reef.txt', { type: 'text/plain' })] })
    await saves(chat)

    expect(toStore.left()).toBe(0)
    // Asked before anything is kept, the text as its words.
    expect(toAgent.calls[0].body.request.messages[0].content).toEqual([
      { type: 'document', source: { type: 'text', media_type: 'text/plain', data: words }, title: 'reef.txt' },
      { type: 'text', text: 'What is a reef, in its words?' },
    ])
    const [made, planned, , , added] = toStore.calls
    expect(made.body.items).toEqual([{ section: 'brief', data: { title: 'What is a reef, in its words?', agent: 'solution' } }])
    expect(planned.body.files).toEqual([{ path: 'reef.txt', sha256: sha256(Buffer.from(words)), size: Buffer.byteLength(words), content_type: 'text/plain' }])
    const where = step(chats, 'a picture, a PDF and a text planned for it').response.body.uploads.find((slot) => slot.path === 'reef.txt').serve_url
    expect(added.body.map((op) => op.data)).toContainEqual({ index: 0, kind: 'document', document: where, title: 'reef.txt' })
    expect(chat.state.saveError).toBe(null)
  })

  it('keeps a text whose name says another type under a text’s extension, titled with its own name', async () => {
    const { toStore } = site({
      agent: [agentTape, 'a message with a text, streamed'],
      store: [
        chats,
        'a conversation begun with its card alone',
        'a picture, a PDF and a text planned for it',
        'the bytes of reef.txt',
        'the definition in English',
        "the conversation's setup and first exchange added, after its card",
      ],
    })
    const chat = openConversation('kept', { save: true })
    const words = '# Reefs\n\nA reef is a ridge of rock, sand or coral near the surface of the sea.\n'
    await chat.send('What is a reef, in its words?', { files: [new File([words], 'reef.md', { type: 'text/markdown' })] })
    await saves(chat)

    expect(toStore.left()).toBe(0)
    const [, planned, , , added] = toStore.calls
    // The engine types a file by its name's extension (kept-types), and the type keeps a text only as one.
    expect(planned.body.files).toEqual([{ path: 'reef.txt', sha256: sha256(Buffer.from(words)), size: Buffer.byteLength(words), content_type: 'text/plain' }])
    const where = step(chats, 'a picture, a PDF and a text planned for it').response.body.uploads.find((slot) => slot.path === 'reef.txt').serve_url
    expect(added.body.map((op) => op.data)).toContainEqual({ index: 0, kind: 'document', document: where, title: 'reef.md' })
    expect(chat.state.saveError).toBe(null)
  })

  it('goes on unsaved where the engine refuses to keep it, its files sent as they are', async () => {
    const { toAgent, toStore } = site({
      agent: [agentTape, 'a message with a picture, streamed'],
      store: [chats, 'a conversation begun with a card that names no agent'],
    })
    const chat = openConversation('kept', { save: true })
    const square = new File([Buffer.from(BLUE_JPEG, 'base64')], 'square.jpg', { type: 'image/jpeg' })
    await chat.send('What colour is it?', { files: [square] })
    await saves(chat)

    expect(toStore.left()).toBe(0)
    expect(toStore.calls).toHaveLength(1)
    expect(toAgent.calls[0].body.request.messages[0].content[1]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg' } })
    expect(chat.state).toMatchObject({ status: 'done', error: null, saved: null, saveError: { kind: 'invalid', status: 400 }, saveStopped: true })
  })

  it('keeps no NUL in what it sends, which no text it keeps may hold', async () => {
    const { toAgent } = site({ agent: [agentTape, 'a message, streamed'] })
    await openConversation('plain').send('Name one\u0000 fish.')
    expect(toAgent.calls[0].body.request.messages[0].content).toEqual([{ type: 'text', text: 'Name one fish.' }])
  })

  it('stops saving at a block holding a value the saved conversation has no place for, keeping nothing of it', async () => {
    const { toStore } = site()
    const message = { role: 'user', content: [{ type: 'text', text: FISH, cache_control: { type: 'ephemeral' } }] }
    const conversation = { messages: [message], about: new WeakMap(), names: new WeakMap(), fixed: { tools: [] }, model: 'a-model', version: 1, saved: vi.fn(), unsaved: vi.fn() }
    const saver = new Saver(conversation, { title: FISH })
    saver.keep(1)
    await saver.running

    expect(toStore.calls).toEqual([])
    expect(conversation.saved).not.toHaveBeenCalled()
    expect(conversation.unsaved).toHaveBeenCalledWith(expect.objectContaining({ kind: 'invalid', detail: 'a saved conversation keeps no cache_control of a text block' }))
    expect(saver.stopped).toMatchObject({ kind: 'invalid' })
  })

  it('stops saving once the conversation went on elsewhere, such as in another tab', async () => {
    const { toStore } = site({
      agent: [agentTape, 'a message, streamed', 'a message, streamed', 'a message, streamed'],
      store: [kept, 'a conversation begun, with its first exchange', 'the definition in English', 'a message at a place one already holds', 'the conversation read whole'],
    })
    const chat = openConversation('kept', { save: true })
    await chat.send(FISH)
    await saves(chat)
    await chat.send('And another?')
    await saves(chat)

    // The entry holds other messages where these go, sent at other times: another writer's.
    expect(chat.state.saveError).toMatchObject({ kind: 'conflict', status: 409 })
    expect(chat.state.saveStopped).toBe(true)
    await chat.send('One more?')
    await saves(chat)
    expect(toStore.left()).toBe(0)
    expect(toStore.calls).toHaveLength(4)
  })

  it('says why a save failed for want of the engine, and goes on saving, with the next reply', async () => {
    site({ agent: [agentTape, 'a message, streamed'], store: [kept] })
    const client = getClient()
    const toAgent = client.fetchFn
    // The agent answers, and the engine's store can't be reached.
    client.fetchFn = (url, init = {}) =>
      new URL(url, 'https://site.test').pathname.startsWith(`${BASE}/solution-agent`) ? toAgent(url, init) : Promise.reject(new TypeError('fetch failed'))
    const chat = openConversation('kept', { save: true })
    await chat.send(FISH)
    await saves(chat)

    expect(chat.state).toMatchObject({ status: 'done', saved: null, saveError: { kind: 'unavailable' }, saveStopped: false })
    expect(chat.keeping()).toBe(true)
  })

  it('is told what to save by the same messages a save sent before, whose answer never came', async () => {
    const { toStore } = site({
      store: [
        kept,
        ...REOPENED,
        'a picture, a PDF and a text planned for the conversation',
        'the bytes of bread.txt',
        'a message at a place one already holds',
        'the conversation read whole',
      ],
    })
    const chat = await resumeConversation('kept', KEPT)
    // As if the save of the last exchange had gone out, and its answer had never come back.
    chat.saver.count = 4
    chat.saver.keep(7)
    await saves(chat)

    expect(toStore.left()).toBe(0)
    expect(chat.saver.count).toBe(7)
    expect(chat.state.saveError).toBe(null)
  })
})

describe('a saved conversation reopened', () => {
  it('is sent again as it was sent, with its instructions, its version and its tools as first sent', async () => {
    const { toAgent, toStore } = site({
      agent: [agentTape, 'a message, streamed'],
      store: [kept, ...REOPENED, 'a tool’s result added with the reply to it'],
    })
    const chat = await resumeConversation('kept', KEPT, { tools: { find_courses: { ...LOOKUP, run: () => 'none' } } })
    expect(chat.messages).toEqual(SENT)
    expect(chat.state).toMatchObject({ status: 'done', saved: { id: KEPT, title: 'Plan a course on bread' } })

    await chat.send(FISH)
    await saves(chat)
    const { request, instructions_version } = toAgent.calls[0].body
    expect(request.messages.slice(0, SENT.length)).toEqual(SENT)
    expect(request.system).toBe('You help an instructor plan their courses.')
    expect(request.tools).toEqual([
      {
        name: 'find_courses',
        description: 'Find the instructor’s courses by words',
        input_schema: { type: 'object', properties: { words: { type: 'string' } }, required: ['words'] },
        eager_input_streaming: true,
      },
    ])
    expect(instructions_version).toBe(1)
    // Saved from where it ended.
    const added = toStore.calls.at(-1)
    expect(added.path).toBe(`/entities/${KEPT}/items`)
    expect(added.body.filter((op) => 'role' in op.data).map((op) => [op.data.index, op.data.role])).toEqual([
      [7, 'user'],
      [8, 'assistant'],
    ])
  })

  it('shows its turns as the page showed them, its files by the names the agent knows', async () => {
    site({ store: [kept, ...REOPENED] })
    const chat = await resumeConversation('kept', KEPT)
    const [loaf, pdf, text] = ['loaf.png', 'bread.pdf', 'bread.txt'].map((name) => chat.files.get(name))
    expect(loaf).toMatchObject({ name: 'loaf.png', kind: 'picture', file: expect.objectContaining({ type: 'image/png' }) })
    expect(pdf).toMatchObject({ name: 'bread.pdf', kind: 'pdf', file: expect.objectContaining({ type: 'application/pdf' }) })
    expect(text).toMatchObject({ name: 'bread.txt', kind: 'text', file: expect.objectContaining({ type: 'text/plain' }) })
    expect(Buffer.from(await loaf.file.arrayBuffer()).toString('base64')).toBe(LOAF)
    expect(Buffer.from(await pdf.file.arrayBuffer()).toString('base64')).toBe(BREAD_PDF)
    expect(await text.file.text()).toBe(BREAD_TEXT)
    expect(chat.state.turns).toEqual([
      { kind: 'member', text: 'Plan a course on bread.', files: [] },
      { kind: 'agent', text: 'Let me see what you have.', streaming: false },
      { kind: 'tool', id: 'toolu_01', name: 'find_courses', input: { words: 'bread' }, status: 'done', answer: 'No course is about bread yet.', problems: null },
      { kind: 'thinking', text: 'There is none, so I plan one.', streaming: false },
      { kind: 'agent', text: 'You have none yet. Here is a plan in four weeks.', streaming: false },
      { kind: 'member', text: 'Use the picture for the cover, and the notes for the first lesson.', files: [loaf, pdf, text] },
      { kind: 'agent', text: 'Done: it is the cover, and the notes open the first lesson.', streaming: false },
    ])
  })

  it("holds the agent's words as rich text too, where the page asks", async () => {
    site({ store: [kept, ...REOPENED] })
    const chat = await resumeConversation('kept', KEPT, { richText: true })
    const agent = chat.state.turns.filter((turn) => turn.kind === 'agent')
    expect(agent.map((turn) => turn.text)).toEqual(['Let me see what you have.', 'You have none yet. Here is a plan in four weeks.', 'Done: it is the cover, and the notes open the first lesson.'])
    for (const turn of agent) expect(turn.richText).toEqual(rich(turn.text))
  })

  it('shows the problems a tool was refused for, read back from what the agent was told', async () => {
    const told = 'Not run: the input doesn’t fit. Correct these, then call it again:\n- words: is required\n- limit: is 0, where 1 or more is expected'
    const refused = structuredClone(kept)
    const items = refused.steps.find((s) => s.label === 'the conversation read whole').response.body.hydrated.items
    items.find((item) => item.data?.kind === 'tool_result').data.is_error = true
    items.find((item) => item.data?.text === 'No course is about bread yet.').data.text = told
    site({ store: [refused, ...REOPENED] })
    const chat = await resumeConversation('kept', KEPT)
    expect(chat.state.turns[2]).toMatchObject({ kind: 'tool', status: 'error', answer: told, problems: ['words: is required', 'limit: is 0, where 1 or more is expected'] })
  })

  it('begins with what the page gives now where the agent never answered it, and keeps its setup with its first exchange', async () => {
    const { toAgent, toStore } = site({
      agent: [agentTape, 'the door, to a member the owner admitted', 'a message, streamed'],
      store: [chats, 'the conversation read whole, with its card alone', 'the definition in English', "the conversation's setup and first exchange added, after its card"],
    })
    const tools = { lookup_word: { ...LOOKUP, run: () => 'a fish' } }
    const chat = await resumeConversation('kept', BEGUN, { instructions: 'You help divers.', tools })
    expect(chat.state).toMatchObject({ status: 'idle', turns: [], saved: { id: BEGUN, title: 'Reef notes' } })

    await chat.send(FISH)
    await saves(chat)
    expect(toStore.left()).toBe(0)
    const asked = toAgent.calls.at(-1).body
    expect(asked).not.toHaveProperty('instructions_version')
    expect(asked.request).toMatchObject({ system: 'You help divers.', tools: [expect.objectContaining({ name: 'lookup_word' })] })
    const added = toStore.calls.at(-1)
    expect(added.path).toBe(`/entities/${BEGUN}/items`)
    expect(kinds(added.body.map((op) => ({ section: sectionNamed(op.section_id) })))).toEqual(['setup', 'tools', 'messages', 'parts', 'messages', 'parts'])
    expect(added.body[0].data).toEqual({
      model: modelOf(agentTape, 'a message, streamed'),
      instructions_version: versionOf(agentTape, 'a message, streamed'),
      system: 'You help divers.',
    })
    expect(added.body.filter((op) => 'role' in op.data).map((op) => [op.data.index, op.data.role])).toEqual([
      [0, 'user'],
      [1, 'assistant'],
    ])
    expect(chat.state).toMatchObject({ status: 'done', saveError: null })
  })

  it('is refused for a conversation the member doesn’t have', async () => {
    site({ store: [kept, 'read by a second member', 'the definition in English'] })
    await expect(resumeConversation('kept', KEPT)).rejects.toMatchObject({ kind: 'absent' })
  })
})

describe('the member’s saved conversations', () => {
  it('are their own with the site’s agent, latest first', async () => {
    const { toStore } = site({ store: [kept, 'the member’s conversations'] })
    expect(await listConversations()).toEqual({
      status: 'ready',
      conversations: [{ id: KEPT, title: 'Plan a course on bread', updated: LISTED.updated_at }],
      next: null,
    })
    expect(toStore.calls[0].query).toMatchObject({ model: '@uniweb/conversation', scope: 'mine' })
  })

  it('are none for a member who has none', async () => {
    site({ store: [kept, 'a second member’s conversations'] })
    expect((await listConversations()).conversations).toEqual([])
  })

  it('take a new title, which a conversation open on the page shows', async () => {
    const { toStore } = site({ store: [kept, ...REOPENED, 'the conversation read whole', 'the conversation renamed'] })
    const chat = await resumeConversation('kept', KEPT)
    await renameConversation(KEPT, '  Bread, a course ')
    const card = READ.find((item) => item.data?.agent)
    expect(toStore.calls.at(-1).body).toMatchObject({ kind: 'update', item_id: card.id, data: { title: 'Bread, a course', agent: 'solution' } })
    expect(chat.state.saved.title).toBe('Bread, a course')
  })

  it('refuse a title that is empty or longer than 200 characters, asking nothing', async () => {
    const { toStore } = site()
    await expect(renameConversation(KEPT, ' ')).rejects.toMatchObject({ kind: 'invalid' })
    await expect(renameConversation(KEPT, 'x'.repeat(201))).rejects.toMatchObject({ kind: 'invalid' })
    expect(toStore.calls).toEqual([])
  })

  it('are removed whole, and one open on the page saves no more', async () => {
    const { toStore } = site({ agent: [agentTape, 'a message, streamed'], store: [kept, ...REOPENED, 'the conversation removed'] })
    const chat = await resumeConversation('kept', KEPT)
    await removeConversation(KEPT)
    expect(toStore.calls.at(-1)).toMatchObject({ method: 'DELETE', path: `/entities/${KEPT}` })
    expect(chat.state.saved).toBe(null)
    await chat.send(FISH)
    await saves(chat)
    expect(toStore.left()).toBe(0)
  })
})

describe('a conversation a tool names', () => {
  const asked = ['the door, to a member the owner admitted', 'a message the model answers with a tool call, streamed', "the tool's answer, streamed"]

  it('takes the title the tool gives, written once the conversation is kept', async () => {
    const { toStore } = site({
      agent: [agentTape, ...asked],
      store: [kept, 'a conversation begun, with its first exchange', 'the conversation read whole', 'the definition in English', 'the conversation renamed', 'a tool’s result added with the reply to it'],
    })
    const named = []
    const tools = { lookup_word: { ...LOOKUP, run: async (input, { title }) => (named.push(await title('  Reef   words ')), 'a ridge of rock') } }
    const chat = openConversation('kept', { save: true, tools })
    await chat.send(FISH)
    await saves(chat)
    expect(named).toEqual([true])
    expect(toStore.left()).toBe(0)
    const card = READ.find((item) => item.data?.agent)
    expect(toStore.calls[3].body).toMatchObject({ kind: 'update', item_id: card.id, data: { title: 'Reef words', agent: 'solution' } })
    expect(chat.state).toMatchObject({ saved: { title: 'Reef words' }, saveError: null })
  })

  it('names nothing where the conversation isn’t kept, and refuses a title that is empty or too long', async () => {
    const fetchFn = site({ agent: [agentTape, ...asked], store: [kept] })
    const answers = []
    const tools = {
      lookup_word: {
        ...LOOKUP,
        run: async (input, { title }) => {
          answers.push(await title('Reef words'))
          for (const wrong of [' ', 'x'.repeat(201), 7]) answers.push(await title(wrong).catch((error) => error.kind))
          return 'a ridge of rock'
        },
      },
    }
    const chat = openConversation('glossary', { tools })
    await chat.send(FISH)
    expect(answers).toEqual([false, 'invalid', 'invalid', 'invalid'])
    expect(chat.state.saved).toBe(null)
    expect(fetchFn.toStore.calls).toEqual([])
  })
})

describe('a title made from the member’s first words', () => {
  it('is their words, cut at a word to a line', () => {
    expect(titleOf('  Plan a course\non bread  ')).toBe('Plan a course on bread')
    expect(titleOf('Plan a course on bread for beginners who have never baked anything before, at home')).toBe('Plan a course on bread for beginners who have never baked…')
    expect(titleOf('', [{ name: 'notes.pdf' }])).toBe('notes.pdf')
  })
})
