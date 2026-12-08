/**
 * A member's conversation with the site's agent: what they send, the agent's replies as they stream,
 * and the foundation's tools the agent asks for, run in the page, as the member. No React.
 *
 * The conversation is kept as the call carries it, and only ever added to: the foundation's
 * instructions and tools as they were at its first message, and each turn as it was sent and
 * answered, the agent's thinking included, go again unchanged with every message after.
 */
import { AGENT, CONVERSATION, REASON } from './engine.js'
import { agentName, readAgentFor } from './agent.js'
import { receiveStream, requireClient, viewerKey } from './client.js'
import { UniwebError } from './errors.js'
import { attachedName, attachedLine, attachmentOf, fileName, uniqueName } from './attachments.js'
import { Handles } from './handles.js'
import { absentConversation, instant, readConversation, renameConversation, Saver, stopsSaving, titleOf } from './saved-conversations.js'
import { uploadAsSent } from './uploads.js'
import { inputProblems } from './input-check.js'
import { loadedMarkdownReader, markdownReader } from './markdown.js'
import { eventsOf, ReplyReader } from './replies.js'

const { block: BLOCK, body: BODY, turn: TURN, role: ROLE, tool: TOOL, stop: STOP, source: SOURCE, mediaType: MEDIA } = AGENT

/** A tool's name, as the build checks it and the provider takes it. */
const TOOL_NAME = /^[A-Za-z0-9_-]{1,128}$/

/** The calls to the agent one message makes at most, each after the first a round of tools. */
export const MAX_ROUNDS = 20

/** The input of a tool declared without one: none. */
const NO_INPUT = Object.freeze({ type: 'object', properties: {} })

/** What the agent is told of a tool the page did not run, or stopped. */
const TOLD = {
  unknown: (name) => `There is no tool named ${name} here.`,
  unfinished:
    'Your input to this tool was cut off before it was complete, at the length a reply may have, so the tool did not run. Send less in one call, and split the work across several calls.',
  broken: 'Not run: your reply broke off while you wrote this call, before its input was complete.',
  rounds: (n) => `Not run: this message reached its limit of ${n} steps. Say what is done and what is left, and ask whether to go on.`,
  misfit: (problems) => problemsTold("Not run: the input doesn't fit this tool's input_schema. Correct these, then call it again:", problems),
  skipped: 'Not run: the member stopped the work before it ran.',
  stopped: 'The member stopped this while it ran, so it may have done part of its work.',
  unconfirmed: 'The member stopped the work while this waited for them to confirm it, so they did not confirm it.',
  lost: 'This call’s result is not in the conversation, so whether it did its work is unknown: check before doing it again.',
}

/** What the agent is told of a tool a message's limit kept from running, whatever the limit. */
const ROUNDS = /^Not run: this message reached its limit of \d+ steps\./

/** What the page showed a tool call as, by what the agent was told of it. */
const SHOWN = new Map([
  [TOLD.skipped, 'skipped'],
  [TOLD.stopped, 'stopped'],
  [TOLD.unconfirmed, 'stopped'],
])

/** The most of a tool's answer the agent is sent, in characters. */
const MAX_ANSWER = 100_000

/**
 * The pauses before a call that brought nothing, failing in a way that passes, is made again: two,
 * in milliseconds, the second longer.
 */
const PAUSES = [1000, 3000]

/** A text holds no NUL, which the engine keeps no text with, so a conversation saved is the one sent. */
const NUL = /\u0000/g

const EMPTY = Object.freeze([])

/** The options a conversation has until its page gives others. */
const DEFAULTS = Object.freeze({ instructions: null, maxTokens: null, effort: null, showThinking: false, richText: false, maxRounds: MAX_ROUNDS, save: false })

