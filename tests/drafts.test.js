import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { formOf } from '../src/definitions.js'
import { draftSchema, itemsOfDraft } from '../src/drafts.js'
import { createEntity } from '../src/entries.js'
import { Handles } from '../src/handles.js'
import { inputProblems } from '../src/input-check.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const types = tape('types')
const entries = tape('entries')
const references = tape('references')
const choices = tape('choices')
const itemOps = tape('item-ops')
const definitions = tape('definitions')
const stepOf = (recording, label) => recording.steps.find((s) => s.label === label)
const definitionOn = (recording, label) => formOf(stepOf(recording, label).response.body)

const TASK = definitionOn(types, 'the definition in English')
const ARTICLE = definitionOn(entries, 'the definition in English')
const PACK = definitionOn(references, "the pack's definition, in English")
const NOTE = definitionOn(choices, "the note's definition, in English")
const NAV = definitionOn(itemOps, 'the definition in English')
const CONVERSATION = definitionOn(definitions, 'a definition with nested sections')
const JOB = definitionOn(tape('labelled-choices'), 'the definition in French')

const BAKE = {
  brief: { title: 'Bake' },
  steps: [
    { title: 'Plan', current: true, note: { text: 'Sketch first' } },
    { title: 'Build', current: false },
  ],
}

/**
 * Items as a create makes them: each with the items under it, in the order given, whatever their
 * uuids and wherever a nested item is listed after its parent.
 */
