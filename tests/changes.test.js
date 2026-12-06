import { describe, expect, it } from 'vitest'
import { planChanges } from '../src/changes.js'
import { formOf } from '../src/definitions.js'
import { Handles } from '../src/handles.js'
import { richTextOf } from '../src/markdown.js'
import { tape } from './replay.js'

const stepOf = (recording, label) => recording.steps.find((s) => s.label === label)
const definitionOn = (recording, label) => formOf(stepOf(recording, label).response.body)
const readOn = (recording, label) => stepOf(recording, label).response.body

const types = tape('types')
const itemOps = tape('item-ops')
const itemUuids = tape('item-uuids')
const entries = tape('entries')
const references = tape('references')

const TASK = definitionOn(types, 'the definition in English')
const NAV = definitionOn(itemOps, 'the definition in English')
const CONVERSATION = definitionOn(itemUuids, 'the definition in English')
const ARTICLE = definitionOn(entries, 'the definition in English')
const PACK = definitionOn(references, "the pack's definition, in English")

// The task: brief 9; steps 10 (Plan, current) and 11 (Build); a note 12 under step 10.
const task = readOn(types, 'the task read back')
// The nav: Home 7 and About 8 at the top, Team 9 under About.
const nav = readOn(itemOps, 'the entry read back')

const plan = (definition, read, changes, options = {}) => planChanges(definition, read, changes, { language: 'en', ...options })