/**
 * The member's conversation with the site's agent that the page keeps under `name`: made the first
 * time, and found again for the rest of the visit, until the member signs out or the page closes it.
 * Each time it is opened, its tools take the `run`s given; its instructions, tools and the other
 * options are taken until its first message is sent, and kept from then on.
 *
 * ```js
 * import draftCourse from '../tools/draft_course.js' // the declaration, in src/tools/
 *
 * const chat = openConversation('drafting', {
 *   instructions: 'You help an instructor draft a course…',
 *   tools: { draft_course: { ...draftCourse, run: (input) => preview(input) } },
 * })
 * chat.subscribe(() => render(chat.state))
 * await chat.send('Draft a course on reef ecology', { files: [notes] })
 * ```
 *
 * `state` is `{ status, turns, error, canRetry, credits, saved, saveError, saveStopped }`: `status`
 * is `idle`, `working` while the agent answers or a tool runs, `done` once it has answered, or
 * `error`; `turns` the conversation as a page shows it; `canRetry` whether `retry()` may bring the
 * answer `error` kept from coming: the last message went unanswered for a failure a moment may
 * change, such as the model's provider busy, after the conversation asked again twice by itself;
 * `credits` the viewer's month as the engine counted it after the last call,
 * `{ period, charged, used, allowance }`. With `save`, `saved` is the conversation as it is kept,
 * `{ id, title }`, once its first exchange is, `saveError` why the last save failed, and
 * `saveStopped` whether the conversation is saved no more: once it went on elsewhere, or a save was
 * refused for what it holds, it goes on unsaved, where a save that failed otherwise is tried again
 * with the next reply. A turn is one of:
 * - `{ kind: 'member', text, files }`: what the member sent, each file `{ name, kind, file }`, its kind
 *   `picture`, `pdf` or `text`, and its name the one the agent knows it by: its own, or where an
 *   earlier file of the conversation has that name, it with a number, `photo (2).jpg`;
 * - `{ kind: 'agent', text, streaming }`: the agent's words, in Markdown, `streaming` while they come;
 *   with `richText`, also `richText`, the same words as stored rich text, which kit's `Prose` draws
 *   (HTML in them stays the text it is), `null` until the Markdown reader has loaded;
 * - `{ kind: 'thinking', text, streaming }`: the agent's thinking, summarized, with `showThinking`;
 * - `{ kind: 'tool', id, name, input, status, answer, problems, written?, held?, confirmed? }`: a tool the agent
 *   asked for. `status` is `writing` while the agent writes its input (`written`, how much so far, in
 *   characters), `asked`, `working` while it runs, `held` while it waits for the member to confirm
 *   what it holds (`held`, as the tool gave it), `done`, `error`, `stopped` when the member stopped it
 *   running, or `skipped` when it didn't run; `answer`, what the agent was told; `problems`, with
 *   `error`, the problems its input or its `run` was refused for, each a line naming where it is
 *   (`modules[2].title: is required`), else `null`; `confirmed`, once the member answered, whether
 *   they confirmed;
 * - `{ kind: 'note', note }`: why the agent stopped other than by answering: `cut-off` at the length a
 *   reply may have (`maxTokens`), `interrupted` when its reply broke off, such as when the connection
 *   dropped, `rounds` at the message's limit, `stopped` by the member, or `declined` by the model's
 *   provider: the reply is left out of the conversation, and so is what it answered, the member's
 *   message, so they can say it otherwise, or after a tool, its results.
 *
 * What the agent did stays in the conversation: a reply once taken is never taken back. A tool call
 * whose result the conversation doesn't hold, such as one whose results a declined reply read, is
 * answered with the member's next message, the agent told that its result is not in the conversation.
 *
 * **A reply that ends early** is kept as far as it came, whether the member stopped it, it broke off,
 * or it reached the length a reply may have, so the page shows what the agent will be sent, and the
 * member goes on from it, such as by asking the agent to go on. A thinking block that came without
 * its signature can't be sent back, so it is left out of both, and a tool call cut off before its
 * input ended is answered as not run. The calls the agent finished asking for run, and the turn goes
 * on, unless the member stopped it. A call that brought nothing to keep, because the provider was
 * busy, the engine couldn't be reached, or the reply broke off before anything came, is made again
 * after a pause, twice at most, the second pause longer, and the member's stop ends the wait. A
 * tool's answer is sent whole up to 100,000 characters, and cut there, the agent told how long it was.
 *
 * **What a long conversation costs.** Every call sends the conversation whole, which the provider
 * keeps cached for an hour after the call that last sent it: a call within the hour reads what came
 * before for a small part of what sending it costs, and one after it sends it all again. A file the
 * member attached goes again with every call: by its address where the conversation is saved, and as
 * its bytes otherwise, which count toward the most the engine takes in one call.
 *
 * **Saved as it goes.** With `save`, the conversation is kept on the engine, the member's own
 * (`saved-conversations.js`): after each reply taken into it, every message up to it, each as it was
 * sent, the files the member attached kept with it. The first save titles it with the member's first
 * words. A picture or a PDF the member attaches is uploaded for the conversation before the agent is
 * asked, and goes to it by its address, so the conversation sends it again as it was; a text goes as
 * its words. The agent is otherwise asked without waiting for a save; a save that fails is tried
 * again with the next reply; one that can never be kept stops saving: a reply holding a value the
 * saved conversation has no place for, `invalid`, or a conversation that went on elsewhere, such as
 * in another tab, `conflict`. `resumeConversation` reopens a saved one.
 *
 * **What the owner changes.** A conversation goes on with the version of the owner's instructions it
 * began with, which the engine named in its first answer. A tool the owner stops offering is taken
 * away from the conversation before its next call, which goes on without it.
 *
 * @param {string} name - the page's name for the conversation
 * @param {object} [options]
 * @param {string} [options.instructions] - the foundation's, which the engine sends after the owner's
 * @param {Record<string, { description: string, uses?: string, input_schema?: object|(() => object|Promise<object>), run: (input: object, context: { signal: AbortSignal, handles: import('./handles.js').Handles, files: Map<string, { name: string, kind: string, file: Blob }>, confirm: (held: *) => Promise<boolean> }) => Promise<*>|* }>} [options.tools] -
 *   each tool by its name: its declaration, as `src/tools/` holds it, and the `run` that does what the
 *   agent asks. Only the tools the owner offers are sent, so the agent never sees another, and a tool
 *   that `uses` an ability, as `pictureTool` uses `pictures`, only where the member's agent may use it
 *   (the agent's `abilities`). An `input_schema` that is a function, given `{ agent }`, the conversation's agent, is asked for the schema once, when the first message fixes the
 *   tools, for a schema made from what the page reads, such as a type's definition. A `run` is
 *   given an input that fits the tool's `input_schema`: one that doesn't is answered with its
 *   problems, and the tool doesn't run (`input-check.js`). It checks what a schema can't say as it
 *   would a form's. It answers the agent with text, or with any other value, sent as JSON, and throws
 *   to refuse, its message the words the agent is told. An error that holds `problems`, a list of
 *   lines, is refused for them: its turn shows them, and the agent is told them after the message.
 *   `signal` aborts when the member stops;
 *   `handles` names entries briefly for this conversation (`handles.js`); `files` holds the files
 *   the member attached in it, by the name the agent knows each by, as their turn shows them;
 *   `confirm(held)` holds the work for the member to confirm, its turn showing `held`, and answers
 *   whether they did, `false` once they stop; `title(text)` names the saved conversation by what
 *   the tool made, in place of the member's first words, and answers whether it did: never where the
 *   conversation isn't kept, and not where the write failed, which `saveError` says
 * @param {number} [options.maxTokens] - the longest reply, in tokens; the engine's default when left out
 * @param {'low'|'medium'|'high'} [options.effort] - how hard the agent works at each reply; the model's
 *   default when left out
 * @param {boolean} [options.showThinking] - stream the agent's thinking, summarized, as turns of its own
 * @param {boolean} [options.richText] - the agent's words as stored rich text too, in each of its
 *   turns: the Markdown reader loads as the first message is sent, or a saved conversation reopened,
 *   so a page that doesn't ask loads none
 * @param {number} [options.maxRounds] - the calls to the agent one message makes at most, 20 unless given
 * @param {boolean} [options.save] - keep the conversation on the engine as it goes
 * @returns {Conversation}
 * @throws {UniwebError} `invalid` for an option that isn't one; `disabled` on a page with no runtime
 */
export function openConversation(name, options) {
  if (typeof name !== 'string' || !name) throw UniwebError.invalid('No Name', 'openConversation needs the name the page keeps it under')
  const client = requireClient()
  client.conversations ??= new Map()
  const found = client.conversations.get(name)
  // Another agent's, under the name the page gives this one, is never this agent's.
  if (found?.viewer === viewerKey(client) && found.agent === agentName(options?.agent)) {
    found.configure(options)
    return found
  }
  // Another viewer's, from before they signed in or out, is never theirs.
  found?.close()
  const conversation = new Conversation(client, name, options)
  client.conversations.set(name, conversation)
  return conversation
}

/**
 * A member's saved conversation reopened under the page's `name`, to go on where it ended, in place
 * of any open under that name. It shows its turns as they were, and its messages, instructions and
 * tools go to the agent again as they were first sent, which keeps the agent's earlier reasoning: the
 * model's provider binds it to everything sent before it. Its tools take the `run`s the page gives;
 * the other options apply as `openConversation` takes them. It is saved as it goes.
 *
 * ```js
 * const { conversations } = await listConversations()
 * const chat = await resumeConversation('drafting', conversations[0].id, { tools })
 * ```
 *
 * It goes on with the owner's instructions as they were when it began, and without a tool the owner
 * has since stopped offering, which is taken away before its next call. One the agent never answered,
 * such as one whose page closed while the agent was asked, holds no messages, and begins with what
 * the page gives now, as a new conversation does.
 *
 * @param {string} name - the page's name for the conversation
 * @param {string} id - the saved conversation's, as `listConversations` gives it
 * @param {object} [options] - as `openConversation` takes them, but for `instructions` and the tools'
 *   declarations, which are the saved conversation's once the agent has answered it
 * @returns {Promise<Conversation>}
 * @throws {UniwebError} `absent` for a conversation the member doesn't have; `unavailable` for a file
 *   it keeps that can't be read; `disabled` on a page with no runtime
 */
