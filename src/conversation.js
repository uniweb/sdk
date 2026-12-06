/**
 * A member's conversation with the site's agent: what they send, the agent's replies as they stream,
 * and the foundation's tools the agent asks for, run in the page, as the member. No React.
 *
 * The conversation is kept as the call carries it, and only ever added to: the foundation's
 * instructions and tools as they were at its first message, and each turn as it was sent and
 * answered, the agent's thinking included, go again unchanged with every message after.
 */
import { AGENT } from './engine.js'
import { readAgentFor } from './agent.js'
import { receiveStream, requireClient, viewerKey } from './client.js'
import { UniwebError } from './errors.js'
import { attachedLine, attachmentOf, fileName, uniqueName } from './attachments.js'
import { Handles } from './handles.js'
import { inputProblems } from './input-check.js'
import { eventsOf, ReplyReader } from './replies.js'

const { block: BLOCK, body: BODY, turn: TURN, role: ROLE, tool: TOOL, stop: STOP } = AGENT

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
  rounds: (n) => `Not run: this message reached its limit of ${n} steps. Say what is done and what is left, and ask whether to go on.`,
  misfit: (problems) => `Not run: the input doesn't fit this tool's input_schema.\n${problems.map((p) => `- ${p}`).join('\n')}\nCall it again with the input corrected.`,
  skipped: 'Not run: the member stopped the work before it ran.',
  stopped: 'The member stopped this while it ran, so it may have done part of its work.',
  lost: 'This call’s result is not in the conversation, so whether it did its work is unknown: check before doing it again.',
}

const EMPTY = Object.freeze([])

