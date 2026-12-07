/**
 * A member's conversation with the solution agent sent again as the provider first saw it, as a
 * saved conversation goes on: its first message, whose answer names the version of the owner's
 * instructions it carried; the next, naming that version; one naming a version never issued; the
 * owner's tool withdrawn, refused while the conversation still offers it, and taken away by a
 * `tool_removal` placed last; the version a first message is answered when the owner gives no
 * instructions; two tools the owner withdrew, refused one at a time, and taken away together; a
 * card naming no agent, refused; files by their upload's address, planned for a conversation begun
 * as an entry with its card alone, read whole as it is then: a picture and a PDF, and a text's
 * address, which the door refuses, since a text goes as its words; and that entry's setup and first
 * exchange added after its reply. Needs `--owner`, and the engine as `recorder/agent.js` says.
 *
 * Each version is the engine's count of the owner's changes to their instructions, so a recording
 * again shows higher ones.
 *
 * The model's words differ each recording: what the engine answers around them is what the tape
 * shows.
 */
import { createHash } from 'node:crypto'
import { attachedLine } from '../../src/attachments.js'
import { AN_HOUR, BLUE_JPEG, LOOKUP, SPELL, STREAMED, pdfOf, replyOf, restore, setAgent } from '../agent.js'

const ASK = '/solution-agent/messages'
const CONVERSATION = '@uniweb/conversation'
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

const AT = '2026-12-06T12:00:00Z'

/** The model a stream's reply names as it starts. */
function modelOf(stream) {
  const data = /event: message_start\s*\ndata: (.*)/.exec(typeof stream === 'string' ? stream : '')?.[1]
  const model = data ? JSON.parse(data).message?.model : undefined
  if (typeof model !== 'string') throw new Error('the stream named no model as its reply started')
  return model
}

/** The version of the owner's instructions a stream's last event names. */
function versionOf(stream) {
  const data = /event: uniweb_credits\s*\ndata: (.*)/.exec(typeof stream === 'string' ? stream : '')?.[1]
  const version = data ? JSON.parse(data).instructions_version : undefined
  if (!Number.isInteger(version)) throw new Error(`the stream named no version of the owner's instructions: ${data}`)
  return version
}