export async function resumeConversation(name, id, options) {
  if (typeof name !== 'string' || !name) throw UniwebError.invalid('No Name', 'resumeConversation needs the name the page keeps it under')
  const client = requireClient()
  const saved = await readConversation(id)
  // A conversation with another of the foundation's agents is not this page's to go on with.
  if (options?.agent !== undefined && agentName(options.agent) !== saved.agent) throw absentConversation(id)
  client.conversations ??= new Map()
  client.conversations.get(name)?.close()
  const conversation = new Conversation(client, name, options)
  conversation.restore(saved)
  client.conversations.set(name, conversation)
  return conversation
}

export class Conversation {
  constructor(client, name, options) {
    this.client = client
    this.name = name
    /** Which of the foundation's agents it is with, by its name: `null` for `default`. */
    this.agent = agentName(options?.agent)
    /** The viewer it is with. */
    this.viewer = viewerKey(client)
    /** The conversation as the call carries it. */
    this.messages = []
    /** What the first message sent besides the conversation, sent again unchanged after it. */
    this.fixed = null
    /**
     * What the call to the agent would take back if its reply is declined or the conversation is too
     * large: the member's message, or after a tool, its results. `{ member, restore }`.
     */
    this.takeBack = null
    /** The tool calls the member stopped while they waited to be confirmed, by id. */
    this.unconfirmed = new Set()
    /** Each tool call's state, by its id: `{ status, answer, held?, confirmed? }`. */
    this.calls = new Map()
    /** The member's answer to each held call, by its id, awaited by its tool. */
    this.holds = new Map()
    /**
     * A message the member sent while a tool held its work, which goes after the tools' answers:
     * `{ ready, refuse }`, the message as it is made ready, and how its sending is refused.
     */
    this.waiting = null
    /** The short names its tools give entries. */
    this.handles = new Handles()
    /** The files the member attached, by the name the agent knows each by. */
    this.files = new Map()
    /** When each message was sent, and why each reply stopped: `{ at, stop }`, kept with it. */
    this.about = new WeakMap()
    /** The name the conversation gives each file block. */
    this.names = new WeakMap()
    /** Each file block's bytes and media type, where the block sends the file by its address. */
    this.held = new WeakMap()
    /**
     * The model that answered first, and the version of the owner's instructions the conversation's
     * first answer named, which every later call names.
     */
    this.model = null
    this.version = null
    /** The title the first save gives it: the member's first words. */
    this.opening = null
    /** What keeps the conversation on the engine, with `save`. */
    this.saver = null
    this.listeners = new Set()
    this.controller = null
    this.state = Object.freeze({ status: 'idle', turns: EMPTY, error: null, canRetry: false, credits: null, saved: null, saveError: null, saveStopped: false })
    /** The agent's words read as rich text, by the block they are in, so a reply read as it streams reads only what grew. */
    this.richTexts = new WeakMap()
    /** The Markdown reader's load, with `richText`. */
    this.reading = null
    /** The foundation's tools by name, each with the `run` its page gave. */
    this.tools = new Map()
    this.options = { ...DEFAULTS }
    this.configure(options)
  }

  /**
   * Take the options the page gives, leaving the others as they are: the tools every time, since a
   * page's `run`s are its own, and the rest until the first message.
   */
  configure({ instructions, tools, maxTokens, effort, showThinking, richText, maxRounds, save } = {}) {
    if (instructions != null && typeof instructions !== 'string') throw UniwebError.invalid('Instructions', 'instructions are text')
    if (maxTokens != null && !(Number.isInteger(maxTokens) && maxTokens > 0)) {
      throw UniwebError.invalid('Max Tokens', `maxTokens is a whole number above 0; got ${JSON.stringify(maxTokens)}`)
    }
    if (effort != null && (typeof effort !== 'string' || !effort)) throw UniwebError.invalid('Effort', `effort is a word, such as low; got ${JSON.stringify(effort)}`)
    if (maxRounds != null && !(Number.isInteger(maxRounds) && maxRounds > 0)) {
      throw UniwebError.invalid('Max Rounds', `maxRounds is a whole number above 0; got ${JSON.stringify(maxRounds)}`)
    }
    if (tools !== undefined) this.tools = toolsOf(tools)
    if (this.fixed) return
    const given = { instructions, maxTokens, effort, showThinking, richText, maxRounds, save }
    for (const [key, value] of Object.entries(given)) if (value !== undefined) this.options[key] = value ?? DEFAULTS[key]
    this.options.showThinking = Boolean(this.options.showThinking)
    this.options.richText = Boolean(this.options.richText)
    this.options.save = Boolean(this.options.save)
    this.options.instructions ||= null
  }

