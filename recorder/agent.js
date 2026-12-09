/**
 * What the solution agent's scenarios share: the engine as the owner sets it for them, the tool and
 * files they send, and the reply a stream makes, rebuilt to be sent back.
 *
 * Before recording, the engine needs what only its owner can give it, which no scenario sets:
 *
 * - a site made from the fixture (`recorder/fixture/`), whose foundation declares the tools and the
 *   agents `default` and `tutor` there;
 * - a model key, which the owner saves in the Solution Owner Console (`PUT /config/solution-agent/key`
 *   among its routes, at `--owner`'s origin), checked with the provider before it is kept;
 * - a team named `Agent users` in any organization, with the member in it and not the second.
 *
 * Each scenario then sets the rest itself, through the owner, and puts back what it found.
 */
import { crc32, deflateSync } from 'node:zlib'

/** The team the owner admits to the agent: the member is in it, the second is not. */
export const TEAM = 'Agent users'

/** The team the engine keeps by what its members hold, a note from the fixture's store: the member is not in it. */
export const BUYERS = 'Note buyers'

/**
 * What a call asks of the provider's cache, as a conversation's every call asks: to keep what it
 * sends for an hour.
 */
export const AN_HOUR = { type: 'ephemeral', ttl: '1h' }

/** The owner's instructions: short answers keep each recording cheap. */
export const INSTRUCTIONS = 'Answer in as few words as the question allows.'

/** The one tool the owner offers, as a foundation declares one. */
export const LOOKUP = {
  name: 'lookup_word',
  description: "Look up a word in the diving school's glossary. Answers the glossary's definition, or that it has no such word.",
  input_schema: {
    type: 'object',
    properties: { word: { type: 'string', description: 'The word, as the learner wrote it.' } },
    required: ['word'],
    additionalProperties: false,
  },
}

/** A second tool the owner may offer beside `lookup_word`, as a foundation declares one. */
export const SPELL = {
  name: 'spell_word',
  description: "Spell a word from the diving school's glossary, letter by letter.",
  input_schema: {
    type: 'object',
    properties: { word: { type: 'string', description: 'The word, as the learner wrote it.' } },
    required: ['word'],
    additionalProperties: false,
  },
}

/** A tool the owner does not offer. */
export const OFF_THE_LIST = {
  name: 'delete_course',
  description: 'Delete a course and every lesson in it.',
  input_schema: { type: 'object', properties: { course: { type: 'string' } }, required: ['course'] },
}

/** The agent a call that names none is to, and the one a site whose foundations declare no agents has. */
export const DEFAULT_AGENT = 'default'

/**
 * Set an agent for a scenario, `default` unless named: the site's agent on, its month 20,000
 * credits, and the agent on, admitting the team `Agent users`, offering `lookup_word`, with the
 * owner's instructions and the default model, then any change the scenario asks. `enabled` and
 * `limits.site_month` in the change are the site's, the rest the agent's. Answers the settings found,
 * to put back with `restore`.
 */
export async function setAgent(t, change = {}, agent = DEFAULT_AGENT) {
  const found = await t.owner('GET', '/config/solution-agent')
  const model = found.keys?.find((key) => key.ability === 'model')
  if (!(model ? model.key_set : found.key_set)) throw new Error('the engine holds no model key: its owner saves one first (recorder/agent.js)')
  if (!found.agents?.[agent]) throw new Error(`the site's foundations declare no agent "${agent}": publish the fixture's foundation (recorder/fixture/)`)
  const team = found.team_choices.find((choice) => choice.name === TEAM)
  if (!team) throw new Error(`no team named "${TEAM}": make one with the member in it, and not the second (recorder/agent.js)`)
  const { enabled = true, limits = {}, ...own } = change
  await t.owner('PUT', '/config/solution-agent', { enabled, limits: { site_month: limits.site_month ?? 20000 } })
  await t.owner('PUT', `/config/solution-agent/agents/${agent}`, {
    enabled: true,
    who: { teams: [team.uuid], role: null },
    tools: [LOOKUP.name],
    instructions: INSTRUCTIONS,
    model: null,
    limits: {
      member_month: limits.member_month ?? 2000,
      agent_month: limits.agent_month ?? null,
      ...(limits.member_month_by_team && { member_month_by_team: limits.member_month_by_team }),
    },
    ...own,
  })
  return found
}

