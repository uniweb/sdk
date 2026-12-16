import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { draftSchema, entryText, entryTools, Handles } from '../src/agent-tools.js'
import { formOf } from '../src/definitions.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const types = tape('types')
const entries = tape('entries')
const lists = tape('lists')
const search = tape('entry-search')
const itemOps = tape('item-ops')
const positions = tape('create-positions')
const uploads = tape('uploads')
/** The list tape's entries are articles, whose definition the entries tape holds. */
const articles = { scenario: 'lists, with the article definition', steps: [...lists.steps, ...entries.steps] }
/** The search tape's entries are articles too. */
const searched = { scenario: 'entry-search, with the article definition', steps: [...search.steps, ...entries.steps] }
/** The article, and the uploads tape's plans for the files a write names. */
const withFiles = { scenario: 'entries, with uploads', steps: [...entries.steps, ...uploads.steps] }

const stepOf = (recording, label) => recording.steps.find((s) => s.label === label)
const sentBy = (recording, label) => stepOf(recording, label).request.body

const FRENCH_PAGE = { config: { ...WITH_ENGINE.config, languages: ['en', 'fr'], activeLocale: 'fr' } }
const TASK = '00000000-0000-7000-8000-000000000002'
const ARTICLE = '00000000-0000-7000-8000-000000000003'
const NAV = '00000000-0000-7000-8000-000000000002'
const DECLARED = { description: 'Work on the entries.' }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

/** Files as a member's turn shows them, and as a tool's `run` is given them, by name. */
const attached = (...files) => new Map(files.map((each) => [each.name, Object.freeze(each)]))