/** The options a conversation has until its page gives others. */
const DEFAULTS = Object.freeze({ instructions: null, maxTokens: null, effort: null, showThinking: false, maxRounds: MAX_ROUNDS })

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
 * `state` is `{ status, turns, error, credits }`: `status` is `idle`, `working` while the agent
 * answers or a tool runs, `done` once it has answered, or `error`; `turns` the conversation as a page
 * shows it; `credits` the viewer's month as the engine counted it after the last call, `{ period,
 * charged, used, allowance }`. A turn is one of:
 * - `{ kind: 'member', text, files }`: what the member sent, each file `{ name, kind, file }`, its kind
 *   `picture`, `pdf` or `text`, and its name the one the agent knows it by: its own, or where an
 *   earlier file of the conversation has that name, it with a number, `photo (2).jpg`;
 * - `{ kind: 'agent', text, streaming }`: the agent's words, in Markdown, `streaming` while they come;
 * - `{ kind: 'thinking', text, streaming }`: the agent's thinking, summarized, with `showThinking`;
 * - `{ kind: 'tool', id, name, input, status, answer, written?, held?, confirmed? }`: a tool the agent
 *   asked for. `status` is `writing` while the agent writes its input (`written`, how much so far, in
 *   characters), `asked`, `working` while it runs, `held` while it waits for the member to confirm
 *   what it holds (`held`, as the tool gave it), `done`, `error`, `stopped` when the member stopped it
 *   running, or `skipped` when it didn't run; `answer`, what the agent was told; `confirmed`, once the
 *   member answered, whether they confirmed;
 * - `{ kind: 'note', note }`: why the agent stopped other than by answering: `cut-off` at the length a
 *   reply may have (`maxTokens`), `rounds` at the message's limit, `stopped` by the member, or
 *   `declined` by the model's provider: the reply is left out of the conversation, and so is what it
 *   answered, the member's message, so they can say it otherwise, or after a tool, its results.
 *
 * What the agent did stays in the conversation: a reply once taken is never taken back. A tool call
 * whose result the conversation doesn't hold, such as one whose results a declined reply read, is
 * answered with the member's next message, the agent told that its result is not in the conversation.
 *
 * @param {string} name - the page's name for the conversation
 * @param {object} [options]
 * @param {string} [options.instructions] - the foundation's, which the engine sends after the owner's
 * @param {Record<string, { description: string, input_schema?: object|(() => object|Promise<object>), run: (input: object, context: { signal: AbortSignal, handles: import('./handles.js').Handles, files: Map<string, { name: string, kind: string, file: Blob }>, confirm: (held: *) => Promise<boolean> }) => Promise<*>|* }>} [options.tools] -
 *   each tool by its name: its declaration, as `src/tools/` holds it, and the `run` that does what the
 *   agent asks. Only the tools the owner offers are sent, so the agent never sees another. An
 *   `input_schema` that is a function is asked for the schema once, when the first message fixes the
 *   tools, for a schema made from what the page reads, such as a type's definition. A `run` is
 *   given an input that fits the tool's `input_schema`: one that doesn't is answered with its
 *   problems, and the tool doesn't run (`input-check.js`). It checks what a schema can't say as it
 *   would a form's. It answers the agent with text, or with any other value, sent as JSON, and throws
 *   to refuse, its message the words the agent is told. `signal` aborts when the member stops;
 *   `handles` names entries briefly for this conversation (`handles.js`); `files` holds the files
 *   the member attached in it, by the name the agent knows each by, as their turn shows them;
 *   `confirm(held)` holds the work for the member to confirm, its turn showing `held`, and answers
 *   whether they did, `false` once they stop
 * @param {number} [options.maxTokens] - the longest reply, in tokens; the engine's default when left out
 * @param {'low'|'medium'|'high'} [options.effort] - how hard the agent works at each reply; the model's
 *   default when left out
 * @param {boolean} [options.showThinking] - stream the agent's thinking, summarized, as turns of its own
 * @param {number} [options.maxRounds] - the calls to the agent one message makes at most, 20 unless given
 * @returns {Conversation}
 * @throws {UniwebError} `invalid` for an option that isn't one; `disabled` on a page with no runtime
 */
export function openConversation(name, options) {
  if (typeof name !== 'string' || !name) throw UniwebError.invalid('No Name', 'openConversation needs the name the page keeps it under')
  const client = requireClient()
  client.conversations ??= new Map()
  const found = client.conversations.get(name)
  if (found?.viewer === viewerKey(client)) {
    found.configure(options)
    return found
  }
  // Another viewer's, from before they signed in or out, is never theirs.
  found?.close()
  const conversation = new Conversation(client, name, options)
  client.conversations.set(name, conversation)
  return conversation
}

export class Conversation {
  constructor(client, name, options) {
    this.client = client
    this.name = name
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
    /** Each tool call's state, by its id: `{ status, answer, held?, confirmed? }`. */
    this.calls = new Map()
    /** The member's answer to each held call, by its id, awaited by its tool. */
    this.holds = new Map()
    /** The short names its tools give entries. */
    this.handles = new Handles()
    /** The files the member attached, by the name the agent knows each by. */
    this.files = new Map()
    this.listeners = new Set()
    this.controller = null
    this.state = Object.freeze({ status: 'idle', turns: EMPTY, error: null, credits: null })
    /** The foundation's tools by name, each with the `run` its page gave. */
    this.tools = new Map()
    this.options = { ...DEFAULTS }
    this.configure(options)
  }

  /**
   * Take the options the page gives, leaving the others as they are: the tools every time, since a
   * page's `run`s are its own, and the rest until the first message.
   */
  configure({ instructions, tools, maxTokens, effort, showThinking, maxRounds } = {}) {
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
    const given = { instructions, maxTokens, effort, showThinking, maxRounds }
    for (const [key, value] of Object.entries(given)) if (value !== undefined) this.options[key] = value ?? DEFAULTS[key]
    this.options.showThinking = Boolean(this.options.showThinking)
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
   * @param {string} [text]
   * @param {{ files?: Iterable<Blob> }} [options] - pictures, PDFs and texts (`attachments.js`)
   * @returns {Promise<void>} once the agent has answered, or the member stopped it
   * @throws {UniwebError} the engine's refusal, such as `spent` once the month's credits are, or
   *   `too-large` for a conversation larger than the engine takes, which takes back what the call
   *   added since the agent's last reply: the member's message, on the page too, so they can send it
   *   with less, or after a tool, its results; `invalid` for an empty message or a file the agent
   *   doesn't read; `disabled` on a site with no engine
   */
  async send(text = '', { files } = {}) {
    const words = typeof text === 'string' ? text.trim() : ''
    const picked = files ? Array.from(files) : []
    if (!words && !picked.length) throw UniwebError.invalid('Empty Message', 'send needs the member’s words, or files')
    const signal = this.begin()
    try {
      // Each file is named once in the conversation, so the agent can name it to a tool.
      const taken = new Set(this.files.keys())
      const names = picked.map((file) => {
        const name = uniqueName(fileName(file), taken)
        taken.add(name)
        return name
      })
      const attachments = await Promise.all(picked.map((file, i) => attachmentOf(file, names[i])))
      // A call the conversation holds no result for is answered first, as the provider requires.
      const lost = this.unanswered().map((call) => resultOf(call, TOLD.lost, true))
      const content = attachments.flatMap(({ block, kind, name }) => (kind === 'picture' ? [{ [BLOCK.type]: BLOCK.text, [BLOCK.text]: attachedLine(name) }, block] : [block]))
      if (words) content.push({ [BLOCK.type]: BLOCK.text, [BLOCK.text]: words })
      this.takeBack = { member: true, restore: this.mark() }
      this.addMember([...lost, ...content])
      const shown = Object.freeze(attachments.map(({ name, kind, file }) => Object.freeze({ name, kind, file })))
      for (const attached of shown) this.files.set(attached.name, attached)
      this.show([...this.state.turns, Object.freeze({ kind: 'member', text: words, files: shown })])
      await this.answer(signal)
    } catch (error) {
      this.fail(error, signal)
    }
  }

  /**
   * Ask again where the last message went unanswered, such as after the engine couldn't be reached.
   * Nothing is asked where the agent has answered.
   *
   * @returns {Promise<void>}
   * @throws {UniwebError}
   */
  async retry() {
    if (this.messages.at(-1)?.[TURN.role] !== ROLE.member) return
    const signal = this.begin()
    try {
      await this.answer(signal)
    } catch (error) {
      this.fail(error, signal)
    }
  }

  /** Stop the reply, or the tool running: what streamed stays on the page, and is charged. */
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
    this.set({ status: 'working', error: null })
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
    this.set({ status: 'error', error })
    throw error
  }

  /**
   * The agent's answer to the conversation as it stands: a reply, then a round of the tools it asks
   * for and a reply again, until it answers without one, the message's rounds run out, or the member
   * stops it.
   */
  async answer(signal) {
    this.fixed ??= await this.fix()
    for (let round = 1; ; round += 1) {
      let reply, unfinished
      try {
        ;({ reply, unfinished } = await this.ask(signal))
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
      if (!calls.length) {
        if (reply[AGENT.stopReason] === STOP.cut) this.note('cut-off')
        break
      }
      if (round >= this.fixed.maxRounds) {
        this.addResults(calls.map((call) => this.result(call, TOLD.rounds(this.fixed.maxRounds), true, 'skipped')))
        this.note('rounds')
        break
      }
      const results = []
      for (const call of calls) results.push(await this.runTool(call, unfinished, signal))
      this.addResults(results)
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
    const offered = this.tools.size ? await this.offered() : null
    const sent = [...this.tools].filter(([name]) => !offered || offered.includes(name))
    const made = await Promise.all(sent.map(([name, tool]) => schemaOf(name, tool)))
    const schemas = new Map(sent.map(([name], i) => [name, made[i]]))
    const tools = sent.map(([name, tool], i) => ({
      [TOOL.name]: name,
      [TOOL.description]: tool.description,
      [TOOL.inputSchema]: made[i],
      [TOOL.inputStreamed]: true,
    }))
    return { ...this.options, tools, schemas }
  }

  /** The names of the tools the owner offers; `null` for every one, and where the engine can't say. */
  async offered() {
    try {
      const { agent } = await readAgentFor(this.client)
      return Array.isArray(agent?.[AGENT.tools]) ? agent[AGENT.tools] : null
    } catch {
      return null
    }
  }

  /** One call to the agent, its reply shown as it streams. */
  async ask(signal) {
    const fixed = this.fixed
    const request = { [BODY.messages]: this.messages, [BODY.stream]: true }
    if (fixed.instructions) request[BODY.system] = fixed.instructions
    if (fixed.tools.length) request[BODY.tools] = fixed.tools
    if (fixed.maxTokens) request[BODY.maxTokens] = fixed.maxTokens
    if (fixed.showThinking) request[BODY.thinking] = AGENT.thinkingShown
    if (fixed.effort) request[BODY.output] = { [BODY.effort]: fixed.effort }
    const res = await receiveStream(this.client, 'POST', AGENT.messages, { body: { [AGENT.request]: request }, signal, accept: AGENT.streamed })
    const reader = new ReplyReader()
    const from = this.state.turns.length
    try {
      for await (const frame of eventsOf(res.body)) {
        signal.throwIfAborted()
        if (reader.take(frame)) this.showReply(from, reader)
        if (reader.credits && reader.credits !== this.state.credits) this.set({ credits: reader.credits })
      }
      const reply = reader.finish()
      this.showReply(from, reader)
      return { reply, unfinished: reader.unfinished }
    } catch (error) {
      this.showReply(from, reader, true)
      throw error
    }
  }

  /** One tool the agent asked for, run as the page gives it, and what the agent is told. */
  async runTool(call, unfinished, signal) {
    const id = call[BLOCK.id]
    const name = call[BLOCK.name]
    if (signal.aborted) return this.result(call, TOLD.skipped, true, 'skipped')
    if (unfinished.has(id)) return this.result(call, TOLD.unfinished, true, 'error')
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
      const context = { signal, handles: this.handles, files: new Map(this.files), confirm: (held) => this.hold(id, held, signal) }
      const answer = await Promise.race([(async () => tool.run(call[BLOCK.input], context))(), untilStopped(signal)])
      return this.result(call, textOf(answer), false, 'done')
    } catch (error) {
      if (signal.aborted) return this.result(call, TOLD.stopped, true, 'stopped')
      return this.result(call, wordsFor(error), true, 'error')
    }
  }

  /**
   * A tool's work held for the member to confirm: its turn shows what is held until they confirm or
   * cancel it, and the answer is whether they confirmed. A member who stops has confirmed nothing.
   */
  hold(id, held, signal) {
    if (signal.aborted) return Promise.resolve(false)
    return new Promise((resolve) => {
      const decide = (confirmed) => {
        if (this.holds.get(id) !== decide) return
        this.holds.delete(id)
        signal.removeEventListener('abort', stopped)
        this.setCall(id, { status: 'working', confirmed })
        resolve(confirmed)
      }
      const stopped = () => decide(false)
      this.holds.set(id, decide)
      signal.addEventListener('abort', stopped, { once: true })
      this.setCall(id, { status: 'held', held, confirmed: null })
    })
  }

  /** A tool's result as the agent is sent it, its state shown on the page. */
  result(call, text, isError, status) {
    this.setCall(call[BLOCK.id], { status, answer: text })
    return resultOf(call, text, isError)
  }

  /**
   * How to put the conversation back as it is now: what the call carries and the files it names, and
   * with `shown`, the page's turns.
   */
  mark() {
    const length = this.messages.length
    const last = this.messages.at(-1)
    const content = last?.[TURN.content]
    const files = new Map(this.files)
    const turns = this.state.turns
    return ({ shown = false } = {}) => {
      this.messages.length = length
      if (last) last[TURN.content] = content
      this.files = files
      if (shown) this.show(turns)
    }
  }

  /**
   * A reply taken into the conversation, for good: a call declined or refused after it takes back no
   * more than what comes after it.
   */
  take(reply) {
    this.messages.push({ [TURN.role]: ROLE.agent, [TURN.content]: reply[BLOCK.content] })
    this.takeBack = { member: false, restore: this.mark() }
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
    const last = this.messages.at(-1)
    if (last?.[TURN.role] === ROLE.member) last[TURN.content] = [...last[TURN.content], ...content]
    else this.messages.push({ [TURN.role]: ROLE.member, [TURN.content]: content })
  }

  /** The tools' results: the member's turn after the agent's. */
  addResults(results) {
    this.messages.push({ [TURN.role]: ROLE.member, [TURN.content]: results })
  }

  /** The reply's turns on the page, from `from` on, as its blocks stand. */
  showReply(from, reader, settled = false) {
    const turns = this.state.turns.slice(0, from)
    reader.reply.content.forEach((block, index) => {
      if (!block) return
      const growing = !settled && reader.open.has(index)
      const type = block[BLOCK.type]
      if (type === BLOCK.text && (block[BLOCK.text] || growing)) {
        turns.push(Object.freeze({ kind: 'agent', text: block[BLOCK.text] ?? '', streaming: growing }))
      } else if (type === BLOCK.thinking && block[BLOCK.thinking]) {
        turns.push(Object.freeze({ kind: 'thinking', text: block[BLOCK.thinking], streaming: growing }))
      } else if (type === BLOCK.toolUse) {
        turns.push(this.toolTurn(block, reader.open.has(index) ? 'writing' : 'asked', growing ? reader.written(index) : null))
      }
    })
    this.show(turns)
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
  const out = { [BLOCK.type]: BLOCK.toolResult, [BLOCK.toolUseId]: call[BLOCK.id], [BLOCK.content]: text }
  if (isError) out[BLOCK.isError] = true
  return out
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
async function schemaOf(name, tool) {
  if (typeof tool.input_schema !== 'function') return tool.input_schema ?? NO_INPUT
  const schema = await tool.input_schema()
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
  if (error instanceof UniwebError) {
    const why = [error.kind, error.reason].filter(Boolean).join(', ')
    return `Refused (${why}): ${error.detail || error.title || error.message}`
  }
  return String(error?.message ?? error) || 'The tool failed.'
}