  /** Listen to the conversation's state; the answer stops listening. */
  subscribe(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /**
   * Send the member's words, with any files, and take the agent's reply as it streams, running the
   * tools it asks for until it answers without one. A message sent after one left unanswered, such as
   * one the member stopped, goes with it.
   *
   * A message sent while a tool holds its work for the member to confirm (a turn `held`) is their
   * answer to it: the work is cancelled, as is any the turn's tools would hold before the message is
   * in, each tool told so as when the member cancels, and the message goes after the tools' answers,
   * as the turn goes on. It settles once that turn does.
   *
   * @param {string} [text]
   * @param {{ files?: Iterable<Blob> }} [options] - pictures, PDFs and texts (`attachments.js`)
   * @returns {Promise<void>} once the agent has answered, or the member stopped it
   * @throws {UniwebError} the engine's refusal, such as `spent` once the month's credits are, or
   *   `too-large` for a conversation larger than the engine takes, which takes back what the call
   *   added since the agent's last reply: the member's message, on the page too, so they can send it
   *   with less, or after a tool, its results; `invalid` for an empty message, a file the agent
   *   doesn't read, or a message while the agent answers and no work is held; `disabled` on a site
   *   with no engine
   */
  async send(text = '', { files } = {}) {
    const words = typeof text === 'string' ? text.replace(NUL, '').trim() : ''
    const picked = files ? Array.from(files) : []
    if (!words && !picked.length) throw UniwebError.invalid('Empty Message', 'send needs the member’s words, or files')
    if (this.state.status === 'working' && this.holds.size && !this.waiting) return this.answerHeld(words, picked)
    const signal = this.begin()
    if (this.options.richText) this.loadReader()
    try {
      const message = await this.prepare(words, picked, signal)
      // A call the conversation holds no result for is answered first, as the provider requires.
      const lost = this.unanswered().map((call) => resultOf(call, TOLD.lost, true))
      this.takeBack = { member: true, restore: this.mark() }
      this.addMessage(message, lost)
      await this.answer(signal)
    } catch (error) {
      this.fail(error, signal)
    }
  }

  /**
   * The member's message as the agent is sent it: each file named once in the conversation, so the
   * agent can name it to a tool, and where the conversation is kept, uploaded for it.
   */
  async prepare(words, picked, signal) {
    const taken = new Set(this.files.keys())
    const names = picked.map((file) => {
      const name = uniqueName(fileName(file), taken)
      taken.add(name)
      return name
    })
    const attachments = await Promise.all(picked.map((file, i) => attachmentOf(file, names[i])))
    for (const { block, name } of attachments) this.names.set(block, name)
    if (this.options.save && !this.saver && !this.fixed) this.opening ??= titleOf(words, attachments)
    if (this.keeping()) await this.byAddress(attachments, signal)
    const content = attachments.flatMap(({ block, kind, name }) => (kind === 'picture' ? [{ [BLOCK.type]: BLOCK.text, [BLOCK.text]: attachedLine(name) }, block] : [block]))
    if (words) content.push({ [BLOCK.type]: BLOCK.text, [BLOCK.text]: words })
    const shown = Object.freeze(attachments.map(({ name, kind, file }) => Object.freeze({ name, kind, file })))
    return { words, content, shown }
  }

  /** The member's message in the conversation, after `before`, and on the page. */
  addMessage({ words, content, shown }, before = []) {
    this.addMember([...before, ...content])
    for (const attached of shown) this.files.set(attached.name, attached)
    this.show([...this.state.turns, Object.freeze({ kind: 'member', text: words, files: shown })])
  }

  /**
   * The member's message while a tool holds its work for them: the work held cancelled, and the
   * message made ready to go after the tools' answers (`join`).
   */
  answerHeld(words, picked) {
    const ready = this.prepare(words, picked, this.controller.signal)
    ready.catch(() => {})
    return new Promise((resolve, refuse) => {
      this.waiting = { ready, refuse }
      this.ended().then(resolve, refuse)
      for (const decide of [...this.holds.values()]) decide(false)
    })
  }

  /**
   * The message the member sent while work was held, after the tools' answers. One that can't be
   * sent, such as with a file the agent doesn't read, is refused, and the turn goes on without it.
   */
  async join(signal) {
    const waiting = this.waiting
    if (!waiting) return
    this.waiting = null
    try {
      this.addMessage(await waiting.ready)
    } catch (error) {
      if (!(signal.aborted && !(error instanceof UniwebError))) waiting.refuse(error)
    }
  }

  /** Once the turn running ends, refused with its error where it failed. */
  ended() {
    return new Promise((resolve, refuse) => {
      const unsubscribe = this.subscribe(() => {
        if (this.state.status === 'working') return
        unsubscribe()
        if (this.state.status === 'error') refuse(this.state.error)
        else resolve()
      })
    })
  }

  /**
   * Ask again where the last message went unanswered, such as after the engine couldn't be reached.
   * Nothing is asked where the agent has answered, by a reply that ended early too.
   *
   * @returns {Promise<void>}
   * @throws {UniwebError}
   */
  async retry() {
    if (!this.awaitsAnswer()) return
    const signal = this.begin()
    try {
      await this.answer(signal)
    } catch (error) {
      this.fail(error, signal)
    }
  }

  /**
   * Stop the reply, or the tool running. The reply stays in the conversation as far as it came, and
   * what streamed is charged.
   */
  stop() {
    this.controller?.abort()
  }

  /**
   * The member confirms what a tool holds (a turn whose `status` is `held`), and the tool goes on.
   *
   * @param {string} id - the tool turn's
   */
  confirm(id) {
    this.holds.get(id)?.(true)
  }

  /**
   * The member cancels what a tool holds, and the tool goes on without doing it.
   *
   * @param {string} id - the tool turn's
   */
  cancel(id) {
    this.holds.get(id)?.(false)
  }

  /** Stop, and forget the conversation: opening its name again starts a new one. */
  close() {
    this.stop()
    if (this.client.conversations?.get(this.name) === this) this.client.conversations.delete(this.name)
  }

  /** A turn starts: nothing else may run until it ends. */
  begin() {
    if (this.state.status === 'working') throw UniwebError.invalid('Busy', 'the agent is still answering: stop it, or wait for it')
    if (this.client.base === null) throw UniwebError.disabled()
    this.controller = new AbortController()
    this.set({ status: 'working', error: null, canRetry: false })
    return this.controller.signal
  }

  /** A turn that failed, or that the member stopped, which is no failure. */
  fail(error, signal) {
    this.controller = null
    if (signal.aborted && !(error instanceof UniwebError)) {
      this.note('stopped')
      this.set({ status: 'done' })
      return
    }
    this.show(this.state.turns.map(settle))
    this.set({ status: 'error', error, canRetry: passes(error) && this.awaitsAnswer() })
    throw error
  }

  /** Whether the last message is the member's, or a tool's results, which the agent hasn't answered. */
  awaitsAnswer() {
    return this.messages.at(-1)?.[TURN.role] === ROLE.member
  }

  /**
   * The agent's answer to the conversation as it stands: a reply, then a round of the tools it asks
   * for and a reply again, until it answers without one, the message's rounds run out, or the member
   * stops it.
   */
  async answer(signal) {
    this.fixed ??= await this.fix()
    if (this.options.save) this.saver ??= new Saver(this, { title: this.opening ?? '' })
    for (let round = 1; ; round += 1) {
      let reply, unfinished, early
      try {
        ;({ reply, unfinished, early } = await this.ask(signal))
      } catch (error) {
        // A conversation too large to send gives back what the call added: the member's message, on
        // the page too, so they can send it again with less, or a tool's results.
        if (error?.kind === 'too-large') this.giveBack(true)
        throw error
      }
      if (reply[AGENT.stopReason] === STOP.declined) {
        // A reply the provider's safeguards declined is not taken into the conversation, and neither
        // is what it answered: the member's message, so they can say it otherwise, or a tool's results.
        this.giveBack(false)
        this.note('declined')
        break
      }
      const content = reply[BLOCK.content]
      if (content.length) this.take(reply)
      const calls = content.filter((block) => block[BLOCK.type] === BLOCK.toolUse)
      if (early === 'stopped') {
        // A reply the member stopped is kept as far as it came, and none of its calls runs.
        if (calls.length) this.addResults(calls.map((call) => this.result(call, TOLD.skipped, true, 'skipped')))
        this.note('stopped')
        break
      }
      if (!calls.length) {
        if (early) this.note('interrupted')
        else if (reply[AGENT.stopReason] === STOP.cut) this.note('cut-off')
        break
      }
      if (round >= this.fixed.maxRounds) {
        this.addResults(calls.map((call) => this.result(call, TOLD.rounds(this.fixed.maxRounds), true, 'skipped')))
        this.note('rounds')
        break
      }
      const results = []
      for (const call of calls) results.push(await this.runTool(call, { unfinished, early }, signal))
      this.addResults(results)
      await this.join(signal)
      if (signal.aborted) {
        this.note('stopped')
        break
      }
    }
    this.controller = null
    this.set({ status: 'done' })
  }

  /**
   * What every message sends besides the conversation, fixed at the first: the instructions, and the
   * foundation's tools the owner offers, as the call carries them.
   */
  async fix() {
    const { offered, abilities } = this.tools.size ? await this.offered() : { offered: null, abilities: null }
    const sent = [...this.tools].filter(
      ([name, tool]) => (!offered || offered.includes(name)) && (typeof tool.uses !== 'string' || (abilities ?? []).includes(tool.uses)),
    )
    const made = await Promise.all(sent.map(([name, tool]) => schemaOf(name, tool, { agent: this.agent })))
    const schemas = new Map(sent.map(([name], i) => [name, made[i]]))
    const tools = sent.map(([name, tool], i) => ({
      [TOOL.name]: name,
      [TOOL.description]: tool.description,
      [TOOL.inputSchema]: made[i],
      [TOOL.inputStreamed]: true,
    }))
    return { ...this.options, tools, schemas }
  }

  /**
   * The names of the tools the owner offers, `null` for every one and where the engine can't say,
   * and the abilities the member's agent may use, such as `pictures`: a tool that uses one is sent
   * only where it is listed.
   */
  async offered() {
    try {
      const { agent } = await readAgentFor(this.client, this.agent)
      return {
        offered: Array.isArray(agent?.[AGENT.tools]) ? agent[AGENT.tools] : null,
        abilities: Array.isArray(agent?.[AGENT.abilities]) ? agent[AGENT.abilities] : null,
      }
    } catch {
      return { offered: null, abilities: null }
    }
  }

  /**
   * One call to the agent, its reply shown as it streams. A tool the owner stopped offering is taken
   * away from the conversation and the call made again, as often as the engine names another. A call
   * that brought nothing, failing in a way that passes, is made again after a pause (`PAUSES`).
   */
  async ask(signal) {
    for (let tries = 0; ; ) {
      try {
        return await this.call(signal)
      } catch (error) {
        if (this.takeAway(error)) continue
        if (signal.aborted || !passes(error) || tries >= PAUSES.length) throw error
        await pause(PAUSES[tries++], signal)
      }
    }
  }

  /**
   * A tool the engine refused the call for, which the owner no longer offers and the conversation's
   * calls still declare, taken away by a system message last in the conversation. Answers whether it
   * was.
   */
  takeAway(error) {
    const name = error?.reason === REASON.agent.toolNotAllowed ? error.extensions?.[AGENT.refusedTool] : undefined
    const declared = this.fixed.tools.some((tool) => tool[TOOL.name] === name)
    if (!declared || this.takenAway().has(name)) return false
    const removal = { [BLOCK.type]: BLOCK.toolRemoval, [BLOCK.tool]: { [BLOCK.type]: BLOCK.toolReference, [BLOCK.name]: name } }
    // Every tool taken away before the next reply goes in one message.
    const last = this.messages.at(-1)
    if (last?.[TURN.role] === ROLE.system) last[TURN.content] = [...last[TURN.content], removal]
    else this.push({ [TURN.role]: ROLE.system, [TURN.content]: [removal] })
    return true
  }

  /** The tools the conversation took away. */
  takenAway() {
    const names = new Set()
    for (const message of this.messages) {
      if (message[TURN.role] !== ROLE.system) continue
      for (const block of message[TURN.content]) if (block[BLOCK.type] === BLOCK.toolRemoval) names.add(block[BLOCK.tool]?.[BLOCK.name])
    }
    return names
  }

  /** One call to the agent, as `ask` makes it. */
  async call(signal) {
    const fixed = this.fixed
    const request = { [BODY.messages]: this.messages, [BODY.stream]: true, [BODY.cache]: AGENT.cachedAnHour }
    if (fixed.instructions) request[BODY.system] = fixed.instructions
    if (fixed.tools.length) request[BODY.tools] = fixed.tools
    if (fixed.maxTokens) request[BODY.maxTokens] = fixed.maxTokens
    if (fixed.showThinking) request[BODY.thinking] = AGENT.thinkingShown
    if (fixed.effort) request[BODY.output] = { [BODY.effort]: fixed.effort }
    const body = { [AGENT.request]: request }
    if (this.agent) body[AGENT.agent] = this.agent
    if (this.version !== null) body[AGENT.instructionsVersion] = this.version
    const res = await receiveStream(this.client, 'POST', AGENT.messages, { body, signal, accept: AGENT.streamed })
    const reader = new ReplyReader()
    const from = this.state.turns.length
    try {
      for await (const frame of eventsOf(res.body)) {
        signal.throwIfAborted()
        if (reader.take(frame)) this.showReply(from, reader)
        if (reader.credits && reader.credits !== this.state.credits) {
          // A version is 1 or more: the first the engine names is the conversation's.
          const named = reader.credits[AGENT.instructionsVersion]
          if (this.version === null && Number.isInteger(named) && named >= 1) this.version = named
          this.set({ credits: reader.credits })
        }
      }
      const reply = reader.finish()
      this.showReply(from, reader)
      return { reply, unfinished: reader.unfinished }
    } catch (error) {
      // A reply whose stream ended before it did, stopped by the member or broken off, is kept as far
      // as it came; one that brought nothing to keep leaves the page as it was, and is a failure.
      const kept = reader.asFarAsItCame()
      if (kept) {
        this.showReply(from, reader, true)
        return { reply: kept, unfinished: reader.unfinished, early: signal.aborted ? 'stopped' : 'interrupted' }
      }
      this.show(this.state.turns.slice(0, from))
      throw signal.aborted || error instanceof UniwebError ? error : UniwebError.unreachable(error)
    }
  }

  /**
   * One tool the agent asked for, run as the page gives it, and what the agent is told. `unfinished`
   * holds the calls the reply cut off before their input ended, `early` why it ended before it did.
   */
  async runTool(call, { unfinished, early }, signal) {
    const id = call[BLOCK.id]
    const name = call[BLOCK.name]
    if (signal.aborted) return this.result(call, TOLD.skipped, true, 'skipped')
    if (unfinished.has(id)) return this.result(call, early ? TOLD.broken : TOLD.unfinished, true, 'error')
    const tool = this.tools.get(name)
    if (!tool) return this.result(call, TOLD.unknown(name), true, 'error')
    // The input is checked against the schema the agent was sent, which the first message fixed.
    const problems = inputProblems(call[BLOCK.input], this.fixed.schemas.get(name) ?? NO_INPUT)
    if (problems.length) return this.result(call, TOLD.misfit(problems), true, 'error')
    this.setCall(id, { status: 'working', answer: null })
    if (signal.aborted) return this.result(call, TOLD.skipped, true, 'skipped')
    try {
      // A tool still running when the member stops is waited for no longer, whether or not it heeds
      // the signal; what it finishes after is not sent.
      const context = {
        signal,
        handles: this.handles,
        files: new Map(this.files),
        confirm: (held) => this.hold(id, held, signal),
        agent: this.agent,
        title: (text) => this.title(text, signal),
      }
      const answer = await Promise.race([(async () => tool.run(call[BLOCK.input], context))(), untilStopped(signal)])
      return this.result(call, textOf(answer), false, 'done')
    } catch (error) {
      if (signal.aborted) return this.result(call, this.unconfirmed.has(id) ? TOLD.unconfirmed : TOLD.stopped, true, 'stopped')
      return this.result(call, wordsFor(error), true, 'error')
    }
  }

  /**
   * A tool's work held for the member to confirm: its turn shows what is held until they confirm or
   * cancel it, and the answer is whether they confirmed. A member who stops, or who writes instead,
   * has confirmed nothing.
   */
  hold(id, held, signal) {
    if (signal.aborted) return Promise.resolve(false)
    // A message the member sent while work was held answers what is held after it too.
    if (this.waiting) {
      this.setCall(id, { held, confirmed: false })
      return Promise.resolve(false)
    }
    return new Promise((resolve) => {
      const decide = (confirmed) => {
        if (this.holds.get(id) !== decide) return
        this.holds.delete(id)
        signal.removeEventListener('abort', stopped)
        this.setCall(id, { status: 'working', confirmed })
        resolve(confirmed)
      }
      const stopped = () => {
        this.unconfirmed.add(id)
        decide(false)
      }
      this.holds.set(id, decide)
      signal.addEventListener('abort', stopped, { once: true })
      this.setCall(id, { status: 'held', held, confirmed: null })
    })
  }

  /**
   * The saved conversation named by what a tool made, in place of the member's first words. Before
   * its first save, the save takes the title; after it, the title is written as `renameConversation`
   * writes it. Answers whether it was named: not where the conversation isn't kept, and not where the
   * write failed, which `saveError` then says.
   */
  async title(text, signal) {
    const named = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : ''
    if (!named || named.length > CONVERSATION.titleLength) {
      throw UniwebError.invalid('Title', `a conversation's title is 1 to ${CONVERSATION.titleLength} characters`)
    }
    const saver = this.saver
    if (!this.keeping() || !saver) return false
    saver.title = named
    // An entry being made may have taken its card before the title changed.
    while (saver.running) await saver.running
    if (saver.stopped) return false
    if (!saver.made) return true
    try {
      await renameConversation(saver.id, named, { signal })
      return true
    } catch (error) {
      if (!signal?.aborted) this.unsaved(error)
      return false
    }
  }

  /** A tool's result as the agent is sent it, its state shown on the page. */
  result(call, text, isError, status) {
    const told = bounded(text)
    this.setCall(call[BLOCK.id], { status, answer: told, problems: status === 'error' ? problemsIn(told) : null })
    return resultOf(call, told, isError)
  }

  /**
   * How to put the conversation back as it is now: what the call carries and the files it names, and
   * with `shown`, the page's turns.
   */
  mark() {
    const messages = this.messages.map((message) => [message, message[TURN.content]])
    const files = new Map(this.files)
    const turns = this.state.turns
    return ({ shown = false } = {}) => {
      this.messages.splice(0, this.messages.length, ...messages.map(([message, content]) => Object.assign(message, { [TURN.content]: content })))
      this.files = files
      if (shown) this.show(turns)
    }
  }

  /**
   * A reply taken into the conversation, for good: a call declined or refused after it takes back no
   * more than what comes after it.
   */
  take(reply) {
    const message = { [TURN.role]: ROLE.agent, [TURN.content]: reply[BLOCK.content] }
    this.messages.push(message)
    this.about.set(message, { at: instant(), stop: reply[AGENT.stopReason] ?? null, model: reply[AGENT.model] ?? null })
    this.model ??= reply[AGENT.model] ?? null
    this.takeBack = { member: false, restore: this.mark() }
    this.saver?.keep(this.messages.length)
  }

  /** Whether the conversation is kept as it goes. */
  keeping() {
    return this.options.save && !this.saver?.stopped
  }

  /**
   * The pictures and PDFs the member attaches, uploaded for the conversation, which is made on the
   * engine first, and sent by their address: the conversation then sends each again as it was. A
   * text goes as its words. Where the engine refuses to keep them, the conversation goes on unsaved
   * and sends them as they are; any other failure is the message's.
   */
  async byAddress(attachments, signal) {
    const sent = attachments.filter(({ kind }) => kind !== 'text')
    if (!sent.length) return
    this.saver ??= new Saver(this, { title: this.opening ?? '' })
    const files = sent.map(({ block, name }) => {
      const source = block[BLOCK.source]
      return { name, type: source[SOURCE.mediaType], bytes: Uint8Array.from(atob(source[SOURCE.data]), (c) => c.charCodeAt(0)) }
    })
    let addresses
    try {
      await this.saver.begin()
      addresses = await uploadAsSent(files, { entity: this.saver.id, signal })
    } catch (error) {
      if (!stopsSaving(error)) throw error
      this.saver.stopped = error
      this.unsaved(error)
      return
    }
    sent.forEach(({ block }, i) => {
      this.held.set(block, { bytes: files[i].bytes, type: files[i].type })
      block[BLOCK.source] = { [SOURCE.type]: SOURCE.url, [SOURCE.address]: addresses[i] }
    })
  }

  /** A save made: the conversation as it is kept. */
  saved(saver) {
    this.set({ saved: Object.freeze({ id: saver.id, title: saver.title }), saveError: null })
  }

  /** A save that failed, tried again with the next reply unless it stopped saving. */
  unsaved(error) {
    this.set({ saveError: error, saveStopped: Boolean(this.saver?.stopped) })
  }

  /** The kept conversation's new title. */
  renamed(title) {
    if (!this.saver) return
    this.saver.title = title
    if (this.state.saved) this.set({ saved: Object.freeze({ ...this.state.saved, title }) })
  }

  /** The kept conversation removed: nothing is kept from here on. */
  removed() {
    this.saver = null
    this.options.save = false
    this.set({ saved: null, saveError: null, saveStopped: false })
  }

  /** What the call took back, and with the member's message, the page's turns too where `shown`. */
  giveBack(shown) {
    const { member, restore } = this.takeBack ?? {}
    restore?.({ shown: shown && member })
    this.takeBack = null
  }

  /** The tool calls of the reply the conversation ends on, which no result answers yet. */
  unanswered() {
    const last = this.messages.at(-1)
    if (last?.[TURN.role] !== ROLE.agent) return []
    return last[TURN.content].filter((block) => block[BLOCK.type] === BLOCK.toolUse)
  }

  /** The member's blocks, joined to the member's turn the conversation ends on, else a turn of their own. */
  addMember(content) {
    // Tools taken away for a call never answered stay last, so the next call takes them away.
    const removal = this.messages.at(-1)?.[TURN.role] === ROLE.system ? this.messages.pop() : null
    const last = this.messages.at(-1)
    if (last?.[TURN.role] === ROLE.member) last[TURN.content] = [...last[TURN.content], ...content]
    else this.push({ [TURN.role]: ROLE.member, [TURN.content]: content })
    if (removal) this.messages.push(removal)
  }

  /** The tools' results: the member's turn after the agent's. */
  addResults(results) {
    this.push({ [TURN.role]: ROLE.member, [TURN.content]: results })
  }

  /** A member's message added, at the time it is. */
  push(message) {
    this.messages.push(message)
    this.about.set(message, { at: instant(), stop: null, model: null })
  }

  /**
   * A saved conversation as it was sent (`readConversation`), to go on from: its messages, what its
   * calls were given, and its turns as the page showed them, but for its notes, of which only a reply
   * cut off is told again. It is kept as it goes from there. One never answered, its entry made for a
   * file the member attached, begins with what the page gives now, as a new conversation does.
   */
  restore(saved) {
    this.agent = saved.agent ?? null
    this.messages = saved.messages
    this.about = saved.about
    this.held = saved.held
    this.model = saved.model
    this.version = saved.version
    this.options.save = true
    this.fixed = saved.setUp
      ? {
          ...this.options,
          instructions: saved.instructions,
          tools: saved.tools,
          schemas: new Map(saved.tools.map((tool) => [tool[TOOL.name], tool[TOOL.inputSchema] ?? NO_INPUT])),
        }
      : null
    this.saver = new Saver(this, { id: saved.id, title: saved.title, count: saved.messages.length, setUp: saved.setUp })
    this.set({
      status: saved.messages.length ? 'done' : 'idle',
      turns: Object.freeze(this.turnsOf(saved.messages)),
      saved: Object.freeze({ id: saved.id, title: saved.title }),
    })
  }

  /** The turns the page showed for the messages, with the files and the calls they hold. */
  turnsOf(messages) {
    const turns = []
    const at = new Map()
    for (const message of messages) {
      const content = message[TURN.content]
      // What a system message takes away isn't the member's or the agent's, so the page shows none of it.
      if (message[TURN.role] === ROLE.system) continue
      if (message[TURN.role] === ROLE.agent) {
        for (const block of content) {
          const type = block[BLOCK.type]
          if (type === BLOCK.text && block[BLOCK.text]) turns.push(this.agentTurn(block, block[BLOCK.text], false))
          else if (type === BLOCK.thinking && block[BLOCK.thinking]) turns.push(Object.freeze({ kind: 'thinking', text: block[BLOCK.thinking], streaming: false }))
          else if (type === BLOCK.toolUse) {
            // A call whose result the conversation doesn't hold was stopped, as far as the page knows.
            this.calls.set(block[BLOCK.id], { status: 'stopped', answer: null })
            at.set(block[BLOCK.id], turns.length)
            turns.push(this.toolTurn(block, 'stopped', null))
          }
        }
        const asked = content.some((block) => block[BLOCK.type] === BLOCK.toolUse)
        if (!asked && this.about.get(message)?.stop === STOP.cut) turns.push(Object.freeze({ kind: 'note', note: 'cut-off' }))
        continue
      }
      let shown = []
      const member = (text) => {
        turns.push(Object.freeze({ kind: 'member', text, files: Object.freeze(shown) }))
        shown = []
      }
      content.forEach((block, i) => {
        const type = block[BLOCK.type]
        if (type === BLOCK.toolResult) {
          const id = block[BLOCK.toolUseId]
          const answer = typeof block[BLOCK.content] === 'string' ? block[BLOCK.content] : JSON.stringify(block[BLOCK.content])
          const status = SHOWN.get(answer) ?? (ROUNDS.test(answer) ? 'skipped' : block[BLOCK.isError] ? 'error' : 'done')
          const problems = status === 'error' ? problemsIn(answer) : null
          this.calls.set(id, { status, answer, problems })
          if (at.has(id)) turns[at.get(id)] = Object.freeze({ ...turns[at.get(id)], status, answer, problems })
        } else if (type === BLOCK.image || type === BLOCK.document) {
          shown.push(this.attachedOf(block, type === BLOCK.image ? attachedName(content[i - 1]?.[BLOCK.text]) : block[BLOCK.title]))
        } else if (type === BLOCK.text) {
          // The line naming a picture comes before it, and is no words of the member's.
          if (content[i + 1]?.[BLOCK.type] === BLOCK.image && attachedName(block[BLOCK.text]) !== null) return
          member(block[BLOCK.text])
        }
      })
      if (shown.length) member('')
    }
    return turns
  }

  /** A file the member attached, read back: as their turn shows it, by the name the agent knows. */
  attachedOf(block, named) {
    const { bytes, type } = this.held.get(block)
    const name = uniqueName(named ?? 'file', new Set(this.files.keys()))
    const kind = block[BLOCK.type] === BLOCK.image ? 'picture' : type === MEDIA.pdf ? 'pdf' : 'text'
    const attached = Object.freeze({ name, kind, file: new File([bytes], name, { type }) })
    this.names.set(block, name)
    this.files.set(name, attached)
    return attached
  }

  /** The reply's turns on the page, from `from` on, as its blocks stand. */
  showReply(from, reader, settled = false) {
    const turns = this.state.turns.slice(0, from)
    reader.reply.content.forEach((block, index) => {
      if (!block) return
      const growing = !settled && reader.open.has(index)
      const type = block[BLOCK.type]
      if (type === BLOCK.text && (block[BLOCK.text] || growing)) {
        turns.push(this.agentTurn(block, block[BLOCK.text] ?? '', growing))
      } else if (type === BLOCK.thinking && block[BLOCK.thinking]) {
        turns.push(Object.freeze({ kind: 'thinking', text: block[BLOCK.thinking], streaming: growing }))
      } else if (type === BLOCK.toolUse) {
        turns.push(this.toolTurn(block, reader.open.has(index) ? 'writing' : 'asked', growing ? reader.written(index) : null))
      }
    })
    this.show(turns)
  }

  /** The agent's words as the page shows them, from the text block they are in. */
  agentTurn(block, text, streaming) {
    if (!this.options.richText) return Object.freeze({ kind: 'agent', text, streaming })
    return Object.freeze({ kind: 'agent', text, richText: this.richTextOf(text, block), streaming })
  }

  /**
   * The Markdown reader loaded, for a page that asked for the agent's words as rich text: the turns
   * are shown again with it once it has. A load that failed is tried again with the next words.
   */
  loadReader() {
    if (loadedMarkdownReader()) return
    this.reading ??= markdownReader().then(
      () => this.show(this.state.turns.map((turn) => (turn.kind === 'agent' && turn.richText === null ? Object.freeze({ ...turn, richText: this.richTextOf(turn.text) }) : turn))),
      () => {
        this.reading = null
      },
    )
  }

  /**
   * The agent's words as stored rich text, or `null` until the Markdown reader has loaded. Words read
   * before are read again only where they grew. Words the reader fails on are `null`, and the page
   * shows them as they are.
   */
  richTextOf(text, block) {
    const read = loadedMarkdownReader()
    if (!read) {
      this.loadReader()
      return null
    }
    const before = block && this.richTexts.get(block)
    if (before?.text === text) return before.richText
    let richText
    try {
      richText = read(text)
    } catch {
      richText = null
    }
    if (block) this.richTexts.set(block, { text, richText })
    return richText
  }

  /** A tool call as the page shows it. */
  toolTurn(block, status, written) {
    const call = this.calls.get(block[BLOCK.id])
    const turn = {
      kind: 'tool',
      id: block[BLOCK.id],
      name: block[BLOCK.name],
      input: status === 'writing' ? null : (block[BLOCK.input] ?? null),
      status: call?.status ?? status,
      answer: call?.answer ?? null,
      problems: call?.problems ?? null,
    }
    if (written !== null) turn.written = written
    if (call && 'held' in call) Object.assign(turn, { held: call.held, confirmed: call.confirmed })
    return Object.freeze(turn)
  }

  /** A tool call's state changed: its turn shows it. */
  setCall(id, state) {
    const call = { ...this.calls.get(id), ...state }
    this.calls.set(id, call)
    this.show(this.state.turns.map((turn) => (turn.kind === 'tool' && turn.id === id ? Object.freeze({ ...turn, ...call }) : turn)))
  }

  /** A note: why the agent stopped other than by answering. */
  note(note) {
    this.show([...this.state.turns.map(settle), Object.freeze({ kind: 'note', note })])
  }

  show(turns) {
    this.set({ turns: Object.freeze(turns) })
  }

  set(patch) {
    this.state = Object.freeze({ ...this.state, ...patch })
    for (const listener of this.listeners) listener()
  }
}

/** A tool's result as the agent is sent it. */
function resultOf(call, text, isError) {
  const out = { [BLOCK.type]: BLOCK.toolResult, [BLOCK.toolUseId]: call[BLOCK.id], [BLOCK.content]: text.replace(NUL, '') }
  if (isError) out[BLOCK.isError] = true
  return out
}

/** A tool's answer as the agent is sent it: whole, or cut at `MAX_ANSWER` characters, saying so. */
function bounded(text) {
  if (text.length <= MAX_ANSWER) return text
  // Never between the two halves of a character outside the Basic Multilingual Plane.
  const end = /[\uD800-\uDBFF]/.test(text[MAX_ANSWER - 1]) ? MAX_ANSWER - 1 : MAX_ANSWER
  const [held, most] = [text.length, MAX_ANSWER].map((n) => n.toLocaleString('en'))
  return `${text.slice(0, end)}\n\n[The answer is cut here: it held ${held} characters, and an answer you are sent holds at most ${most}.]`
}

/**
 * Whether a call that failed may answer if made again in a moment: the provider busy, or the engine
 * unreachable or failing, but not unavailable as it answers when it offers no agent, which a moment
 * doesn't change.
 */
function passes(error) {
  if (!(error instanceof UniwebError)) return false
  return error.kind === 'rate-limited' || (error.kind === 'unavailable' && error.status !== 503)
}

/** A pause of `ms` milliseconds, ended by the member stopping. */
function pause(ms, signal) {
  return new Promise((resolve, refuse) => {
    const stopped = () => {
      clearTimeout(timer)
      refuse(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stopped)
      resolve()
    }, ms)
    signal.addEventListener('abort', stopped, { once: true })
  })
}

