/**
 * Files of each kind the site's agent is sent, planned for a conversation begun with its card alone:
 * a picture in each format the agent takes, a PDF and a text, each under a name whose extension
 * says what it is; and the names a member's files have that say otherwise: a text as `notes.md`,
 * `notes.csv` and `notes.json`, a JPEG made from `photo.heic`, and a text with no extension, planned
 * alone. The engine tells each file its extension's type, whatever type the plan declares, and
 * refuses a name with none. The two texts' bytes are sent, and the conversation's first exchange
 * then names one of them: refused for `notes.md`, which the engine typed as other than text, and
 * kept for `notes.txt`.
 *
 * Only the two texts are sent, and each holds the conversation's uuid, so their bytes are new each
 * recording, which the tape keeps with the uuid stood in. The other files' bytes are this
 * scenario's own, the same each recording, and never present.
 */
import { createHash } from 'node:crypto'

const CONVERSATION = '@uniweb/conversation'
const AT = '2026-12-07T12:00:00Z'
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** Each file never sent: its name, and the type the plan declares. */
const PLANNED = [
  ['square.jpg', 'image/jpeg'],
  ['square.png', 'image/png'],
  ['square.gif', 'image/gif'],
  ['square.webp', 'image/webp'],
  ['notes.pdf', 'application/pdf'],
  ['notes.csv', 'text/plain'],
  ['notes.json', 'text/plain'],
  ['photo.heic', 'image/jpeg'], // the JPEG a browser made of it
]

export default {
  name: 'kept-types',
  about: "Files of each kind the agent is sent, planned for a conversation, each told its extension's type, and a text kept only as one",
  needs: ['member'],
  async run(t) {
    const definition = await t.call('the definition in English', 'GET', `/models/${CONVERSATION}`, { query: { locale: 'en' } })
    const sectionId = (name) => definition.body?.sections?.find((s) => s.name === name)?.id
    const uuid = t.uuid()
    const begun = await t.call('a conversation begun with its card alone', 'POST', '/entities', {
      query: { model: CONVERSATION },
      body: { uuid, items: [{ section: 'brief', data: { title: 'Dive notes', agent: 'solution' } }] },
    })
    if (begun.status !== 201) return
    try {
      const sent = {
        'notes.md': Buffer.from(`# Dive notes\n\nA reef is a ridge of rock, sand or coral. ${uuid}\n`),
        'notes.txt': Buffer.from(`Dive notes. A reef is a ridge of rock, sand or coral. ${uuid}\n`),
      }
      const files = [
        ...PLANNED.map(([path, type], n) => ({ path, bytes: Buffer.from(`kept-types, file ${n + 1}, never sent`), type })),
        ...Object.entries(sent).map(([path, bytes]) => ({ path, bytes, type: 'text/plain' })),
      ]
      const planned = (list) => ({ entity: uuid, files: list.map((f) => ({ path: f.path, sha256: sha256(f.bytes), size: f.bytes.length, content_type: f.type })) })
      const plan = await t.call('files of each kind planned for it', 'POST', '/assets', { body: planned(files) })
      const nameless = Buffer.from('kept-types, a text with no extension, never sent')
      await t.call('a text planned under a name with no extension', 'POST', '/assets', { body: planned([{ path: 'notes', bytes: nameless, type: 'text/plain' }]) })
      const address = {}
      for (const [path, bytes] of Object.entries(sent)) {
        const slot = plan.body?.uploads?.find((s) => s.path === path)
        if (!slot) return t.note(`The plan gave no slot for ${path}.`)
        if (!slot.present) await t.call(`the bytes of ${path}`, slot.method ?? 'PUT', null, { url: slot.url, bytes, headers: slot.headers ?? {} })
        address[path] = slot.serve_url
      }
      const create = (section, data, extra = {}) => ({ kind: 'create', section_id: sectionId(section), data, ...extra })
      /** The conversation's setup and first exchange, the member's message naming a text by its address. */
      const exchange = (path) => {
        const [setup, question, answer] = [t.uuid(), t.uuid(), t.uuid()]
        return [
          create('setup', { model: 'a-model', instructions_version: 1 }, { uuid: setup }),
          create('messages', { index: 0, role: 'user', at: AT }, { uuid: question }),
          create('parts', { index: 0, kind: 'document', document: address[path], title: path }, { parent_item_uuid: question }),
          create('parts', { index: 1, kind: 'text', text: 'What is a reef, in my notes?' }, { parent_item_uuid: question }),
          create('messages', { index: 1, role: 'assistant', at: AT, stop_reason: 'end_turn', model: 'a-model' }, { uuid: answer }),
          create('parts', { index: 0, kind: 'text', text: 'A ridge of rock, sand or coral.' }, { parent_item_uuid: answer }),
        ]
      }
      const items = `/entities/${uuid}/items`
      await t.call('its first exchange, naming the text planned as notes.md', 'POST', items, { query: { model: CONVERSATION }, body: exchange('notes.md') })
      await t.call('its first exchange, naming the text planned as notes.txt', 'POST', items, { query: { model: CONVERSATION }, body: exchange('notes.txt') })
    } finally {
      await t.call('the conversation removed', 'DELETE', `/entities/${uuid}`)
    }
  },
}