/** A site with an engine, its engine answering from a tape in order. */
function site(content, recording, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(content)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

/** A create's items as a tree, each under its parent, whatever names the parent. */
function placed(items) {
  const under = (parent) =>
    items
      .filter((item) => (item.parent_item_uuid ?? null) === parent)
      .map((item) => ({ section: item.section, data: item.data, under: item.uuid ? under(item.uuid) : [] }))
  return under(null)
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('entry tools, as a foundation makes them', () => {
  it('are its declarations, each with the input it takes and what it runs', () => {
    const tools = entryTools('@acme/task')
    const find = tools.find({ label: 'Find tasks', description: 'Find the member’s tasks.' })
    expect(find).toMatchObject({ label: 'Find tasks', description: 'Find the member’s tasks.', input_schema: { type: 'object' }, run: expect.any(Function) })
    expect(typeof tools.add(DECLARED).input_schema).toBe('function')
    expect(() => entryTools()).toThrow(expect.objectContaining({ kind: 'invalid' }))
    expect(() => tools.read(null)).toThrow(expect.objectContaining({ kind: 'invalid' }))
  })

  it("describe a draft by the type's definition, and a change in the page's language", async () => {
    site(WITH_ENGINE, types, 'the definition in English')
    const task = await entryTools('@acme/task').add(DECLARED).input_schema()
    expect(task).toEqual(draftSchema(formOf(stepOf(types, 'the definition in English').response.body), { language: 'en' }))

    site(FRENCH_PAGE, entries, 'the definition in French')
    const change = await entryTools('@std/article').change(DECLARED).input_schema()
    expect(change.properties.changes.items.properties.fields.description).toMatch(/Translated fields are written in fr\.$/)
  })
})

describe('find', () => {
  it('lists the newest entries the member may read, each by its handle and its brief', async () => {
    site(WITH_ENGINE, articles, 'a page of fifty', 'the definition in English')
    const handles = new Handles()
    const text = await entryTools('@std/article').find(DECLARED).run({}, { handles })
    expect(text).toBe(
      [
        '# 3 entries, newest first.',
        '- # 00000005',
        '  title: Third loaf',
        '  date: "2026-11-03"',
        '- # 00000004',
        '  title: Second rise',
        '  date: "2026-11-02"',
        '- # 00000002',
        '  title: First light',
        '  date: "2026-11-01"',
      ].join('\n'),
    )
    expect(handles.uuid('00000004')).toBe('00000000-0000-7000-8000-000000000004')
  })

  it('asks the engine for the entries with a field of their brief holding the words, case ignored', async () => {
    const find = entryTools('@std/article').find(DECLARED)
    const fetchFn = site(WITH_ENGINE, searched, 'the same word in capitals', 'the definition in English')
    const text = await find.run({ words: ' QUINCE ' }, { handles: new Handles() })
    expect(fetchFn.calls[0].query).toMatchObject({ q: 'QUINCE', limit: '50' })
    expect(text).toBe(
      [
        '# 3 entries hold "QUINCE", newest first.',
        '- # 00000006',
        '  title: Quince jam, 50% sugar',
        '  date: "2026-11-04"',
        '- # 00000004',
        '  title: Crème brûlée with quince',
        '  date: "2026-11-02"',
        '- # 00000002',
        '  title: Quince at first light',
        '  date: "2026-11-01"',
      ].join('\n'),
    )
  })

  it('finds words together, as written', async () => {
    const find = entryTools('@std/article').find(DECLARED)
    site(WITH_ENGINE, searched, 'two words, as a title has them', 'the definition in English')
    expect((await find.run({ words: 'first light' }, { handles: new Handles() })).split('\n')[0]).toBe('# 1 entry holds "first light", newest first.')
    site(WITH_ENGINE, searched, 'the same two words the other way round', 'the definition in English')
    expect(await find.run({ words: 'light first' }, { handles: new Handles() })).toBe('# No entry holds "light first".')
    site(WITH_ENGINE, searched, 'a word without its accent', 'the definition in English')
    expect((await find.run({ words: 'creme' }, { handles: new Handles() })).split('\n')[0]).toBe('# 1 entry holds "creme", newest first.')
  })

  it('says which of those an answer after the first holds', async () => {
    site(WITH_ENGINE, searched, 'titles holding "quince", after the first', 'the definition in English')
    const text = await entryTools('@std/article').find(DECLARED).run({ words: 'quince', offset: 1 }, { handles: new Handles() })
    expect(text.split('\n')[0]).toBe('# Entries 2 to 3 of those holding "quince", newest first.')
  })

  it("keeps a search to the member's own", async () => {
    const fetchFn = site(WITH_ENGINE, searched, 'the viewer\'s own holding "quince"', 'the definition in English')
    const text = await entryTools('@std/article').find(DECLARED).run({ words: 'quince', mine: true }, { handles: new Handles() })
    expect(fetchFn.calls[0].query).toMatchObject({ scope: 'mine', q: 'quince' })
    expect(text.split('\n')[0]).toBe('# 3 entries hold "quince", newest first.')
  })

  it("keeps to the member's own", async () => {
    const fetchFn = site(WITH_ENGINE, articles, "the viewer's own", 'the definition in English')
    const text = await entryTools('@std/article').find(DECLARED).run({ mine: true }, { handles: new Handles() })
    expect(fetchFn.calls[0].query.scope).toBe('mine')
    expect(text.split('\n')[0]).toBe('# 3 entries, newest first.')
  })
})

describe('read', () => {
  it('answers the entry as its text, each list item with its id', async () => {
    site(WITH_ENGINE, types, 'the task read back', 'the definition in English')
    const handles = new Handles()
    const text = await entryTools('@acme/task').read(DECLARED).run({ entry: TASK }, { handles })
    expect(text).toBe(await entryText(stepOf(types, 'the task read back').response.body, formOf(stepOf(types, 'the definition in English').response.body), { handles }))
    expect(text.split('\n')[0]).toBe('# 00000002, an entry of @acme/task')
  })

  it('refuses a handle the conversation never gave out, asking nothing', async () => {
    const fetchFn = site(WITH_ENGINE, types)
    await expect(entryTools('@acme/task').read(DECLARED).run({ entry: 'beef' }, { handles: new Handles() })).rejects.toThrow(
      '"beef" names no entry this conversation has seen: find it first, or give its uuid.',
    )
    expect(fetchFn.calls).toHaveLength(0)
  })
})

describe('add', () => {
  const DRAFT = { brief: { title: 'Bake' }, steps: [{ title: 'Plan', current: true, note: { text: 'Sketch first' } }, { title: 'Build', current: false }] }

  it('makes the entry a draft describes, as the member', async () => {
    const fetchFn = site(WITH_ENGINE, types, 'the definition in English', 'a task with two steps and a note under the first')
    const handles = new Handles()
    const answer = await entryTools('@acme/task').add(DECLARED).run(DRAFT, { handles })
    expect(answer).toBe('Added 00000002: Bake.')
    // The tape's entry, each translated field in the page's language.
    expect(placed(fetchFn.calls[1].body.items)).toEqual([
      { section: 'brief', data: { title: { en: 'Bake' } }, under: [] },
      { section: 'steps', data: { title: { en: 'Plan' }, current: true }, under: [{ section: 'steps/note', data: { text: { en: 'Sketch first' } }, under: [] }] },
      { section: 'steps', data: { title: { en: 'Build' }, current: false }, under: [] },
    ])
    expect(placed(sentBy(types, 'a task with two steps and a note under the first').items).map(({ section }) => section)).toEqual(['brief', 'steps', 'steps'])
  })

  it('answers what the type refuses, and makes nothing', async () => {
    const fetchFn = site(WITH_ENGINE, types, 'the definition in English')
    const refused = entryTools('@acme/task').add(DECLARED).run({ brief: {}, steps: [{ current: true }] }, { handles: new Handles() })
    await expect(refused).rejects.toThrow('Not added. Correct these, then add it again:\n- brief.title: is required\n- steps[0].title: is required')
    await expect(refused).rejects.toMatchObject({ problems: ['brief.title: is required', 'steps[0].title: is required'] })
    expect(fetchFn.calls).toHaveLength(1)
  })

  it('holds the entry for the member to confirm, where its tools say so', async () => {
    const fetchFn = site(WITH_ENGINE, types, 'the definition in English')
    const confirm = vi.fn(async () => false)
    const answer = await entryTools('@acme/task', { confirm: true }).add(DECLARED).run(DRAFT, { handles: new Handles(), confirm })
    expect(answer).toBe('Not added: the member cancelled it.')
    expect(confirm).toHaveBeenCalledWith({ action: 'add', schema: '@acme/task', items: expect.any(Array) })
    expect(placed(confirm.mock.calls[0][0].items.map(({ parent, ...item }) => (parent ? { ...item, parent_item_uuid: parent } : item)))).toHaveLength(3)
    expect(fetchFn.calls).toHaveLength(1)

    // A tool of its own may say otherwise.
    const made = site(WITH_ENGINE, types, 'the definition in English', 'a task with two steps and a note under the first')
    await entryTools('@acme/task', { confirm: true }).add(DECLARED, { confirm: false }).run(DRAFT, { handles: new Handles() })
    expect(made.calls).toHaveLength(2)
  })

  it("uploads a file the member attached that the draft names, as the member's own, once they confirm", async () => {
    const fetchFn = site(WITH_ENGINE, withFiles, 'the definition in English', 'a plan for no entry', 'a create with its items, naming its own uuid')
    const list = { name: 'list.txt', kind: 'text', file: new File(['Bread, milk and eggs.\n'], 'list.txt', { type: 'text/plain' }) }
    const files = attached(list)
    let asked = null
    const confirm = vi.fn(async (held) => {
      asked = fetchFn.calls.length
      // What the member confirms holds the file as their turn shows it.
      expect(held.items[0].data.image).toBe(files.get('list.txt'))
      return true
    })
    const answer = await entryTools('@std/article', { confirm: true })
      .add(DECLARED)
      .run({ brief: { title: 'Fresh bread', image: 'list.txt' } }, { handles: new Handles(), files, confirm })
    expect(asked).toBe(1)
    expect(fetchFn.calls[1].body).not.toHaveProperty('entity')
    expect(fetchFn.calls[2].body.items[0].data).toEqual({ title: { en: 'Fresh bread' }, image: stepOf(uploads, 'a plan for no entry').response.body.uploads[0].serve_url })
    expect(answer).toBe('Added 00000003: Fresh bread.')
  })

  it('writes nothing where its writes wait for a confirm that nothing asks for', async () => {
    site(WITH_ENGINE, types, 'the definition in English')
    await expect(entryTools('@acme/task', { confirm: true }).add(DECLARED).run(DRAFT, { handles: new Handles() })).rejects.toThrow(
      'Not done: this tool waits for the member to confirm what it writes, and nothing here asks them.',
    )
  })
})

describe('change', () => {
  it("writes a translated field in the page's language, the others kept, guarded by what the agent read", async () => {
    const fetchFn = site(
      FRENCH_PAGE,
      entries,
      'a read in French, then English, after the writes',
      'the definition in French',
      'a read in French, then English, after the writes',
      'the entry read whole, for its other languages',
      'a translated field written in one language, the others kept',
    )
    const tools = entryTools('@std/article')
    const handles = new Handles()
    const entry = handles.of(ARTICLE)
    expect(await tools.read(DECLARED).run({ entry }, { handles })).toContain('  title: Pain frais, chaque jour\n')
    const answer = await tools.change(DECLARED).run({ entry, changes: [{ op: 'set', section: 'brief', fields: { title: 'Pain frais du jour' } }] }, { handles })
    expect(fetchFn.calls.at(-1).body).toEqual(sentBy(entries, 'a translated field written in one language, the others kept'))
    expect(answer).toBe('Changed 00000003: item 11 set.')
  })

  it('moves an item, guarded by what the agent read', async () => {
    const fetchFn = site(WITH_ENGINE, itemOps, 'the entry read back', 'the definition in English', 'the entry read back', 'an item moved to the top level, first, guarded')
    const tools = entryTools('@std/nav')
    const handles = new Handles()
    const entry = handles.of(NAV)
    await tools.read(DECLARED).run({ entry }, { handles })
    const answer = await tools.change(DECLARED).run({ entry, changes: [{ op: 'move', item: 9, under: null, after: 'first' }] }, { handles })
    expect(fetchFn.calls.at(-1).body).toEqual(sentBy(itemOps, 'an item moved to the top level, first, guarded'))
    expect(answer).toBe('Changed 00000002: item 9 moved.')
  })

  it('makes several changes in one write, saying what each did', async () => {
    // Recorded as a rewrite and a delete; the engine answers a write of two ops with a result for each.
    const fetchFn = site(WITH_ENGINE, itemOps, 'the entry read back', 'the definition in English', 'a rewrite and a delete in one write')
    const answer = await entryTools('@std/nav')
      .change(DECLARED)
      .run({ entry: NAV, changes: [{ op: 'move', item: 9, under: null, after: 'first' }, { op: 'remove', item: 7 }] }, { handles: new Handles() })
    expect(fetchFn.calls.at(-1).body.map(({ kind, item_id }) => [kind, item_id])).toEqual([
      ['move', 9],
      ['delete', 7],
    ])
    expect(answer).toBe('Changed 00000002: item 9 moved, item 7 removed.')
  })

  it("adds an item where it is asked to go, and answers the new item's id", async () => {
    const fetchFn = site(WITH_ENGINE, positions, 'the entry, read', 'the definition in English', 'an item created after another')
    const answer = await entryTools('@std/nav')
      .change(DECLARED)
      .run({ entry: NAV, changes: [{ op: 'add', section: 'items', after: 7, fields: { label: 'Blog', href: '/blog' } }] }, { handles: new Handles() })
    const recorded = sentBy(positions, 'an item created after another')
    expect(fetchFn.calls.at(-1).body).toEqual({ ...recorded, data: { label: { en: 'Blog' }, href: '/blog' } })
    expect(answer).toBe('Changed 00000002: item 10 added.')
  })

  it('makes a section that holds one item where an item has none', async () => {
    const fetchFn = site(WITH_ENGINE, types, 'the task read back', 'the definition in English', 'a note under the other step')
    const answer = await entryTools('@acme/task')
      .change(DECLARED)
      .run({ entry: TASK, changes: [{ op: 'set', item: 11, fields: { note: { text: 'Then test' } } }] }, { handles: new Handles() })
    expect(fetchFn.calls.at(-1).body).toEqual({ ...sentBy(types, 'a note under the other step'), data: { text: { en: 'Then test' } } })
    expect(answer).toBe('Changed 00000002: item 13 added.')
  })

  it('uploads a file the member attached that a change names, for the entry, then writes it', async () => {
    const fetchFn = site(
      WITH_ENGINE,
      withFiles,
      'a read in English',
      'the definition in English',
      'a plan for two files',
      'the bytes of dot.png',
      'a read with no language',
      'an item written, guarded by its token',
    )
    const files = attached({ name: 'dot.png', kind: 'picture', file: new File([PNG], 'dot.png', { type: 'image/png' }) })
    const answer = await entryTools('@std/article')
      .change(DECLARED)
      .run({ entry: ARTICLE, changes: [{ op: 'set', section: 'brief', fields: { image: 'dot.png' } }] }, { handles: new Handles(), files })
    const [png] = stepOf(uploads, 'a plan for two files').response.body.uploads.map((slot) => slot.serve_url)
    expect(fetchFn.calls[2].body).toMatchObject({ entity: ARTICLE, files: [{ path: 'dot.png' }] })
    expect(fetchFn.calls.at(-1).body).toMatchObject({ kind: 'update', item_id: 11, data: { image: png } })
    expect(answer).toBe('Changed 00000003: item 11 set.')
  })

  it('answers what the type refuses, and writes nothing', async () => {
    const fetchFn = site(WITH_ENGINE, types, 'the task read back', 'the definition in English')
    const refused = entryTools('@acme/task')
      .change(DECLARED)
      .run({ entry: TASK, changes: [{ op: 'set', item: 11, fields: { current: true } }] }, { handles: new Handles() })
    await expect(refused).rejects.toThrow(
      'Not changed. Correct these, then send the changes again:\n- changes[0].fields.current: is true, as it is for item 10, where only one item may be',
    )
    await expect(refused).rejects.toMatchObject({ problems: ['changes[0].fields.current: is true, as it is for item 10, where only one item may be'] })
    expect(fetchFn.calls).toHaveLength(2)
  })

  it('answers a change made over someone else’s with what to read again', async () => {
    site(WITH_ENGINE, entries, 'a read in English', 'the definition in English', 'a read in English', 'a read with no language', 'the same write, now stale')
    const tools = entryTools('@std/article')
    const handles = new Handles()
    const entry = handles.of(ARTICLE)
    await tools.read(DECLARED).run({ entry }, { handles })
    await expect(tools.change(DECLARED).run({ entry, changes: [{ op: 'set', section: 'brief', fields: { title: 'Fresh bread' } }] }, { handles })).rejects.toThrow(
      'Not changed: item 11 changed since the entry was read. Read it again, and make the changes on what it holds now.',
    )
  })

  it('holds the change for the member to confirm', async () => {
    const fetchFn = site(WITH_ENGINE, types, 'the task read back', 'the definition in English')
    const confirm = vi.fn(async () => false)
    const answer = await entryTools('@acme/task', { confirm: true })
      .change(DECLARED)
      .run({ entry: TASK, changes: [{ op: 'set', item: 11, fields: { title: 'Ship' } }] }, { handles: new Handles(), confirm })
    expect(answer).toBe('Not changed: the member cancelled it.')
    expect(confirm).toHaveBeenCalledWith({
      action: 'change',
      schema: '@acme/task',
      entry: TASK,
      brief: 'Bake',
      ops: [{ kind: 'update', item: 11, data: { title: 'Ship' }, language: 'en' }],
    })
    expect(fetchFn.calls).toHaveLength(2)
  })
})

describe('remove', () => {
  it('removes the entry, saying which', async () => {
    const fetchFn = site(WITH_ENGINE, types, 'the task read back', 'the definition in English', 'the task deleted')
    const handles = new Handles()
    expect(await entryTools('@acme/task').remove(DECLARED).run({ entry: handles.of(TASK) }, { handles })).toBe('Removed 00000002: Bake.')
    expect(fetchFn.calls.at(-1)).toMatchObject({ method: 'DELETE', path: `/entities/${TASK}` })
  })

  it('holds the removal for the member to confirm', async () => {
    const fetchFn = site(WITH_ENGINE, types, 'the task read back', 'the definition in English')
    const confirm = vi.fn(async () => false)
    const answer = await entryTools('@acme/task').remove(DECLARED, { confirm: true }).run({ entry: TASK }, { handles: new Handles(), confirm })
    expect(answer).toBe('Not removed: the member cancelled it.')
    expect(confirm).toHaveBeenCalledWith({ action: 'remove', schema: '@acme/task', entry: TASK, brief: 'Bake' })
    expect(fetchFn.calls).toHaveLength(2)
  })
})