describe('changes planned into the ops of one write', () => {
  it("sets the fields named of an item, in the page's language, and the single sections it holds", async () => {
    const { ops, problems } = await plan(TASK, task, [{ op: 'set', item: 10, fields: { title: 'Plan it', note: { text: 'Sketch, then measure' } } }])
    expect(problems).toEqual([])
    expect(ops).toEqual([
      { kind: 'update', item: 10, data: { title: 'Plan it' }, language: 'en' },
      { kind: 'update', item: 12, data: { text: 'Sketch, then measure' }, language: 'en' },
    ])
  })

  it('sets a section that holds one item by its name, makes one an item lacks, and removes one set to null', async () => {
    const { ops, problems } = await plan(TASK, task, [
      { op: 'set', section: 'brief', fields: { title: 'Bake bread' } },
      { op: 'set', item: 11, fields: { note: { text: 'Then test' } } },
      { op: 'set', item: 10, fields: { note: null } },
    ])
    expect(problems).toEqual([])
    expect(ops).toEqual([
      { kind: 'update', item: 9, data: { title: 'Bake bread' }, language: 'en' },
      // A translated field in the page's language; the type translates a note's text.
      { kind: 'create', section: 'steps/note', data: { text: { en: 'Then test' } }, parent: 11 },
      { kind: 'delete', item: 12 },
    ])
  })

  it('adds an item where it is asked to go, with the items under it', async () => {
    const { ops, problems } = await plan(TASK, task, [{ op: 'add', section: 'steps', after: 10, fields: { title: 'Prove', current: false, note: { text: 'An hour' } } }])
    expect(problems).toEqual([])
    expect(ops).toEqual([
      { kind: 'create', section: 'steps', data: { title: { en: 'Prove' }, current: false }, uuid: expect.any(String), position: { after: 10 } },
      { kind: 'create', section: 'steps/note', data: { text: { en: 'An hour' } }, parent: ops[0].uuid },
    ])
  })

  it('adds an item under another, to a list its items hold', async () => {
    const { ops, problems } = await plan(NAV, nav, [{ op: 'add', section: 'items', under: 8, after: 'first', fields: { label: 'Jobs', href: '/about/jobs' } }])
    expect(problems).toEqual([])
    expect(ops).toEqual([{ kind: 'create', section: 'items', data: { label: { en: 'Jobs' }, href: '/about/jobs' }, parent: 8, position: 'first' }])
  })

  it('removes an item with the items under it, deepest first', async () => {
    const { ops } = await plan(NAV, nav, [{ op: 'remove', item: 8 }])
    expect(ops).toEqual([
      { kind: 'delete', item: 9 },
      { kind: 'delete', item: 8 },
    ])
  })

  it('moves an item to the top, under another item, or after an item of its list', async () => {
    // As the engine took it: item-ops › an item moved to the top level, first, guarded.
    expect((await plan(NAV, nav, [{ op: 'move', item: 9, under: null, after: 'first' }])).ops).toEqual([{ kind: 'move', item: 9, position: 'first', parent: null }])
    expect((await plan(NAV, nav, [{ op: 'move', item: 7, after: 8 }])).ops).toEqual([{ kind: 'move', item: 7, position: { after: 8 } }])
    expect((await plan(NAV, nav, [{ op: 'move', item: 7, under: 8 }])).ops).toEqual([{ kind: 'move', item: 7, position: 'last', parent: 8 }])
  })

  it('takes two sets of one item as one update', async () => {
    const { ops } = await plan(NAV, nav, [
      { op: 'set', item: 7, fields: { label: 'Start' } },
      { op: 'set', item: 7, fields: { href: '/start' } },
    ])
    expect(ops).toEqual([{ kind: 'update', item: 7, data: { label: 'Start', href: '/start' }, language: 'en' }])
  })

  it('writes an item whole where no language is named, keeping what it holds', async () => {
    const { ops } = await plan(NAV, nav, [{ op: 'set', item: 7, fields: { label: 'Start' } }], { language: null })
    // As the engine took it: item-ops › a rewrite and a delete in one write.
    expect(ops).toEqual([{ kind: 'update', item: 7, data: stepOf(itemOps, 'a rewrite and a delete in one write').request.body[0].data }])
  })

  it('reads rich text from Markdown, and a reference by its handle', async () => {
    const { ops } = await plan(ARTICLE, readOn(entries, 'a read in English'), [{ op: 'set', section: 'body', fields: { content: 'Baked **before** dawn.' } }])
    expect(ops).toEqual([{ kind: 'update', item: 12, data: { content: await richTextOf('Baked **before** dawn.') }, language: 'en' }])

    const pack = readOn(references, 'the pack read')
    const handles = new Handles()
    const [knots] = pack.hydrated.items[0].data.notes.map((note) => note.entity)
    const set = await plan(PACK, pack, [{ op: 'set', section: 'brief', fields: { notes: [handles.of(knots)] } }], { handles })
    expect(set.ops).toEqual([{ kind: 'update', item: pack.hydrated.items[0].id, data: { notes: [knots] }, language: 'en' }])
  })
})

