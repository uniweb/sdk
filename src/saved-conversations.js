/**
 * A member's conversations with the site's agent, kept on the engine as they go: each an entry of
 * the type every engine holds for conversations (`CONVERSATION`), saved after each reply, listed,
 * read back as it was sent, renamed and removed. No React.
 *
 * A saved conversation holds what was sent, byte for byte: each message whole, every value of each
 * of its blocks, and each file the member attached as the agent was sent it, uploaded for the entry:
 * a picture or a PDF by the address it was sent by, a text as its words. Read back, it is sent again
 * as it was, since the model's provider binds the agent's reasoning to everything sent before it. A
 * block holding a value the type has no field for is refused, never kept without it.
 */
import { AGENT, CONVERSATION, ITEM, OP, READ } from './engine.js'
import { readingClient, requireClient } from './client.js'
import { createEntity, deleteEntity, listEntities, readEntity } from './entries.js'
import { writeItems } from './items.js'
import { uploadAsSent } from './uploads.js'
import { isPdf, pictureType } from './attachments.js'
import { UniwebError } from './errors.js'
import { agentName } from './agent.js'
import { isUuid, uuidv7 } from './uuid.js'

const { block: BLOCK, source: SOURCE, turn: TURN, mediaType: MEDIA } = AGENT
const { section: SECTION, card: CARD, setup: SETUP, message: MESSAGE, part: PART, row: ROW } = CONVERSATION

/** How long a title made from the member's first words is, in characters: a line of a list. */
export const TITLE_LENGTH = 60

/**
 * A conversation's title from its first message: the member's words, cut at a word to a line, else
 * the first file's name.
 *
 * @param {string} words
 * @param {Array<{ name: string }>} [files]
 * @returns {string}
 */
