// @vitest-environment jsdom
import { File } from 'node:buffer'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentConversations, AgentInput, AgentPanel, AgentTurns } from '../src/agent-panel/index.js'
import { getClient } from '../src/client.js'
import { UniwebError } from '../src/errors.js'
import { useAgent, useConversations } from '../src/index.js'
import { markdownReader } from '../src/markdown.js'
import { LOOKUP, replyOf } from '../recorder/agent.js'
import { answering, BASE, tape, WITH_ENGINE } from './replay.js'

const agentTape = tape('solution-agent')
const limits = tape('solution-agent-limits')
const kept = tape('conversations')
const step = (recording, label) => recording.steps.find((s) => s.label === label)
/** The words of the reply a step streamed. */
const said = (recording, label) =>
  replyOf(step(recording, label).response.body)
    .content.filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')

const MEMBER = Object.freeze({ status: 'authenticated', viewer: Object.freeze({ account: Object.freeze({ uuid: 'member' }) }), error: null })
const FISH = 'Name one fish that lives on a coral reef.'
const DOOR = 'the door, to a member the owner admitted'
const QUESTION = step(agentTape, 'a message the model answers with a tool call, streamed').request.body.request.messages[0].content[0].text
const KEPT = step(kept, 'a conversation begun, with its first exchange').request.body.uuid
const REOPENED = ['the conversation read whole', 'the definition in English', 'the picture read back from its address', 'the PDF read back from its address', 'the text read back from its address']

/** The foundation's words, in English, as a foundation would give them. */
const WORDS = {
  placeholder: 'Ask the assistant',
  send: 'Send',
  stop: 'Stop',
  attach: 'Attach',
  removeFile: 'Remove {file}',
  conversation: 'Conversation',
  attached: 'Attached:',
  suggestions: 'Suggestions',
  working: 'Working…',
  confirm: 'Confirm',
  cancel: 'Cancel',
  tools: { lookup_word: 'Looking up a word' },
  toolHeld: 'waits for you',
  toolDone: 'done',
  again: 'Try again',
  spentMember: 'Your allowance for the month is spent: {used} of {allowance}.',
  unavailable: 'The assistant could not answer just now.',
  unreadable: '{file} can’t be read here.',
  notReopened: 'That conversation could not be opened.',
  newConversation: 'New conversation',
  savedConversations: 'Your conversations',
  rename: 'Rename "{title}"',
  remove: 'Delete "{title}"',
  removeOne: 'Delete',
  keep: 'Keep',
}

/** A site with an engine and a member signed in: the agent answers from its tapes, the store from the conversations tape. */
function site({ agent = [], store = [], recording = agentTape } = {}) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const client = getClient()
  client.session = MEMBER
  const toAgent = answering({ ...recording, steps: [...recording.steps, ...limits.steps] }, ...agent)
  const toStore = answering(kept, ...store)
  client.fetchFn = (url, init = {}) => (new URL(url, 'https://site.test').pathname.startsWith(`${BASE}/solution-agent`) ? toAgent : toStore)(url, init)
  return { toAgent, toStore }
}

/** The panel as a foundation draws it, with the hooks it is drawn from. */
function Panel({ options, saves = false, ...props }) {
  const agent = useAgent({ name: 'panel', ...options })
  const conversations = saves ? useConversations() : undefined
  return <AgentPanel agent={agent} conversations={conversations} words={WORDS} {...props} />
}

/** Write in the box, then send. */
function write(words) {
  fireEvent.change(screen.getByPlaceholderText(WORDS.placeholder), { target: { value: words } })
  fireEvent.click(screen.getByRole('button', { name: WORDS.send }))
}