/** Refuses once the signal is aborted. */
function untilStopped(signal) {
  return new Promise((_, refuse) => {
    if (signal.aborted) refuse(signal.reason)
    else signal.addEventListener('abort', () => refuse(signal.reason), { once: true })
  })
}

/** A turn no longer growing. */
function settle(turn) {
  return turn.streaming ? Object.freeze({ ...turn, streaming: false }) : turn
}

/** The page's tools by name, each checked as the build checks a declaration, with its `run`. */
function toolsOf(tools) {
  const out = new Map()
  if (tools == null) return out
  if (typeof tools !== 'object' || Array.isArray(tools)) throw UniwebError.invalid('Tools', 'tools are a map of each tool’s name to its declaration and run')
  for (const [name, tool] of Object.entries(tools)) {
    if (!TOOL_NAME.test(name)) throw UniwebError.invalid('Tool Name', `a tool's name is 1 to 128 letters, digits, _ or -; got ${JSON.stringify(name)}`)
    if (!tool || typeof tool !== 'object') throw UniwebError.invalid('Tool', `${name} is its declaration, with a run`)
    if (typeof tool.description !== 'string' || !tool.description.trim()) throw UniwebError.invalid('Tool Description', `${name} needs a description: what it does, for the model`)
    if (tool.input_schema !== undefined && typeof tool.input_schema !== 'function' && !isSchema(tool.input_schema)) {
      throw UniwebError.invalid('Tool Input', `${name}'s input_schema is a JSON Schema object, or a function that answers one`)
    }
    if (typeof tool.run !== 'function') throw UniwebError.invalid('Tool Run', `${name} needs a run: what the page does when the agent asks for it`)
    out.set(name, tool)
  }
  return out
}