export default {
  name: 'saved-chats',
  about: "A conversation sent again as the provider first saw it: the instructions' version, a withdrawn tool taken away, and files by their upload's address",
  needs: ['member', 'owner'],
  async run(t) {
    const found = await setAgent(t)
    t.note('The owner turned the agent on with a model key, admitting the team Agent users, offering lookup_word, with instructions of their own, the default model and the default limits.')
    t.note("The model's words, the ids of its messages, and the tokens counted differ each recording.")
    const made = []
    try {
      const system = 'You help the instructors of a diving school with their course notes.'
      const request = (messages) => ({ max_tokens: 512, stream: true, cache_control: AN_HOUR, system, tools: [LOOKUP], messages })
      const first = { role: 'user', content: [{ type: 'text', text: 'Name one fish that lives on a coral reef.' }] }
      const opened = await t.call("a conversation's first message, streamed", 'POST', ASK, { headers: STREAMED, body: { request: request([first]) } })
      const version = versionOf(opened.body)
      const going = [first, { role: 'assistant', content: replyOf(opened.body).content }, { role: 'user', content: [{ type: 'text', text: 'And one more.' }] }]
      await t.call('the next message, naming the version it began with, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: { request: request(going), instructions_version: version },
      })
      await t.call('a message naming a version never issued', 'POST', ASK, {
        headers: STREAMED,
        body: { request: request(going), instructions_version: version + 1000 },
      })

      // The owner withdraws the conversation's one tool: the conversation keeps it in its tools, and
      // takes it away with a system message, last.
      await setAgent(t, { tools: [] })
      t.note('Then the owner offered no tool.')
      await t.call('a message whose tools hold one the owner withdrew', 'POST', ASK, {
        headers: STREAMED,
        body: { request: request(going), instructions_version: version },
      })
      const removal = { role: 'system', content: [{ type: 'tool_removal', tool: { type: 'tool_reference', name: LOOKUP.name } }] }
      await t.call('the same message, the tool taken away last, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: { request: request([...going, removal]), instructions_version: version },
      })
      await setAgent(t, { instructions: null })
      t.note('Then the owner gave no instructions, and offered lookup_word again.')
      await t.call("a conversation's first message, the owner giving no instructions, streamed", 'POST', ASK, { headers: STREAMED, body: { request: request([first]) } })

      // The owner offers two tools, then withdraws both: each refusal names one of them, and the
      // conversation takes away each it is told of, in one system message, last.
      await setAgent(t, { tools: [LOOKUP.name, SPELL.name] })
      t.note('Then the owner gave their instructions again, and offered lookup_word and spell_word.')
      await t.call('the door, offering two tools', 'GET', '/solution-agent')
      const both = (messages) => ({ max_tokens: 512, stream: true, cache_control: AN_HOUR, system, tools: [LOOKUP, SPELL], messages })
      const twice = await t.call("a conversation's first message, with two tools, streamed", 'POST', ASK, { headers: STREAMED, body: { request: both([first]) } })
      const began = versionOf(twice.body)
      const said = replyOf(twice.body)
      const answered = said.content.filter((b) => b.type === 'tool_use').map((b) => ({ type: 'tool_result', tool_use_id: b.id, content: 'No such word.' }))
      const onward = [first, { role: 'assistant', content: said.content }, { role: 'user', content: [...answered, { type: 'text', text: 'And one more.' }] }]
      await setAgent(t, { tools: [] })
      t.note('Then the owner offered no tool.')
      const takenAway = (...names) => ({ role: 'system', content: names.map((name) => ({ type: 'tool_removal', tool: { type: 'tool_reference', name } })) })
      const one = await t.call('a message whose tools hold two the owner withdrew', 'POST', ASK, {
        headers: STREAMED,
        body: { request: both(onward), instructions_version: began },
      })
      const other = await t.call('the same message, the tool its refusal named taken away last', 'POST', ASK, {
        headers: STREAMED,
        body: { request: both([...onward, takenAway(one.body?.tool)]), instructions_version: began },
      })
      await t.call('the same message, both tools taken away last, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: { request: both([...onward, takenAway(one.body?.tool, other.body?.tool)]), instructions_version: began },
      })
      await setAgent(t)

      // Files by their upload's address, planned for a conversation begun as an entry with its card
      // alone, whose setup and first exchange are added once its first reply is in.
      const definition = await t.call('the definition in English', 'GET', `/models/${CONVERSATION}`, { query: { locale: 'en' } })
      const sectionId = (name) => definition.body?.sections?.find((s) => s.name === name)?.id
      const refused = t.uuid()
      const nameless = await t.call('a conversation begun with a card that names no agent', 'POST', '/entities', {
        query: { model: CONVERSATION },
        body: { uuid: refused, items: [{ section: 'brief', data: { title: 'Reef notes' } }] },
      })
      if (nameless.status === 201) made.push(refused)
      const uuid = t.uuid()
      const begun = await t.call('a conversation begun with its card alone', 'POST', '/entities', {
        query: { model: CONVERSATION },
        body: { uuid, items: [{ section: 'brief', data: { title: 'Reef notes', agent: 'solution' } }] },
      })
      if (begun.status !== 201) return
      made.push(uuid)
      await t.call('the conversation read whole, with its card alone', 'GET', `/entities/${uuid}`, { query: { model: CONVERSATION, locale: 'en' } })
      // Each file holds the conversation's uuid, so its bytes are new each recording, which the tape
      // keeps with the uuid stood in: after the picture's end, where a reader ignores it, and in the
      // words of the PDF and the text.
      const files = [
        { path: 'square.jpg', bytes: Buffer.concat([Buffer.from(BLUE_JPEG, 'base64'), Buffer.from(`\n${uuid}\n`)]), type: 'image/jpeg' },
        { path: 'reef.pdf', bytes: Buffer.from(pdfOf(`A reef is a ridge of rock, sand or coral near the surface of the sea. ${uuid}`), 'base64'), type: 'application/pdf' },
        { path: 'reef.txt', bytes: Buffer.from(`A reef is a ridge of rock, sand or coral near the surface of the sea. ${uuid}\n`), type: 'text/plain' },
      ]
      const plan = await t.call('a picture, a PDF and a text planned for it', 'POST', '/assets', {
        body: { entity: uuid, files: files.map((f) => ({ path: f.path, sha256: sha256(f.bytes), size: f.bytes.length, content_type: f.type })) },
      })
      const slots = files.map((f) => plan.body?.uploads?.find((slot) => slot.path === f.path))
      for (const [i, slot] of slots.entries()) {
        if (slot && !slot.present) await t.call(`the bytes of ${files[i].path}`, slot.method ?? 'PUT', null, { url: slot.url, bytes: files[i].bytes, headers: slot.headers ?? {} })
      }
      const [picture, pdf, text] = slots.map((slot) => slot?.serve_url)
      if (!picture || !pdf || !text) return t.note('The plan gave no address for one of the files.')
      const asked = (content) => ({ request: { max_tokens: 256, stream: true, cache_control: AN_HOUR, messages: [{ role: 'user', content }] } })
      const byAddress = await t.call('a message with a picture by its address, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: asked([{ type: 'text', text: attachedLine('square.jpg') }, { type: 'image', source: { type: 'url', url: picture } }, { type: 'text', text: 'What colour is it?' }]),
      })
      const reply = replyOf(byAddress.body)
      const create = (section, data, extra = {}) => ({ kind: 'create', section_id: sectionId(section), data, ...extra })
      const [setup, question, answer] = [t.uuid(), t.uuid(), t.uuid()]
      await t.call("the conversation's setup and first exchange added, after its card", 'POST', `/entities/${uuid}/items`, {
        query: { model: CONVERSATION },
        body: [
          create('setup', { model: modelOf(byAddress.body), instructions_version: versionOf(byAddress.body) }, { uuid: setup }),
          create('messages', { index: 0, role: 'user', at: AT }, { uuid: question }),
          create('parts', { index: 0, kind: 'text', text: attachedLine('square.jpg') }, { parent_item_uuid: question }),
          create('parts', { index: 1, kind: 'image', image: picture }, { parent_item_uuid: question }),
          create('parts', { index: 2, kind: 'text', text: 'What colour is it?' }, { parent_item_uuid: question }),
          create('messages', { index: 1, role: 'assistant', at: AT, stop_reason: reply.stop_reason, model: modelOf(byAddress.body) }, { uuid: answer }),
          ...reply.content.map((block, i) => create('parts', { index: i, kind: block.type, text: block.text }, { parent_item_uuid: answer })),
        ],
      })
      await t.call('a message with a PDF by its address, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: asked([{ type: 'document', source: { type: 'url', url: pdf }, title: 'reef.pdf' }, { type: 'text', text: 'What is a reef, in its words?' }]),
      })
      await t.call('a message with a text by its address', 'POST', ASK, {
        headers: STREAMED,
        body: asked([{ type: 'document', source: { type: 'url', url: text }, title: 'reef.txt' }, { type: 'text', text: 'What is a reef, in its words?' }]),
      })
    } finally {
      for (const uuid of made) await t.call('the conversation removed', 'DELETE', `/entities/${uuid}`)
      await restore(t, found)
    }
  },
}