export function titleOf(words, files = []) {
  const text = String(words ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return files[0]?.name ?? ''
  if (text.length <= TITLE_LENGTH) return text
  const head = text.slice(0, TITLE_LENGTH + 1)
  const space = head.lastIndexOf(' ')
  const cut = space > TITLE_LENGTH / 2 ? head.slice(0, space) : text.slice(0, TITLE_LENGTH)
  return `${cut.replace(/[\s,.;:!?-]+$/, '')}…`
}

/** An instant as a message keeps it: to the second. */
export const instant = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')

/** A refusal no later try changes, which stops saving: the conversation goes on unsaved. */
export const stopsSaving = (error) => error?.kind === 'invalid' || error?.kind === 'forbidden'

/** The values the type keeps of each kind of block, every one of them; a block holding another is refused. */
const KEPT = {
  [BLOCK.text]: [BLOCK.type, BLOCK.text],
  [BLOCK.image]: [BLOCK.type, BLOCK.source],
  [BLOCK.document]: [BLOCK.type, BLOCK.source, BLOCK.title],
  [BLOCK.thinking]: [BLOCK.type, BLOCK.thinking, BLOCK.signature],
  [BLOCK.redactedThinking]: [BLOCK.type, BLOCK.data],
  [BLOCK.toolUse]: [BLOCK.type, BLOCK.id, BLOCK.name, BLOCK.input, BLOCK.caller],
  [BLOCK.toolResult]: [BLOCK.type, BLOCK.toolUseId, BLOCK.content, BLOCK.isError],
  [BLOCK.toolRemoval]: [BLOCK.type, BLOCK.tool],
}

/**
 * Keeps a conversation on the engine as it goes. After each reply taken into the conversation, every
 * message up to it that isn't kept yet is added, each whole, in order, the first save making the
 * entry with its setup, unless a file the member attached made it before. One save runs at a time,
 * and one that fails is tried again with the next reply, unless it can never be kept: a block the
 * type can't keep, or a conversation that went on elsewhere, such as in another tab, stops saving.
 *
 * The conversation it keeps gives it `messages`, `about` (each message's `{ at, stop, model }`),
 * `names` (each file block's name), `fixed` (what its calls were given), `model` and `version` (the
 * model that answered first and the version of the owner's instructions, as the engine named them),
 * and `saved(saver)` and `unsaved(error)`, which it calls as each save ends.
 */
export class Saver {
  constructor(conversation, { id = null, title = '', count = 0, setUp = id != null } = {}) {
    this.conversation = conversation
    /** The entry's uuid: made before the first save, so a save sent twice makes one entry. */
    this.id = id ?? uuidv7()
    /** Whether the entry is made, and whether it holds its setup, which one never answered doesn't. */
    this.made = id != null
    this.setUp = setUp
    this.title = title
    /** How many of the conversation's messages the entry holds. */
    this.count = count
    this.wanted = count
    this.running = null
    /** The refusal that stopped saving. */
    this.stopped = null
  }

  /**
   * The entry made with its card alone, if it isn't yet, for a file the member attached to be kept
   * with it before the first reply is in. A save running ends first.
   */
  async begin() {
    while (this.running) await this.running
    if (this.made) return
    const making = createEntity({ schema: CONVERSATION.type, uuid: this.id, items: [this.card()] }).then(() => {
      this.made = true
    })
    this.running = making.catch(() => {}).finally(() => {
      this.running = null
    })
    await making
    // A reply kept while the entry was made is saved now.
    if (this.count < this.wanted) this.keep(this.wanted)
  }

  /** Keep the conversation's messages up to `upTo`. */
  keep(upTo) {
    if (this.stopped) return
    this.wanted = Math.max(this.wanted, upTo)
    this.running ??= this.run().finally(() => {
      this.running = null
    })
  }

  /** Every save wanted, in order, until one fails. */
  async run() {
    while (!this.stopped && this.count < this.wanted) {
      try {
        await this.save(this.wanted)
        this.conversation.saved(this)
      } catch (error) {
        if (stopsSaving(error)) this.stopped = error
        this.conversation.unsaved(error)
        return
      }
    }
  }

  /** The messages from what the entry holds up to `upTo`, added; the setup with the first. */
  async save(upTo) {
    const { messages, about, names } = this.conversation
    const kept = messages.slice(this.count, upTo)
    for (const message of kept) for (const block of blocksOf(message)) refuseUnkept(block)
    const texts = textsIn(kept, names)
    const setup = this.setUp ? [] : this.setup()
    const itemsWith = (addresses) => kept.flatMap((message, i) => itemsOfMessage(message, this.count + i, about.get(message) ?? {}, addresses))
    if (!this.made && !texts.length) {
      // The entry with its card, its setup and its first messages, in one.
      await createEntity({ schema: CONVERSATION.type, uuid: this.id, items: [this.card(), ...setup, ...itemsWith(new Map())] })
      this.made = this.setUp = true
      this.count = upTo
      return
    }
    // A text is kept with an entry that exists.
    if (!this.made) {
      await createEntity({ schema: CONVERSATION.type, uuid: this.id, items: [this.card()] })
      this.made = true
    }
    const urls = await uploadAsSent(texts, { entity: this.id })
    const addresses = new Map(texts.map((file, i) => [file.block, urls[i]]))
    try {
      await writeItems({ schema: CONVERSATION.type, uuid: this.id, ops: [...setup, ...itemsWith(addresses)].map((item) => ({ kind: 'create', ...item })) })
      this.setUp = true
      this.count = upTo
    } catch (error) {
      if (error?.status !== 409 || error.reason !== CONVERSATION.taken) throw error
      await this.settle(error, kept, upTo)
    }
  }

  /**
   * A save refused because a place it adds a message at is held: by the same message, where an
   * earlier try's answer never came, or by another writer's, which stops saving.
   */
  async settle(error, kept, upTo) {
    const { status, entity } = await readEntity({ schema: CONVERSATION.type, uuid: this.id })
    if (status !== 'ready') throw error
    const held = new Map()
    for (const item of entity[READ.hydrated][READ.items]) {
      if (item.section === SECTION.messages) held.set(item[OP.data]?.[MESSAGE.index], item[OP.data])
    }
    const mine = kept.filter((message, i) => {
      const there = held.get(this.count + i)
      return there && there[MESSAGE.role] === message[TURN.role] && there[MESSAGE.at] === this.conversation.about.get(message)?.at
    })
    if (mine.length !== kept.length) {
      this.stopped = new UniwebError({
        status: 409,
        title: 'Changed Elsewhere',
        detail: 'this conversation went on elsewhere, such as in another tab: reopen it to see where it stands',
        kind: 'conflict',
        reason: error.reason,
      })
      throw this.stopped
    }
    this.count = upTo
  }

  /** The entry's card: its title, and the agent it is with, by its name where it isn't `default`. */
  card() {
    const { agent } = this.conversation
    return {
      section: SECTION.card,
      data: { [CARD.title]: this.title.slice(0, CONVERSATION.titleLength), [CARD.agent]: CONVERSATION.agent, ...(agent && { [CARD.solutionAgent]: agent }) },
    }
  }

  /** The entry's setup: the model and the version of the instructions it began with, and what its calls were given. */
  setup() {
    const { fixed, model, version } = this.conversation
    const setup = uuidv7()
    const data = { [SETUP.model]: model, [SETUP.version]: version }
    if (fixed.instructions) data[SETUP.instructions] = fixed.instructions
    return [{ section: SECTION.setup, uuid: setup, data }, ...fixed.tools.map((tool) => ({ section: SECTION.tools, parent: setup, data: { ...tool } }))]
  }
}

/** A block holding a value the type has no field for is refused, so nothing is kept without it. */
function refuseUnkept(block) {
  const kind = block[BLOCK.type]
  const kept = KEPT[kind]
  if (!kept) throw UniwebError.invalid('Not Kept', `a saved conversation keeps no ${kind} block`)
  const other = Object.keys(block).find((key) => !kept.includes(key))
  if (other) throw UniwebError.invalid('Not Kept', `a saved conversation keeps no ${other} of a ${kind} block`)
}

/** A message's blocks, the blocks a tool result holds among them. */
function* blocksOf(message) {
  for (const block of message[TURN.content]) {
    yield block
    if (block[BLOCK.type] === BLOCK.toolResult && Array.isArray(block[BLOCK.content])) yield* block[BLOCK.content]
  }
}

/**
 * The texts the messages hold, each with its bytes and the name the conversation gives it, to keep
 * with the conversation. A picture or a PDF was sent by its address, which is kept.
 */
function textsIn(messages, names) {
  const files = []
  for (const message of messages) {
    for (const block of blocksOf(message)) {
      const type = block[BLOCK.type]
      if (type !== BLOCK.image && type !== BLOCK.document) continue
      const source = block[BLOCK.source]
      if (source?.[SOURCE.type] === SOURCE.url) continue
      if (source?.[SOURCE.type] !== SOURCE.text) {
        throw UniwebError.invalid('Not Kept', `a saved conversation keeps a picture or a PDF by the address it was sent by, not by its ${source?.[SOURCE.type]} source`)
      }
      files.push({ block, name: names.get(block) ?? 'file', type: source[SOURCE.mediaType], bytes: new TextEncoder().encode(source[SOURCE.data]) })
    }
  }
  return files
}

/** Where a file block's file is kept: the address it was sent by, or the one its upload gave. */
function addressOf(block, addresses) {
  const source = block[BLOCK.source]
  return source?.[SOURCE.type] === SOURCE.url ? source[SOURCE.address] : addresses.get(block)
}

/** A message as the type keeps it, at its place in the conversation, each part with it in order. */
function itemsOfMessage(message, index, { at, stop, model }, addresses) {
  const uuid = uuidv7()
  const data = { [MESSAGE.index]: index, [MESSAGE.role]: message[TURN.role], [MESSAGE.at]: at ?? instant() }
  if (stop) data[MESSAGE.stop] = stop
  if (model) data[MESSAGE.model] = model
  const items = [{ section: SECTION.messages, uuid, data }]
  message[TURN.content].forEach((block, i) => {
    if (block[BLOCK.type] !== BLOCK.toolResult) {
      items.push({ section: SECTION.parts, parent: uuid, data: partOf(block, i, addresses) })
      return
    }
    const part = uuidv7()
    items.push({ section: SECTION.parts, uuid: part, parent: uuid, data: partOf(block, i, addresses) })
    contentOf(block).forEach((each, j) => items.push({ section: SECTION.content, parent: part, data: partOf(each, j, addresses) }))
  })
  return items
}

/** A tool result's content as blocks: its words as one text, or the blocks it holds. */
function contentOf(result) {
  const content = result[BLOCK.content]
  if (Array.isArray(content)) return content
  return typeof content === 'string' ? [{ [BLOCK.type]: BLOCK.text, [BLOCK.text]: content }] : []
}

/** A block as the type keeps it, at its place among what holds it. */
function partOf(block, index, addresses) {
  const kind = block[BLOCK.type]
  const part = { [PART.index]: index, [PART.kind]: kind }
  switch (kind) {
    case BLOCK.text:
      part[PART.text] = block[BLOCK.text]
      break
    case BLOCK.image:
      part[PART.image] = addressOf(block, addresses)
      break
    case BLOCK.document:
      part[PART.document] = addressOf(block, addresses)
      if (block[BLOCK.title] !== undefined) part[PART.title] = block[BLOCK.title]
      break
    case BLOCK.thinking:
      part[PART.thinking] = block[BLOCK.thinking]
      part[PART.signature] = block[BLOCK.signature]
      break
    case BLOCK.redactedThinking:
      part[PART.redacted] = block[BLOCK.data]
      break
    case BLOCK.toolUse:
      part[PART.toolUseId] = block[BLOCK.id]
      part[PART.tool] = block[BLOCK.name]
      part[PART.input] = block[BLOCK.input]
      if (block[BLOCK.caller] !== undefined) part[PART.caller] = block[BLOCK.caller]
      break
    case BLOCK.toolResult:
      part[PART.toolUseId] = block[BLOCK.toolUseId]
      if (block[BLOCK.isError] !== undefined) part[PART.isError] = block[BLOCK.isError]
      break
    case BLOCK.toolRemoval:
      part[PART.tool] = block[BLOCK.tool]?.[BLOCK.name]
      break
  }
  return part
}

/**
 * A saved conversation, read back as it was sent: its messages, a picture or a PDF by the address it
 * was sent by and a text as its words, and what its calls were given. Each file is fetched from where
 * it is kept, for the page to show it and its tools to use it.
 *
 * @param {string} id - the conversation's, as `listConversations` gives it
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ id: string, title: string, agent: string|null, model: string, version: number, instructions: string|null,
 *   tools: object[], messages: object[], about: WeakMap<object, { at: string, stop: string|null, model: string|null }>,
 *   held: WeakMap<object, { bytes: Uint8Array, type: string }> }>}
 * @throws {UniwebError} `absent` for a conversation the member doesn't have, or one with no agent of
 *   the site's; `unavailable` for a file it keeps that can't be read
 */
export async function readConversation(id, { signal } = {}) {
  const client = requireClient()
  const items = await itemsOfConversation(id, signal)
  const children = new Map()
  for (const item of items) {
    const parent = item[ITEM.parent] ?? null
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(item)
  }
  const under = (item, section) => (children.get(item?.[ITEM.id] ?? null) ?? []).filter((each) => each.section === section)
  const inPlace = (list) => list.sort((a, b) => a[OP.data][PART.index] - b[OP.data][PART.index])
  const card = under(null, SECTION.card)[0]?.[OP.data] ?? {}
  if (card[CARD.agent] !== CONVERSATION.agent) throw absentConversation(id)
  const setup = under(null, SECTION.setup)[0]
  const tools = under(setup, SECTION.tools)
    .sort((a, b) => a[ITEM.order] - b[ITEM.order])
    .map((item) => ({ ...item[OP.data] }))
  const stored = inPlace(under(null, SECTION.messages)).map((message) => ({
    message,
    parts: inPlace(under(message, SECTION.parts)).map((part) => ({ part, content: inPlace(under(part, SECTION.content)) })),
  }))

  // Each file, fetched once from where it is kept.
  const addresses = new Set()
  for (const { parts } of stored) {
    for (const { part, content } of parts) {
      for (const each of [part, ...content]) {
        const data = each[OP.data]
        if (data[PART.image]) addresses.add(data[PART.image])
        if (data[PART.document]) addresses.add(data[PART.document])
      }
    }
  }
  const fetched = new Map(await Promise.all([...addresses].map(async (address) => [address, await fetchKept(client, address, signal)])))

  const messages = []
  const about = new WeakMap()
  const held = new WeakMap()
  for (const { message, parts } of stored) {
    const data = message[OP.data]
    const content = parts.map(({ part, content: inside }) => blockOf(part[OP.data], fetched, held, inside.map((each) => blockOf(each[OP.data], fetched, held))))
    const sent = { [TURN.role]: data[MESSAGE.role], [TURN.content]: content }
    messages.push(sent)
    about.set(sent, { at: data[MESSAGE.at], stop: data[MESSAGE.stop] ?? null, model: data[MESSAGE.model] ?? null })
  }
  const kept = setup?.[OP.data] ?? {}
  return {
    id,
    title: card[CARD.title] ?? '',
    agent: card[CARD.solutionAgent] ?? null,
    // An entry holds its setup from its first exchange on: one with its card alone was never answered.
    setUp: setup != null,
    model: kept[SETUP.model] ?? null,
    version: kept[SETUP.version] ?? null,
    instructions: kept[SETUP.instructions] ?? null,
    tools,
    messages,
    about,
    held,
  }
}

/** A conversation's items, read whole. */
async function itemsOfConversation(id, signal) {
  if (!isUuid(id)) throw UniwebError.invalid('No Conversation', `a saved conversation is named by its id; got ${JSON.stringify(id)}`)
  const { status, entity } = await readEntity({ schema: CONVERSATION.type, uuid: id, signal })
  if (status !== 'ready') throw absentConversation(id)
  return entity[READ.hydrated][READ.items]
}

/** A saved conversation the member doesn't have, as a page is told it. */
export const absentConversation = (id) => new UniwebError({ status: 404, title: 'No Conversation', detail: `the member has no saved conversation ${id} with the site's agent`, kind: 'absent' })

/** A file kept with a conversation, read from its address, which anyone holding it may read. */
async function fetchKept(client, address, signal) {
  const fetchFn = client.fetchFn ?? globalThis.fetch
  const page = globalThis.location?.href ?? 'http://localhost/'
  const target = new URL(address, new URL(client.base, page))
  let res
  try {
    res = await fetchFn(target.href, { method: 'GET', credentials: 'omit', signal })
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw UniwebError.unreachable(cause)
  }
  if (!res.ok) {
    throw new UniwebError({ status: res.status, title: 'File Unread', detail: `a file this conversation keeps could not be read (${res.status})`, kind: 'unavailable' })
  }
  return new Uint8Array(await res.arrayBuffer())
}

/** A part as a block again, as it was sent; a file's bytes and media type kept in `held`. */
function blockOf(part, fetched, held, content = []) {
  const kind = part[PART.kind]
  switch (kind) {
    case BLOCK.text:
      return { [BLOCK.type]: kind, [BLOCK.text]: part[PART.text] ?? '' }
    case BLOCK.image: {
      const address = part[PART.image]
      const bytes = fetched.get(address)
      const block = { [BLOCK.type]: kind, [BLOCK.source]: { [SOURCE.type]: SOURCE.url, [SOURCE.address]: address } }
      held.set(block, { bytes, type: pictureType(bytes) })
      return block
    }
    case BLOCK.document: {
      const address = part[PART.document]
      const bytes = fetched.get(address)
      const pdf = isPdf(bytes)
      const source = pdf
        ? { [SOURCE.type]: SOURCE.url, [SOURCE.address]: address }
        : { [SOURCE.type]: SOURCE.text, [SOURCE.mediaType]: MEDIA.text, [SOURCE.data]: new TextDecoder().decode(bytes) }
      const block = { [BLOCK.type]: kind, [BLOCK.source]: source }
      if (part[PART.title] !== undefined) block[BLOCK.title] = part[PART.title]
      held.set(block, { bytes, type: pdf ? MEDIA.pdf : MEDIA.text })
      return block
    }
    case BLOCK.thinking:
      return { [BLOCK.type]: kind, [BLOCK.thinking]: part[PART.thinking] ?? '', [BLOCK.signature]: part[PART.signature] }
    case BLOCK.redactedThinking:
      return { [BLOCK.type]: kind, [BLOCK.data]: part[PART.redacted] }
    case BLOCK.toolRemoval:
      return { [BLOCK.type]: kind, [BLOCK.tool]: { [BLOCK.type]: BLOCK.toolReference, [BLOCK.name]: part[PART.tool] } }
    case BLOCK.toolUse: {
      const block = { [BLOCK.type]: kind, [BLOCK.id]: part[PART.toolUseId], [BLOCK.name]: part[PART.tool], [BLOCK.input]: part[PART.input] }
      if (part[PART.caller] !== undefined) block[BLOCK.caller] = part[PART.caller]
      return block
    }
    case BLOCK.toolResult: {
      // Words were sent as text; anything else, as its blocks.
      const words = content.length === 1 && content[0][BLOCK.type] === BLOCK.text ? content[0][BLOCK.text] : null
      const out = { [BLOCK.type]: kind, [BLOCK.toolUseId]: part[PART.toolUseId], [BLOCK.content]: words ?? content }
      if (part[PART.isError] !== undefined) out[BLOCK.isError] = part[PART.isError]
      return out
    }
    default:
      throw UniwebError.invalid('Not Read', `a saved conversation's ${kind} part can't be sent again`)
  }
}

/**
 * The member's saved conversations with the site's agent, latest first, a page at a time: each `{
 * id, title, updated }`. A page reads `limit` of the member's conversations, 50 unless named, and
 * `next` is the `offset` the next page reads from, `null` after the last.
 *
 * ```js
 * const { conversations, next } = await listConversations()
 * const more = next === null ? [] : (await listConversations({ offset: next })).conversations
 * ```
 *
 * With several agents (`src/agents/`), the list is one agent's: `agent` names it, and none is
 * `default`.
 *
 * @param {{ agent?: string, limit?: number, offset?: number, signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'absent', conversations: Array<{ id: string, title: string, updated: string }>, next: number|null }>}
 *   `absent` on a site with no engine, or for a viewer who isn't signed in
 */
export async function listConversations({ agent, limit, offset, signal } = {}) {
  const named = agentName(agent)
  const listed = await listEntities({ schema: CONVERSATION.type, scope: 'mine', limit, offset, signal })
  // Only the site's agent's: an administrator's conversations with another agent are on the same
  // list. And of the foundation's agents, only the one named, `default` holding those that name none.
  const conversations = listed.entities
    .filter((row) => row[ROW.card]?.[CARD.agent] === CONVERSATION.agent && (row[ROW.card][CARD.solutionAgent] ?? null) === named)
    .map((row) => Object.freeze({ id: row[ROW.uuid], title: row[ROW.card][CARD.title] ?? '', updated: row[ROW.updated] }))
  return { status: listed.status, conversations, next: listed.hasMore ? (offset ?? 0) + listed.entities.length : null }
}

/**
 * Give a saved conversation another title. A conversation open on the page shows it.
 *
 * @param {string} id
 * @param {string} title - up to 200 characters
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<void>}
 * @throws {UniwebError} `invalid` for a title that is no text or too long; `absent` for a
 *   conversation the member doesn't have
 */
export async function renameConversation(id, title, { signal } = {}) {
  const named = typeof title === 'string' ? title.trim() : ''
  if (!named || named.length > CONVERSATION.titleLength) {
    throw UniwebError.invalid('Title', `a conversation's title is 1 to ${CONVERSATION.titleLength} characters`)
  }
  const card = (await itemsOfConversation(id, signal)).find((item) => item.section === SECTION.card)
  if (card?.[OP.data]?.[CARD.agent] !== CONVERSATION.agent) throw absentConversation(id)
  // The card written whole, its agent as it is.
  await writeItems({ schema: CONVERSATION.type, uuid: id, ops: { kind: 'update', item: card[ITEM.id], data: { ...card[OP.data], [CARD.title]: named } }, signal })
  for (const open of openOn(id)) open.renamed(named)
}

/**
 * Remove a saved conversation, which frees its files: the engine may delete them in its own time,
 * so a link to one needn't go dead at once. A conversation open on the page stops saving.
 *
 * @param {string} id
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<void>}
 * @throws {UniwebError} `invalid` for an id that is no conversation's
 */
export async function removeConversation(id, { signal } = {}) {
  if (!isUuid(id)) throw UniwebError.invalid('No Conversation', `a saved conversation is named by its id; got ${JSON.stringify(id)}`)
  await deleteEntity({ schema: CONVERSATION.type, uuid: id, signal })
  for (const open of openOn(id)) open.removed()
}

/** The conversations open on the page that keep the one named. */
function openOn(id) {
  return [...(readingClient()?.conversations?.values() ?? [])].filter((open) => open.saver?.id === id)
}
