import { load } from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { formOf } from '../src/definitions.js'
import { itemsOfDraft } from '../src/drafts.js'
import { entryText } from '../src/entry-text.js'
import { Handles } from '../src/handles.js'
import { tape } from './replay.js'

const types = tape('types')
const entries = tape('entries')
const references = tape('references')
const choices = tape('choices')
const itemOps = tape('item-ops')
const stepOf = (recording, label) => recording.steps.find((s) => s.label === label)
const definitionOn = (recording, label) => formOf(stepOf(recording, label).response.body)
const readOn = (recording, label) => stepOf(recording, label).response.body

const TASK = definitionOn(types, 'the definition in English')
const ARTICLE = definitionOn(entries, 'the definition in English')
const PACK = definitionOn(references, "the pack's definition, in English")
const NOTE = definitionOn(choices, "the note's definition, in English")
const NAV = definitionOn(itemOps, 'the definition in English')

describe('an entry as text for the agent', () => {
  it("sets an entry out as a draft of it is written, each list item's id and the entry's handle in a comment", async () => {
    const text = await entryText(readOn(types, 'the task read back'), TASK, { handles: new Handles(), languages: ['en'] })
    expect(text).toBe(
      [
        '# 00000002, an entry of @acme/task',
        'brief:',
        '  title: Bake',
        'steps:',
        '  - # item 10',
        '    title: Plan',
        '    current: true',
        '    note:',
        '      text: Sketch first',
        '  - # item 11',
        '    title: Build',
        '    current: false',
      ].join('\n'),
    )
  })

  it('reads as YAML into the draft that makes the same entry', async () => {
    const text = await entryText(readOn(types, 'the task read back'), TASK, { languages: ['en'] })
    const draft = load(text)
    expect(draft).toEqual({
      brief: { title: 'Bake' },
      steps: [
        { title: 'Plan', current: true, note: { text: 'Sketch first' } },
        { title: 'Build', current: false },
      ],
    })
    const { items, problems } = await itemsOfDraft(TASK, draft, { language: null })
    expect(problems).toEqual([])
    const made = stepOf(types, 'a task with two steps and a note under the first').request.body.items
    expect(items.map(({ section, data }) => ({ section, data }))).toEqual(
      expect.arrayContaining(made.map(({ section, data }) => ({ section, data }))),
    )
  })

  it('writes a rich text as Markdown in a block, and a value that would read as another as quoted', async () => {
    const read = readOn(entries, 'a read in English')
    const text = await entryText(read, ARTICLE, { languages: ['en'] })
    expect(text).toBe(
      [
        '# 00000000-0000-7000-8000-000000000003, an entry of @std/article',
        'brief:',
        '  title: Fresh bread',
        '  excerpt: Every morning',
        '  author: Alice',
        '  date: "2026-11-29"',
        'body:',
        '  content: |-',
        '    Baked before dawn.',
      ].join('\n'),
    )
    const draft = load(text)
    const { items } = await itemsOfDraft(ARTICLE, draft, { language: null })
    expect(items[1].data.content).toEqual(read.hydrated.items[1].data.content)
  })

  it('shows an entry read in every language in the first of the languages asked that it holds', async () => {
    const read = readOn(entries, 'a read with no language')
    const french = await entryText(read, ARTICLE, { languages: ['fr', 'en'] })
    expect(french).toContain('  title: Pain frais\n')
    expect(french).toContain('  excerpt: Every morning\n')
    expect(french).toContain('  content: |-\n    Cuit avant l’aube.')
  })

  it("names what a reference points at by its handle, with what its brief says, or says it is no longer there", async () => {
    const handles = new Handles()
    const pack = await entryText(readOn(references, 'the pack read'), PACK, { handles, languages: ['en'] })
    expect(pack.split('\n').slice(1)).toEqual(['brief:', '  title: Ropework', '  notes:', '    - "00000009" # Knots', '    - "0000000a" # Hitches'])
    expect(load(pack).brief.notes.map((name) => handles.uuid(name))).toEqual(stepOf(references, 'a pack that points at both').request.body.items[0].data.notes)
    const after = await entryText(readOn(references, 'the pack read after'), PACK, { handles, languages: ['en'] })
    expect(after).toContain('    - "00000009" # no longer there\n')
    const note = await entryText(readOn(choices, 'the note read back'), NOTE, { handles, languages: ['en'] })
    expect(note).toContain('  colour: "00000005" # Red')
  })

  it("holds the items that nest under an item of the same section under the section's name", async () => {
    const text = await entryText(readOn(itemOps, 'the entry read back'), NAV, { languages: ['en'] })
    expect(load(text)).toEqual({
      items: [
        { label: 'Home', href: '/' },
        { label: 'About', href: '/about', items: [{ label: 'Team', href: '/about/team' }] },
      ],
    })
    expect(text).toContain('  - # item 8\n    label: About\n    href: /about\n    items:\n      - # item 9\n        label: Team\n')
  })

  it('says when the member may only read the entry, and never shows a secret', async () => {
    const read = { ...readOn(types, 'the task read back'), can_edit: false }
    expect((await entryText(read, TASK, { languages: ['en'] })).split('\n')[1]).toBe('# The member may read it, not change it.')
    const definition = { sections: [{ id: 1, name: 'brief', kind: 'single', fields: [{ key: 'name', kind: 'string' }, { key: 'key', kind: 'secret' }] }] }
    const keyed = { hydrated: { entity: {}, items: [{ id: 1, section_id: 1, parent_item_id: null, data: { name: 'Shop', key: { ref: 'x', mask: '••••' } } }] } }
    expect(await entryText(keyed, definition)).toBe('# An entry\nbrief:\n  name: Shop')
  })
})