/** Put back the settings a scenario found: the site's, and each agent's. */
export async function restore(t, found) {
  await t.owner('PUT', '/config/solution-agent', { enabled: found.enabled, limits: { site_month: found.limits.site_month } })
  for (const [name, settings] of Object.entries(found.agents ?? {})) {
    const { enabled, who, tools, instructions, model, limits } = settings
    await t.owner('PUT', `/config/solution-agent/agents/${name}`, { enabled, who, tools, instructions, model, limits })
  }
}

/**
 * A blue square of 48 pixels as a JPEG, the format a page's copy of a member's picture is sent in.
 * Made once from a PNG with macOS's `sips`; its metadata is its size and colour space alone.
 */
export const BLUE_JPEG = '/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAMKADAAQAAAABAAAAMAAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAMAAwAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwQDAwMEBQQEBAQFBwUFBQUFBwgHBwcHBwcICAgICAgICAoKCgoKCgsLCwsLDQ0NDQ0NDQ0NDf/bAEMBAgICAwMDBgMDBg0JBwkNDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDf/dAAQAA//aAAwDAQACEQMRAD8A+E6KKK/1UPw8KKKKACiiigD/0PhOiiiv9VD8PCiiigAooooA/9H4Tooor/VQ/DwooooAKKKKAP/Z'

/** What a streamed request asks for, as a page asks it. */
export const STREAMED = { accept: 'text/event-stream' }

/**
 * The reply a stream carried, rebuilt from its events as the provider would have answered it whole:
 * `{ content, stop_reason }`, each block as it streamed, a tool's input parsed. What follows the
 * provider's events, the engine's credits, is left out.
 *
 * @param {string} text - the answer as received
 */
export function replyOf(text) {
  const content = []
  let stopReason = null
  for (const event of text.split(/\n\n+/)) {
    const data = event
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n')
    if (!data) continue
    let parsed
    try {
      parsed = JSON.parse(data)
    } catch {
      continue
    }
    if (parsed.type === 'content_block_start') content[parsed.index] = { ...parsed.content_block, partial: '' }
    else if (parsed.type === 'content_block_delta') {
      const block = content[parsed.index]
      const { delta } = parsed
      if (delta.type === 'text_delta') block.text += delta.text
      else if (delta.type === 'thinking_delta') block.thinking += delta.thinking
      else if (delta.type === 'signature_delta') block.signature = delta.signature
      else if (delta.type === 'input_json_delta') block.partial += delta.partial_json
    } else if (parsed.type === 'content_block_stop') {
      const block = content[parsed.index]
      if (block.type === 'tool_use') block.input = block.partial ? JSON.parse(block.partial) : {}
      delete block.partial
    } else if (parsed.type === 'message_delta') stopReason = parsed.delta?.stop_reason ?? stopReason
  }
  return { content: content.filter(Boolean), stop_reason: stopReason }
}

/** A picture: a square of one colour, as a PNG's bytes in base64. */
export function squareOf(size, [r, g, b]) {
  const row = Buffer.alloc(1 + size * 3)
  for (let x = 0; x < size; x++) row.set([r, g, b], 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: size }, () => row))
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const chunk = (type, data) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64')
}

/** A document: one page holding one line, as a PDF's bytes in base64. */
export function pdfOf(line) {
  const text = `BT /F1 14 Tf 24 48 Td (${line.replace(/[()\\]/g, (c) => `\\${c}`)}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const at = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1').toString('base64')
}
