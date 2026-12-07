/**
 * A member's conversation with the site's agent, kept as a `@uniweb/conversation` entry: begun with
 * its card, its setup and its first exchange; a tool's result added with its reply; a picture, a PDF
 * and a text kept with it, and the next exchange holding them, with a tool the owner withdrew taken
 * away before its reply; the member's list; the whole read, and each file read back from its
 * address; a rename; a message at a place one already holds; what a second member reads and lists;
 * and its removal. Each list is the member's own conversations. Its card's `agent` is a solution's,
 * and its setup's `instructions_version` the first version the agent's door issues.
 */
import { createHash } from 'node:crypto'
import { attachedLine } from '../../src/attachments.js'
import { pdfOf } from '../agent.js'

const MODEL = '@uniweb/conversation'
/** The card's value for a solution's conversations. */
const AGENT = 'solution'
/** The first version of the owner's instructions the agent's door issues. */
const INSTRUCTIONS = 1
/** The model the conversation began with, and that wrote each reply. */
const MODEL_NAME = 'a-model'
const AT = '2026-12-06T12:00:00Z'

/** A 1×1 transparent PNG. */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

export default {
  name: 'conversations',
  about: `A member's conversation with the site's agent kept as ${MODEL}, and what another member reads of it`,
  needs: ['member', 'second'],
  async run(t) {
    const q = { model: MODEL }
    const definition = await t.call('the definition', 'GET', `/models/${MODEL}`)
    await t.call('the definition in English', 'GET', `/models/${MODEL}`, { query: { locale: 'en' } })
    const sectionId = (name) => definition.body?.sections?.find((s) => s.name === name)?.id

    const uuid = t.uuid()
    // Each file holds the conversation's uuid, so its bytes are new each recording, which the tape
    // keeps with the uuid stood in: after the picture's end, where a reader ignores it, and in the
    // words of the PDF and the text.
    const files = [
      { path: 'loaf.png', bytes: Buffer.concat([PIXEL, Buffer.from(`\n${uuid}\n`)]), type: 'image/png' },
      { path: 'bread.pdf', bytes: Buffer.from(pdfOf(`Bread: flour, water, salt and yeast. ${uuid}`), 'base64'), type: 'application/pdf' },
      { path: 'bread.txt', bytes: Buffer.from(`Bread: flour, water, salt and yeast. ${uuid}\n`), type: 'text/plain' },
    ]
    const setup = t.uuid()
    const first = t.uuid()
    const reply = t.uuid()
    const begun = await t.call('a conversation begun, with its first exchange', 'POST', '/entities', {
      query: q,
      body: {
        uuid,
        items: [
          { section: 'brief', data: { title: 'Plan a course on bread', agent: AGENT } },
          {
            section: 'setup',
            uuid: setup,
            data: { model: MODEL_NAME, instructions_version: INSTRUCTIONS, system: 'You help an instructor plan their courses.' },
          },
          {
            section: 'setup/tools',
            parent_item_uuid: setup,
            data: {
              name: 'find_courses',
              description: 'Find the instructor’s courses by words',
              input_schema: { type: 'object', properties: { words: { type: 'string' } }, required: ['words'] },
              eager_input_streaming: true,
            },
          },
          { section: 'messages', uuid: first, data: { index: 0, role: 'user', at: AT } },
          { section: 'messages/parts', parent_item_uuid: first, data: { index: 0, kind: 'text', text: 'Plan a course on bread.' } },
          { section: 'messages', uuid: reply, data: { index: 1, role: 'assistant', at: AT, stop_reason: 'tool_use', model: MODEL_NAME } },
          { section: 'messages/parts', parent_item_uuid: reply, data: { index: 0, kind: 'text', text: 'Let me see what you have.' } },
          {
            section: 'messages/parts',
            parent_item_uuid: reply,
            data: { index: 1, kind: 'tool_use', tool_use_id: 'toolu_01', tool: 'find_courses', input: { words: 'bread' }, caller: { type: 'direct' } },
          },
        ],
      },
    })
    if (begun.status !== 201) return

    try {
      const items = `/entities/${uuid}/items`
      const create = (section, data, extra = {}) => ({ kind: 'create', section_id: sectionId(section), data, ...extra })

      const results = t.uuid()
      const result = t.uuid()
      const answer = t.uuid()
      await t.call('a tool’s result added with the reply to it', 'POST', items, {
        query: q,
        body: [
          create('messages', { index: 2, role: 'user', at: AT }, { uuid: results }),
          create('parts', { index: 0, kind: 'tool_result', tool_use_id: 'toolu_01' }, { uuid: result, parent_item_uuid: results }),
          create('content', { index: 0, kind: 'text', text: 'No course is about bread yet.' }, { parent_item_uuid: result }),
          create('messages', { index: 3, role: 'assistant', at: AT, stop_reason: 'end_turn', model: MODEL_NAME }, { uuid: answer }),
          create(
            'parts',
            { index: 0, kind: 'thinking', thinking: 'There is none, so I plan one.', signature: 'a-signature' },
            { parent_item_uuid: answer },
          ),
          create('parts', { index: 1, kind: 'text', text: 'You have none yet. Here is a plan in four weeks.' }, { parent_item_uuid: answer }),
        ],
      })

      const plan = await t.call('a picture, a PDF and a text planned for the conversation', 'POST', '/assets', {
        body: { entity: uuid, files: files.map((f) => ({ path: f.path, sha256: sha256(f.bytes), size: f.bytes.length, content_type: f.type })) },
      })
      const slots = files.map((f) => plan.body?.uploads?.find((slot) => slot.path === f.path))
      for (const [i, slot] of slots.entries()) {
        if (slot && !slot.present) await t.call(`the bytes of ${files[i].path}`, slot.method ?? 'PUT', null, { url: slot.url, bytes: files[i].bytes, headers: slot.headers ?? {} })
      }
      const [picture, pdf, text] = slots.map((slot) => slot?.serve_url)
      if (picture && pdf && text) {
        const asked = t.uuid()
        const removal = t.uuid()
        const done = t.uuid()
        await t.call('the next exchange added, the member’s message holding the files, a tool taken away before the reply', 'POST', items, {
          query: q,
          body: [
            create('messages', { index: 4, role: 'user', at: AT }, { uuid: asked }),
            create('parts', { index: 0, kind: 'text', text: attachedLine('loaf.png') }, { parent_item_uuid: asked }),
            create('parts', { index: 1, kind: 'image', image: picture }, { parent_item_uuid: asked }),
            create('parts', { index: 2, kind: 'document', document: pdf, title: 'bread.pdf' }, { parent_item_uuid: asked }),
            create('parts', { index: 3, kind: 'document', document: text, title: 'bread.txt' }, { parent_item_uuid: asked }),
            create('parts', { index: 4, kind: 'text', text: 'Use the picture for the cover, and the notes for the first lesson.' }, { parent_item_uuid: asked }),
            create('messages', { index: 5, role: 'system', at: AT }, { uuid: removal }),
            create('parts', { index: 0, kind: 'tool_removal', tool: 'find_courses' }, { parent_item_uuid: removal }),
            create('messages', { index: 6, role: 'assistant', at: AT, stop_reason: 'end_turn', model: MODEL_NAME }, { uuid: done }),
            create('parts', { index: 0, kind: 'text', text: 'Done: it is the cover, and the notes open the first lesson.' }, { parent_item_uuid: done }),
          ],
        })
      }

      // Read in the page's language, as a site's pages read.
      const en = { ...q, locale: 'en' }
      await t.call('the member’s conversations', 'GET', '/entities', { query: { ...en, scope: 'mine', limit: 50 } })
      const read = await t.call('the conversation read whole', 'GET', `/entities/${uuid}`, { query: en })
      // As a page reads them: from the addresses the conversation keeps, with no account's cookies.
      const kept = read.body?.hydrated?.items ?? []
      const address = (kind, title) => kept.find((item) => item.data?.kind === kind && (title === undefined || item.data?.title === title))?.data?.[kind]
      const readBack = [
        ['the picture read back from its address', address('image')],
        ['the PDF read back from its address', address('document', 'bread.pdf')],
        ['the text read back from its address', address('document', 'bread.txt')],
      ]
      for (const [label, url] of readBack) if (url) await t.call(label, 'GET', null, { url, as: 'anonymous' })
      const brief = kept.find((item) => item.section_id === sectionId('brief'))
      if (brief) {
        await t.call('the conversation renamed', 'POST', items, {
          query: q,
          body: {
            kind: 'update',
            item_id: brief.id,
            if_unmodified_since: brief.updated_at,
            data: { title: 'Bread, a course', agent: AGENT },
          },
        })
      }
      await t.call('a message at a place one already holds', 'POST', items, {
        query: q,
        body: create('messages', { index: 1, role: 'user', at: AT }),
      })

      await t.call('read by a second member', 'GET', `/entities/${uuid}`, { query: en, as: 'second' })
      await t.call('a second member’s conversations', 'GET', '/entities', { query: { ...en, scope: 'mine', limit: 50 }, as: 'second' })
    } finally {
      await t.call('the conversation removed', 'DELETE', `/entities/${uuid}`)
    }
  },
}