beforeAll(async () => {
  await markdownReader()
})
beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the agent panel', () => {
  it('draws nothing until the agent is ready', async () => {
    site({ agent: [DOOR] })
    const { container } = render(<Panel />)
    expect(container.innerHTML).toBe('')
    await screen.findByPlaceholderText(WORDS.placeholder)
  })

  it('sends a suggestion, and draws the member’s words and the agent’s as rich text', async () => {
    site({ agent: [DOOR, 'a message, streamed'] })
    render(<Panel options={{ richText: true }} welcome={<p>Ask me about the reef.</p>} suggestions={[FISH]} />)
    const suggestions = await screen.findByRole('group', { name: WORDS.suggestions })
    expect(screen.getByText('Ask me about the reef.')).toBeTruthy()
    fireEvent.click(within(suggestions).getByRole('button', { name: FISH }))
    const conversation = await screen.findByRole('list', { name: WORDS.conversation })
    expect(within(conversation).getByText(FISH)).toBeTruthy()
    const reply = said(agentTape, 'a message, streamed')
    await waitFor(() => expect(conversation.querySelector('.prose')?.textContent.replace(/\s+/g, ' ').trim()).toBe(reply.replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim()))
    expect(screen.queryByRole('group', { name: WORDS.suggestions })).toBeNull()
    expect(screen.getByRole('button', { name: WORDS.newConversation })).toBeTruthy()
  })

  it('holds a tool’s work for the member, showing what it would do, until they confirm it', async () => {
    site({ agent: [DOOR, 'a message the model answers with a tool call, streamed', "the tool's answer, streamed"] })
    const run = async ({ word }, { confirm }) => ((await confirm({ define: word })) ? `${word}: a ridge.` : 'Not looked up.')
    const tools = { lookup_word: { description: LOOKUP.description, input_schema: LOOKUP.input_schema, run } }
    render(<Panel options={{ tools }} renderHeld={(turn) => <span>Define “{turn.held.define}”?</span>} />)
    await screen.findByPlaceholderText(WORDS.placeholder)
    write(QUESTION)
    const confirm = await screen.findByRole('button', { name: WORDS.confirm })
    expect(screen.getByText(/^Define “.+”\?$/)).toBeTruthy()
    expect(screen.getByText(WORDS.toolHeld)).toBeTruthy()
    // The box takes a message while the work waits: it would be the member's answer.
    expect(screen.getByRole('button', { name: WORDS.send })).toBeTruthy()
    fireEvent.click(confirm)
    await waitFor(() => expect(screen.getByText(WORDS.toolDone)).toBeTruthy())
    await waitFor(() => expect(screen.queryByRole('button', { name: WORDS.stop })).toBeNull())
    expect(screen.getByText(WORDS.tools.lookup_word)).toBeTruthy()
  })

  it('says why a message failed, offering no Try again where asking again brings nothing', async () => {
    site({ agent: [DOOR, "a message past the member's month"] })
    render(<Panel />)
    await screen.findByPlaceholderText(WORDS.placeholder)
    write('Hello.')
    const alert = await screen.findByRole('alert')
    const { used, allowance } = step(limits, "a message past the member's month").response.body
    expect(alert.textContent).toBe(`Your allowance for the month is spent: ${used.toLocaleString()} of ${allowance.toLocaleString()}.`)
    expect(within(alert).queryByRole('button')).toBeNull()
  })

  it('offers Try again where a moment may bring the answer, and asks again', async () => {
    const { toAgent } = site({ agent: [DOOR, 'a message, streamed'] })
    render(<Panel />)
    await screen.findByPlaceholderText(WORDS.placeholder)
    // The engine out of reach for the message and the two times the conversation asks again by itself.
    const client = getClient()
    const reach = client.fetchFn
    let out = 3
    client.fetchFn = (url, init) => (out-- > 0 ? Promise.reject(new TypeError('fetch failed')) : reach(url, init))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await act(async () => {
        write(FISH)
        for (let i = 0; i < 20; i += 1) await vi.advanceTimersByTimeAsync(500)
      })
    } finally {
      vi.useRealTimers()
    }
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(WORDS.unavailable)
    fireEvent.click(within(alert).getByRole('button', { name: WORDS.again }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    await screen.findByText(said(agentTape, 'a message, streamed').trim().split('\n')[0].replace(/[*_`#]/g, '').trim(), { exact: false })
    expect(toAgent.left()).toBe(0)
  })

  it('brings no words of its own', async () => {
    site({ agent: [DOOR, 'a message, streamed'] })
    function Bare() {
      const agent = useAgent({ name: 'bare' })
      return <AgentPanel agent={agent} />
    }
    const { container } = render(<Bare />)
    await waitFor(() => expect(container.querySelector('textarea')).toBeTruthy())
    expect(container.textContent).toBe('')
    fireEvent.change(container.querySelector('textarea'), { target: { value: FISH } })
    fireEvent.click(container.querySelector('button[type=submit]'))
    const reply = said(agentTape, 'a message, streamed')
    await waitFor(() => expect(container.textContent).toBe(FISH + reply))
    for (const element of container.querySelectorAll('[aria-label], [placeholder], [title], [alt]')) {
      for (const name of ['aria-label', 'placeholder', 'title', 'alt']) expect(element.getAttribute(name) ?? '').toBe('')
    }
  })
})

describe('a line of the panel', () => {
  it('reads its words apart, as a screen reader or a copy takes them, where it lays them side by side', () => {
    site()
    const agent = {
      status: 'ready',
      turns: [
        { kind: 'member', text: 'My notes.', files: [{ name: 'reef.md' }, { name: 'fish.pdf' }] },
        { kind: 'tool', id: 'call', name: 'lookup_word', status: 'done' },
      ],
      working: false,
      actionError: new UniwebError({ kind: 'unavailable' }),
      canRetry: true,
      saveError: null,
      saveStopped: false,
      saved: null,
    }
    const conversations = { conversations: [{ id: 'reef', title: 'Reef fish', updated: null }], next: null, working: false }
    render(<AgentPanel agent={agent} conversations={conversations} words={WORDS} />)
    const [member, tool] = within(screen.getByRole('list', { name: WORDS.conversation })).getAllByRole('listitem')
    expect(member.querySelectorAll('p')[1].textContent).toBe('Attached: reef.md fish.pdf')
    expect(tool.textContent).toBe(`${WORDS.tools.lookup_word} ${WORDS.toolDone}`)
    expect(screen.getByRole('alert').textContent).toBe(`${WORDS.unavailable} ${WORDS.again}`)
    expect(screen.getByText(WORDS.savedConversations, { exact: false }).closest('summary').textContent).toBe(`${WORDS.savedConversations} (1)`)
  })
})

describe('the agent panel’s box', () => {
  it('brings a message back when a file can’t be read, with its files but that one', async () => {
    site({ agent: [DOOR] })
    render(<Panel />)
    const box = await screen.findByPlaceholderText(WORDS.placeholder)
    const notes = new File(['Reef notes'], 'notes.txt', { type: 'text/plain' })
    const slides = new File([new Uint8Array([0x50, 0x4b, 3, 4, 20, 0, 6, 0])], 'slides.pptx', { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })
    const picker = document.querySelector('input[type=file]')
    Object.defineProperty(picker, 'files', { value: [notes, slides], configurable: true })
    fireEvent.change(picker)
    expect(screen.getByRole('button', { name: 'Remove slides.pptx' })).toBeTruthy()
    write('Read these.')
    await waitFor(() => expect(box.value).toBe('Read these.'))
    expect(screen.getByRole('button', { name: 'Remove notes.txt' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Remove slides.pptx' })).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe('slides.pptx can’t be read here.')
  })

  it('is a part of its own, which sends with ⌘-Enter', async () => {
    site({ agent: [DOOR, 'a message, streamed'] })
    function Parts() {
      const agent = useAgent({ name: 'parts' })
      if (agent.status !== 'ready') return null
      return (
        <>
          <AgentTurns agent={agent} words={WORDS} />
          <AgentInput agent={agent} words={WORDS} />
        </>
      )
    }
    render(<Parts />)
    const box = await screen.findByPlaceholderText(WORDS.placeholder)
    fireEvent.change(box, { target: { value: FISH } })
    fireEvent.keyDown(box, { key: 'Enter', metaKey: true })
    expect(box.value).toBe('')
    await screen.findByText(FISH)
    await waitFor(() => expect(screen.getByRole('button', { name: WORDS.send })).toBeTruthy())
  })
})

describe('the agent panel’s box, in a page', () => {
  // A hidden input is placed absolutely (`sr-only`). With no positioned box of its own it takes the
  // page's, and where the page scrolls an inner box, a long conversation pushes it below the window
  // and stretches the page. jsdom lays nothing out, so the box it needs is what this holds.
  it('keeps its hidden file input in a positioned box of its own', () => {
    site()
    render(<AgentInput agent={{ turns: [], working: false }} words={WORDS} />)
    const input = document.querySelector('input[type="file"]')
    expect(input.className.split(/\s+/)).toContain('sr-only')
    expect(input.closest('label').className.split(/\s+/)).toContain('relative')
  })
})

describe('the member’s saved conversations', () => {
  it('lists them, reopens one marked as open, and deletes it on a second click, starting anew', async () => {
    const { toStore } = site({ agent: [DOOR], store: ['the member’s conversations', ...REOPENED, 'the conversation removed', 'the member’s conversations'] })
    render(<Panel saves options={{ save: true }} welcome={<p>Ask me about bread.</p>} />)
    fireEvent.click(await screen.findByText(WORDS.savedConversations))
    const list = await screen.findByRole('list', { name: WORDS.savedConversations })
    const title = 'Plan a course on bread'
    fireEvent.click(within(list).getByRole('button', { name: title }))
    await waitFor(() => expect(within(list).getByRole('button', { name: title }).getAttribute('aria-current')).toBe('true'))
    await screen.findByRole('list', { name: WORDS.conversation })
    fireEvent.click(within(list).getByRole('button', { name: `Delete "${title}"` }))
    fireEvent.click(within(list).getByRole('button', { name: WORDS.keep }))
    fireEvent.click(within(list).getByRole('button', { name: `Delete "${title}"` }))
    fireEvent.click(within(list).getByRole('button', { name: WORDS.removeOne }))
    await screen.findByText('Ask me about bread.')
    expect(toStore.calls.find((call) => call.method === 'DELETE')).toMatchObject({ path: `/entities/${KEPT}` })
  })

  it('renames one in place', async () => {
    const { toStore } = site({
      agent: [DOOR],
      store: ['the member’s conversations', 'the conversation read whole', 'the definition in English', 'the conversation renamed', 'the member’s conversations'],
    })
    function List() {
      const agent = useAgent({ name: 'list', save: true })
      const conversations = useConversations()
      return <AgentConversations agent={agent} conversations={conversations} words={WORDS} />
    }
    render(<List />)
    const rename = await screen.findByRole('button', { name: 'Rename "Plan a course on bread"' })
    fireEvent.click(rename)
    const field = screen.getByRole('textbox', { name: 'Rename "Plan a course on bread"' })
    fireEvent.change(field, { target: { value: 'Bread, a course' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(toStore.left()).toBe(0))
    expect(toStore.calls.find((call) => call.method !== 'GET')?.body).toMatchObject({ kind: 'update', data: { title: 'Bread, a course' } })
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('says a conversation couldn’t be reopened, by the word for it', async () => {
    site({ agent: [DOOR], store: ['the member’s conversations', 'read by a second member', 'the definition in English'] })
    render(<Panel saves options={{ save: true }} />)
    fireEvent.click(await screen.findByText(WORDS.savedConversations))
    fireEvent.click(await screen.findByRole('button', { name: 'Plan a course on bread' }))
    expect((await screen.findByRole('alert')).textContent).toBe(WORDS.notReopened)
  })
})