function placed(items) {
  const under = (parent) =>
    items
      .filter((item) => (item.parent ?? item.parent_item_uuid ?? null) === parent)
      .map((item) => ({ section: item.section, data: item.data, under: item.uuid ? under(item.uuid) : [] }))
  return under(null)
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
  globalThis.uniweb = undefined
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a draft made into the items of a new entry', () => {
  it('is what the engine took when the entry was made, a nested item under the uuid its parent was given', async () => {
    const { items, problems } = await itemsOfDraft(TASK, BAKE, { language: null })
    expect(problems).toEqual([])
    const made = stepOf(types, 'a task with two steps and a note under the first').request.body
    expect(placed(items)).toEqual(placed(made.items))

    createUniweb(WITH_ENGINE)
    const fetchFn = answering(types, 'a task with two steps and a note under the first')
    getClient().fetchFn = fetchFn
    await createEntity({ schema: '@acme/task', uuid: made.uuid, items })
    expect(placed(fetchFn.calls[0].body.items)).toEqual(placed(made.items))
  })

  it('sets a translated field in the language it is written in, the page’s by default', async () => {
    const { items } = await itemsOfDraft(TASK, BAKE, { language: 'fr' })
    expect(items[0].data).toEqual({ title: { fr: 'Bake' } })
    expect(items[1].data).toEqual({ title: { fr: 'Plan' }, current: true })
    createUniweb({ config: { ...WITH_ENGINE.config, languages: ['en', 'fr'], activeLocale: 'fr' } })
    const page = await itemsOfDraft(TASK, BAKE)
    expect(page.items[0].data.title).toEqual({ fr: 'Bake' })
    expect(draftSchema(TASK).description).toBe('Translated fields are written in fr.')
  })

  it('reads a rich text from its Markdown', async () => {
    const draft = { brief: { title: 'Fresh bread', date: '2026-11-29', tags: ['bread'] }, body: { content: 'Baked **before** dawn.' } }
    const { items, problems } = await itemsOfDraft(ARTICLE, draft, { language: 'en' })
    expect(problems).toEqual([])
    expect(items[1]).toEqual({
      section: 'body',
      data: {
        content: {
          en: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: 'Baked ' },
                  { type: 'text', text: 'before', marks: [{ type: 'bold' }] },
                  { type: 'text', text: ' dawn.' },
                ],
              },
            ],
          },
        },
      },
    })
  })

  it('writes a reference by the uuid of what it names, an entry by its handle, as the engine took it', async () => {
    const handles = new Handles()
    const made = stepOf(references, 'a pack that points at both').request.body.items[0].data
    const [knots, hitches] = made.notes.map((uuid) => handles.of(uuid))
    const pack = await itemsOfDraft(PACK, { brief: { title: 'Ropework', notes: [knots, hitches] } }, { language: null, handles })
    expect(pack).toEqual({ items: [{ section: 'brief', data: made }], problems: [] })

    const chosen = stepOf(choices, 'a note with a colour chosen').request.body.items[0].data
    const note = await itemsOfDraft(NOTE, { brief: { title: 'Paint', colour: chosen.colour.toUpperCase() } }, { language: null })
    expect(note.items[0].data).toEqual(chosen)

    const unknown = await itemsOfDraft(PACK, { brief: { title: 'Ropework', notes: ['feedface'] } }, { language: null, handles })
    expect(unknown.problems).toEqual(['brief.notes[0]: names nothing this conversation has seen: give the handle the entry was named by, or its uuid'])
  })

  it('nests an item of a section whose items nest under each other under its own, as the engine took them', async () => {
    const draft = { items: [{ label: 'Home', href: '/' }, { label: 'About', href: '/about', items: [{ label: 'Team', href: '/about/team' }] }] }
    const { items, problems } = await itemsOfDraft(NAV, draft, { language: null })
    expect(problems).toEqual([])
    const written = stepOf(itemOps, 'three items in one write, the last under the second by its uuid').request.body
    const asWritten = written.map((op) => ({ ...op, section: 'items' }))
    expect(placed(items)).toEqual(placed(asWritten))
    expect(placed(items)[1].under).toEqual([{ section: 'items', data: { label: 'Team', href: '/about/team' }, under: [] }])
  })

  it('names each problem where it is, in words the agent corrects the draft by', async () => {
    const draft = {
      brief: { title: 3 },
      steps: [{ title: 'Plan', current: true, note: { txt: 'Sketch first' } }, { current: true }, 'Build'],
      notes: [],
    }
    const { problems } = await itemsOfDraft(TASK, draft, { language: null })
    expect(problems).toEqual([
      'brief.title: is an integer, where a string is expected',
      'steps[0].note.txt: is not a field of note; it takes text',
      'steps[1].title: is required',
      'steps[2]: is a string, where an object of its fields is expected',
      'notes: is not a section of the type; it has brief, steps',
      'steps[1].current: is true, as it is for steps[0], where only one item may be',
    ])
  })

  it("checks the rules of a type's sections, nested ones under their own parents", async () => {
    const draft = {
      setup: [
        { model: 'claude', instructions_version: 0, tools: [{ name: 'look', input_schema: {} }, { name: 'look', input_schema: {} }] },
        { model: 'claude', instructions_version: 2 },
      ],
      messages: [
        { index: 0, role: 'user', at: '2026-12-06T10:00:00Z', parts: [{ index: 0, kind: 'image' }, { index: 0, kind: 'text', text: 'Hi' }] },
        { index: 0, role: 'robot', at: 'yesterday', parts: [{ index: 0, kind: 'text', text: 'Hello' }] },
      ],
    }
    const { problems } = await itemsOfDraft(CONVERSATION, draft, { language: null })
    expect(problems).toEqual([
      'setup[0].instructions_version: is 0, below the minimum 1',
      'messages[1].role: must be one of "user", "assistant", "system"',
      'messages[1].at: is not a date and time, written as ISO 8601',
      'setup[1]: is item 2 of setup, which takes at most 1',
      'setup[0].tools[1].name: is the same as setup[0].tools[0]\'s, where each must differ',
      "messages[1].index: is the same as messages[0]'s, where each must differ",
      "messages[0].parts[1].index: is the same as messages[0].parts[0]'s, where each must differ",
      'messages[0].parts[0].image: is required where kind is "image"',
    ])
  })

  it('leaves a secret, and a reference to entries of any type, for the member and the page', async () => {
    const definition = {
      sections: [
        {
          id: 1,
          name: 'brief',
          path: 'brief',
          kind: 'single',
          fields: [
            { key: 'title', kind: 'string' },
            { key: 'key', kind: 'secret' },
            { key: 'about', kind: 'entity_ref' },
          ],
        },
      ],
    }
    expect(draftSchema(definition, { language: null }).properties.brief.properties).toEqual({ title: { type: ['string', 'null'] } })
    const { problems } = await itemsOfDraft(definition, { brief: { title: 'Shop', key: 'sk_x', about: 'feedface' } }, { language: null })
    expect(problems).toEqual([
      'brief.key: is a secret, which the member sets in the page and the agent never writes',
      'brief.about: points at entries of more than one type, which a draft does not write',
    ])
  })

  it('holds a file the member attached where a file field names it, and takes any other as an address', async () => {
    const photo = { name: 'bread.png', kind: 'picture', file: new File(['png'], 'bread.png', { type: 'image/png' }) }
    const files = new Map([[photo.name, photo]])
    const draft = (image) => ({ brief: { title: 'Fresh bread', image } })
    const attached = await itemsOfDraft(ARTICLE, draft('bread.png'), { language: 'en', files })
    expect(attached.problems).toEqual([])
    expect(attached.items[0].data.image).toBe(photo)
    const served = 'https://example.com/files/bread.webp'
    expect((await itemsOfDraft(ARTICLE, draft(served), { language: 'en', files })).items[0].data.image).toBe(served)
    expect((await itemsOfDraft(ARTICLE, draft(' /files/bread.webp '), { language: 'en' })).items[0].data.image).toBe('/files/bread.webp')
    expect((await itemsOfDraft(ARTICLE, draft('rye.png'), { language: 'en', files })).problems).toEqual([
      'brief.image: is no file\'s address, nor the name of a file the member attached: they attached "bread.png"',
    ])
    expect((await itemsOfDraft(ARTICLE, draft('rye.png'), { language: 'en', files: new Map() })).problems).toEqual([
      "brief.image: is no file's address, nor the name of a file the member attached: they attached none",
    ])
    expect((await itemsOfDraft(ARTICLE, draft('bread.png'), { language: 'en' })).problems).toEqual(["brief.image: is no file's address"])
    expect(draftSchema(ARTICLE, { language: 'en' }).properties.brief.properties.image.description).toMatch(/A file's address, or the name of a file the member attached$/)
  })

  it('refuses what is no draft at all', async () => {
    expect((await itemsOfDraft(TASK, 'Bake')).problems).toEqual(['the entry: is a string, where an object of its sections is expected'])
  })
})