const isSchema = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** A tool's input schema as the agent is sent it: as declared, or as its function answers it. */
async function schemaOf(name, tool, context) {
  if (typeof tool.input_schema !== 'function') return tool.input_schema ?? NO_INPUT
  const schema = await tool.input_schema(context)
  if (!isSchema(schema)) throw UniwebError.invalid('Tool Input', `${name}'s input_schema answered ${JSON.stringify(schema)}, where a JSON Schema object is expected`)
  return schema
}

/** What a tool answered, as text for the agent: its words, or any other value as JSON. */
function textOf(answer) {
  if (typeof answer === 'string') return answer || 'Done.'
  if (answer == null) return 'Done.'
  try {
    return JSON.stringify(answer)
  } catch {
    return String(answer)
  }
}

/** A tool that threw, in words for the agent: what refused it, and why. */
function wordsFor(error) {
  const problems = problemLines(error?.problems)
  if (problems.length) {
    // A message that names the problems already is told as it is; any other leads them, as it is
    // where it ends in a colon, else with what to do.
    const lead = String(error?.message ?? '').trim()
    if (problemsIn(lead)?.join('\n') === problems.join('\n')) return lead
    return problemsTold(lead.endsWith(':') ? lead : `${lead.replace(/[\s.]+$/, '') || 'Not done'}. Correct these, then call it again:`, problems)
  }
  if (error instanceof UniwebError) {
    const why = [error.kind, error.reason].filter(Boolean).join(', ')
    return `Refused (${why}): ${error.detail || error.title || error.message}`
  }
  return String(error?.message ?? error) || 'The tool failed.'
}

/** A problem as one line: any text of it, its line breaks made spaces. */
function problemLines(problems) {
  if (!Array.isArray(problems)) return []
  return problems.map((problem) => (typeof problem === 'string' ? problem.replace(/\s+/g, ' ').trim() : '')).filter(Boolean)
}

/**
 * A refusal for problems, as the agent is told it: a line ending in a colon, then each problem on a
 * line of its own after `- `. `problemsIn` reads them back, from a saved conversation too.
 */
function problemsTold(lead, problems) {
  return `${lead}\n${problems.map((problem) => `- ${problem}`).join('\n')}`
}

/**
 * The problems a tool's answer names, as `problemsTold` words them: the lines after `- ` that end it,
 * after a line ending in a colon. `null` for an answer that names none.
 */
function problemsIn(answer) {
  const lines = String(answer ?? '').split('\n')
  let first = lines.length
  while (first > 1 && lines[first - 1].startsWith('- ')) first -= 1
  if (first === lines.length || !lines[first - 1].trimEnd().endsWith(':')) return null
  return Object.freeze(lines.slice(first).map((line) => line.slice(2)))
}
