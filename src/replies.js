/**
 * A reply of the site's agent, read as it streams: the events the engine passes on from the model
 * provider, rebuilt into the reply the provider would give whole, then what the call cost. No React.
 */
import { AGENT } from './engine.js'
import { UniwebError } from './errors.js'

const { event: EVENT, block: BLOCK, deltaType: DELTA, deltaField: FIELD } = AGENT

/**
 * The events of a stream as they come, each `{ event, data }` with its data read as JSON. A frame
 * whose data isn't JSON is skipped.
 *
 * @param {ReadableStream<Uint8Array>} body
 * @returns {AsyncGenerator<{ event: string, data: * }>}
 */
export async function* eventsOf(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      let end
      while ((end = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const frame = frameOf(buffer.slice(0, end))
        buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, '')
        if (frame) yield frame
      }
    }
    const last = frameOf(buffer)
    if (last) yield last
  } finally {
    reader.releaseLock()
  }
}

/** One frame's event and data, or `null` for a frame with no data that reads. */
function frameOf(frame) {
  let event = 'message'
  const data = []
  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) data.push(line.slice(5))
  }
  if (!data.length) return null
  try {
    return { event, data: JSON.parse(data.join('\n')) }
  } catch {
    return null
  }
}

/**
 * The reply as its events come: each content block as it starts, grows and ends, each tool call's
 * input read once its block ends, and the credits the engine says the call cost.
 */
export class ReplyReader {
  constructor() {
    /** The reply as the provider would give it whole, its content in the order the blocks came. */
    this.reply = { content: [] }
    /** The blocks still growing, by index. */
    this.open = new Set()
    /** The ids of the tool calls whose input doesn't read as JSON, such as one cut off at the reply's bound. */
    this.unfinished = new Set()
    /** What the engine says the call cost: `{ period, charged, used, allowance, … }`. */
    this.credits = null
    this.inputs = new Map()
    this.ended = false
  }

  /**
   * Take one event. Answers whether the reply's content changed.
   *
   * @param {{ event: string, data: * }} frame
   * @returns {boolean}
   */
  take({ event, data }) {
    if (event === AGENT.creditsEvent) {
      this.credits = data
      return false
    }
    if (!data || typeof data !== 'object') return false
    const index = data[AGENT.index]
    switch (event) {
      case EVENT.replyStart:
        Object.assign(this.reply, data[AGENT.reply], { content: this.reply.content })
        return false
      case EVENT.blockStart: {
        const block = { ...data[AGENT.startBlock] }
        this.reply.content[index] = block
        this.open.add(index)
        if (block[BLOCK.type] === BLOCK.toolUse) this.inputs.set(index, '')
        return true
      }
      case EVENT.blockDelta:
        return this.grow(this.reply.content[index], index, data[AGENT.delta])
      case EVENT.blockStop:
        this.close(index)
        return true
      case EVENT.replyDelta:
        Object.assign(this.reply, data[AGENT.delta])
        if (data[AGENT.usage]) this.reply[AGENT.usage] = { ...this.reply[AGENT.usage], ...data[AGENT.usage] }
        return false
      case EVENT.replyStop:
        this.ended = true
        return false
      default:
        return false
    }
  }

  /** A block grown by its delta: its text, its thinking, its signature or its input's JSON. */
  grow(block, index, delta) {
    if (!block || !delta) return false
    switch (delta[BLOCK.type]) {
      case DELTA.text:
        block[BLOCK.text] = (block[BLOCK.text] ?? '') + delta[FIELD.text]
        return true
      case DELTA.thinking:
        block[BLOCK.thinking] = (block[BLOCK.thinking] ?? '') + delta[FIELD.thinking]
        return true
      case DELTA.signature:
        block[BLOCK.signature] = (block[BLOCK.signature] ?? '') + delta[FIELD.signature]
        return false
      case DELTA.input:
        this.inputs.set(index, (this.inputs.get(index) ?? '') + delta[FIELD.input])
        return true
      case DELTA.citation:
        block[BLOCK.citations] = [...(block[BLOCK.citations] ?? []), delta[FIELD.citation]]
        return false
      default:
        return false
    }
  }

  /** A block ended: a tool call's input read from its JSON, or marked unfinished where it doesn't read. */
  close(index) {
    this.open.delete(index)
    if (!this.inputs.has(index)) return
    const block = this.reply.content[index]
    const json = this.inputs.get(index)
    this.inputs.delete(index)
    try {
      block[BLOCK.input] = json.trim() ? JSON.parse(json) : {}
    } catch {
      block[BLOCK.input] = {}
      this.unfinished.add(block[BLOCK.id])
    }
  }

  /**
   * The JSON a tool call has written so far, while its block grows: how far along a long input is.
   *
   * @param {number} index
   * @returns {number} its length in characters
   */
  written(index) {
    return this.inputs.get(index)?.length ?? 0
  }

  /**
   * The reply once its stream is over: its content in order, an empty text left out. A stream that
   * ended before its reply did is refused as `unavailable`, and `asFarAsItCame` reads what it
   * brought. A tool call whose input doesn't read as JSON, such as one cut off at the reply's bound,
   * is unfinished.
   *
   * @returns {object}
   * @throws {UniwebError}
   */
  finish() {
    if (!this.ended) {
      throw new UniwebError({ title: 'Reply Cut Short', detail: "the agent's reply stopped before it ended", kind: 'unavailable' })
    }
    for (const index of [...this.open]) this.close(index)
    this.reply.content = this.reply.content.filter((block) => block && !(block[BLOCK.type] === BLOCK.text && !block[BLOCK.text]))
    return this.reply
  }

  /**
   * The reply as far as it came, where its stream ended before it did, such as one the member
   * stopped or one broken off: its blocks in order, and the text it had so far. A thinking block
   * that came without its signature can't be sent back, so it is left out; a tool call still being
   * written is unfinished, whatever its input reads as so far. Answers `null` where nothing came
   * worth keeping: no text, and no tool call the agent finished asking for.
   *
   * @returns {object|null}
   */
  asFarAsItCame() {
    const growing = new Set(this.open)
    for (const index of growing) this.close(index)
    const kept = []
    this.reply.content.forEach((block, index) => {
      if (!block) return
      const type = block[BLOCK.type]
      if (type === BLOCK.thinking && !block[BLOCK.signature]) return
      if (type === BLOCK.text && !block[BLOCK.text]) return
      if (type === BLOCK.toolUse && growing.has(index)) this.unfinished.add(block[BLOCK.id])
      kept.push(block)
    })
    const asked = (block) => block[BLOCK.type] === BLOCK.toolUse && !this.unfinished.has(block[BLOCK.id])
    if (!kept.some((block) => block[BLOCK.type] === BLOCK.text || asked(block))) return null
    this.reply.content = kept
    return this.reply
  }
}