describe("a draft's JSON Schema", () => {
  it("describes each section and field the agent writes, in the type's words", () => {
    expect(draftSchema(TASK, { language: 'en' })).toEqual({
      description: 'Translated fields are written in en.',
      type: 'object',
      properties: {
        brief: {
          description: 'Task',
          type: 'object',
          properties: { title: { description: 'Title', type: 'string' } },
          additionalProperties: false,
          required: ['title'],
        },
        steps: {
          description: 'Steps',
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { description: 'Title', type: 'string' },
              current: { description: 'Current', type: ['boolean', 'null'] },
              note: {
                description: 'Note',
                type: 'object',
                properties: { text: { description: 'Text', type: ['string', 'null'] } },
                additionalProperties: false,
              },
            },
            additionalProperties: false,
            required: ['title'],
          },
        },
      },
      additionalProperties: false,
    })
  })

  it('says what a schema can of each kind of field and each rule', () => {
    const article = draftSchema(ARTICLE, { language: 'en' }).properties
    expect(article.brief.properties.date).toEqual({ description: 'Publication date. A date, YYYY-MM-DD', type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' })
    expect(article.brief.properties.tags).toEqual({ description: 'Tags or keywords', type: ['array', 'null'], items: { type: 'string' } })
    expect(article.body.properties.content).toEqual({ description: 'Full article content. Markdown', type: ['string', 'null'] })
    const conversation = draftSchema(CONVERSATION, { language: null }).properties
    expect(conversation.setup.maxItems).toBe(1)
    expect(conversation.setup.items.properties.instructions_version).toMatchObject({ type: 'integer', minimum: 1 })
    expect(conversation.messages.items.properties.role).toMatchObject({ type: 'string', enum: ['user', 'assistant', 'system'] })
    expect(conversation.about.items.properties.site).toMatchObject({ type: 'string', description: "A site it worked on, which it opened or made. An entry's handle or uuid" })
  })

  it('writes a choice whose type labels it by its value, never its label', async () => {
    expect(draftSchema(JOB, { language: 'fr' }).properties.brief.properties.state).toMatchObject({ type: 'string', enum: ['waiting', 'done'] })
    const draft = (state) => itemsOfDraft(JOB, { brief: { title: 'Scie', state } }, { language: 'fr' })
    expect((await draft('done')).items[0].data.state).toBe('done')
    expect((await draft('Fait')).problems).toEqual(['brief.state: must be one of "waiting", "done"'])
  })

  it('refers to the items of a section whose items nest under each other from within them', () => {
    const schema = draftSchema(NAV, { language: null })
    expect(schema.properties.items).toEqual({ type: 'array', items: { $ref: '#/$defs/items' } })
    expect(schema.$defs.items.properties.items).toEqual({ type: 'array', items: { $ref: '#/$defs/items' } })
    expect(inputProblems({ items: [{ label: 'About', items: [{ label: 7 }] }] }, schema)).toEqual(['items[0].items[0].label: is an integer, where a string is expected'])
  })

  it('takes every draft the type takes, and refuses what the type refuses', async () => {
    const drafts = [
      [TASK, BAKE],
      [ARTICLE, { brief: { title: 'Fresh bread', date: '2026-11-29', tags: ['bread'], image: null }, body: { content: '**Warm**' } }],
      [NAV, { items: [{ label: 'About', items: [{ label: 'Team' }] }] }],
      [CONVERSATION, { setup: [{ model: 'claude', instructions_version: 1, tools: [{ name: 'look', input_schema: { type: 'object' } }] }] }],
    ]
    for (const [definition, draft] of drafts) {
      expect(inputProblems(draft, draftSchema(definition))).toEqual([])
      expect((await itemsOfDraft(definition, draft, { language: null })).problems).toEqual([])
    }
    expect(inputProblems({ brief: {}, steps: [{ title: 'Plan', current: 'yes' }] }, draftSchema(TASK))).toEqual([
      'brief.title: is required',
      'steps[0].current: is a string, where a boolean or null is expected',
    ])
  })
})