describe('what a change breaks', () => {
  const problemsOf = async (...args) => {
    const { ops, problems } = await plan(...args)
    expect(ops).toEqual([])
    return problems
  }

  it("is each rule of the type, where it breaks, on the entry as the changes leave it", async () => {
    // The engine refuses the same: types › a second step marked current.
    expect(await problemsOf(TASK, task, [{ op: 'add', section: 'steps', fields: { title: 'Ship', current: true } }])).toEqual([
      'changes[0].fields.current: is true, as it is for item 10, where only one item may be',
    ])
    expect(await problemsOf(TASK, task, [{ op: 'set', item: 11, fields: { current: true } }])).toEqual([
      'changes[0].fields.current: is true, as it is for item 10, where only one item may be',
    ])
    // Moving the mark from one step to the other breaks nothing.
    expect((await plan(TASK, task, [{ op: 'set', item: 10, fields: { current: false } }, { op: 'set', item: 11, fields: { current: true } }])).problems).toEqual([])

    const conversation = readOn(itemUuids, 'the entry read back in English')
    const setup = { model: 'a-model', instructions_version: 1 }
    // The engine refuses a second: item-uuids › a second item, where a max_items rule takes one.
    expect(await problemsOf(CONVERSATION, conversation, [{ op: 'add', section: 'setup', fields: setup }, { op: 'add', section: 'setup', fields: setup }])).toEqual([
      'changes[1].fields: is item 2 of setup, which takes at most 1',
    ])
    expect(await problemsOf(CONVERSATION, conversation, [{ op: 'add', section: 'parts', under: 11, fields: { index: 0, kind: 'text', text: 'Again' } }])).toEqual([
      "changes[0].fields.index: is the same as item 12's, where each must differ",
    ])
    expect(await problemsOf(TASK, task, [{ op: 'set', section: 'brief', fields: { title: null } }])).toEqual(['changes[0].fields.title: is required, so it is never cleared'])
  })

  it('names what a change asks of an item or a section that is not there, or not so', async () => {
    expect(
      await problemsOf(TASK, task, [
        { op: 'set', item: 99, fields: { title: 'x' } },
        { op: 'set', section: 'steps', fields: { title: 'x' } },
        { op: 'add', section: 'brief', fields: { title: 'x' } },
        { op: 'add', section: 'notes', fields: { text: 'x' } },
        { op: 'set', item: 10, fields: { title: 'x', colour: 'red' } },
        { op: 'move', item: 12, under: null },
        { op: 'remove', item: 11, fields: {} },
      ]),
    ).toEqual([
      'changes[0].item: the entry has no item 99',
      'changes[1].fields: is steps, a list: set an item of it by its id, or add one',
      'changes[2].section: brief holds one item: set it',
      'changes[3].section: "notes" is no section at the top of the entry; there are brief, steps',
      'changes[4].fields.colour: is not a field of steps; it takes title, current, note',
      'changes[5].under: the top of the entry holds no note',
      'changes[6]: a remove takes item, not fields',
    ])
    expect(
      await problemsOf(NAV, nav, [
        { op: 'set', item: 8, fields: { items: [{ label: 'Jobs' }] } },
        { op: 'move', item: 8, under: 9 },
        { op: 'move', item: 7, after: 9 },
      ]),
    ).toEqual([
      'changes[0].fields.items: is items, a list: add, remove or move its items one by one',
      'changes[1].under: item 9 is under item 8',
      'changes[2].after: item 9 is not an item of items at the top of the entry',
    ])
    expect(await problemsOf(NAV, nav, [])).toEqual(['changes: names no change'])
  })

  it('is an item changed twice in one call, or named by one change and moved or removed by another', async () => {
    expect(await problemsOf(NAV, nav, [{ op: 'set', item: 7, fields: { label: 'Start' } }, { op: 'move', item: 7, after: 8 }])).toEqual([
      'changes[1]: moves item 7, which changes[0] sets; make this change in a call of its own',
    ])
    expect(await problemsOf(NAV, nav, [{ op: 'remove', item: 8 }, { op: 'add', section: 'items', under: 8, fields: { label: 'Jobs', href: '/about/jobs' } }])).toEqual([
      'changes[1].under: names item 8, which changes[0] removes',
    ])
    expect(await problemsOf(NAV, nav, [{ op: 'add', section: 'items', after: 8, fields: { label: 'Blog', href: '/blog' } }, { op: 'move', item: 8, after: 'first' }])).toEqual([
      'changes[1]: moves item 8, which changes[0] names; make this change in a call of its own',
    ])
    expect(await problemsOf(NAV, nav, [{ op: 'remove', item: 8 }, { op: 'set', item: 9, fields: { label: 'Our team' } }])).toEqual([
      'changes[1]: sets item 9, which changes[0] removes',
    ])
    // Removing an item already gone with its parent's removal is no change of it.
    expect((await plan(NAV, nav, [{ op: 'remove', item: 9 }, { op: 'remove', item: 8 }])).ops).toEqual([
      { kind: 'delete', item: 9 },
      { kind: 'delete', item: 8 },
    ])
  })
})
