import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANONYMOUS, getClient, setSession } from '../src/client.js'
import { createEntity, deleteEntity, listEntities, readEntity } from '../src/entries.js'
import { writeItems } from '../src/items.js'
import { typeName } from '../src/types.js'
import { answering, BASE, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const ARTICLE = '@std/article'
const NAV = '@std/nav'
const CONVERSATION = '@uniweb/conversation'

const entries = tape('entries')
const lists = tape('lists')
const itemOps = tape('item-ops')
const itemUuids = tape('item-uuids')
const search = tape('entry-search')

const stepOf = (recording, label) => recording.steps.find((s) => s.label === label)
const ENTRY = stepOf(entries, 'a create with its items, naming its own uuid').request.body.uuid
const NAV_ENTRY = stepOf(itemOps, 'an entry with no items').request.body.uuid

/** A French page of a site that also has English. */
const FRENCH_PAGE = { config: { ...WITH_ENGINE.config, languages: ['en', 'fr'], activeLocale: 'fr' } }

function site(content, recording, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(content)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

const itemIn = (entity, section) => entity.hydrated.items.find((item) => item.section === section)
const labelled = (entity, label) => entity.hydrated.items.find((item) => item.data.label === label)

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('listing entries', () => {
  it('pages them, newest first, with no total while paging', async () => {
    site(WITH_ENGINE, lists, 'a page of one', 'the page after it')
    const first = await listEntities({ schema: ARTICLE, limit: 1 })
    expect(first).toMatchObject({ status: 'ready', matched: 1, hasMore: true })
    expect(first.entities[0].brief.title).toBe('Third loaf')
    const next = await listEntities({ schema: ARTICLE, limit: 1, offset: 1 })
    expect(next.entities[0].brief.title).toBe('Second rise')
  })

  it('lists them whole in one answer, which counts them', async () => {
    site(WITH_ENGINE, lists, 'the whole list in one answer')
    const all = await listEntities({ schema: ARTICLE, all: true })
    expect(all.hasMore).toBe(false)
    expect(all.matched).toBe(all.entities.length)
    expect(all.entities.map((row) => row.brief.title)).toEqual(expect.arrayContaining(['Third loaf', 'Second rise', 'First light']))
  })

  it("lists the viewer's own, and in the page's languages", async () => {
    site(WITH_ENGINE, lists, "the viewer's own")
    const own = await listEntities({ schema: ARTICLE, scope: 'mine' })
    expect(own.entities.every((row) => row.via === 'owner')).toBe(true)

    site(FRENCH_PAGE, lists, 'a page in French, then English')
    const french = await listEntities({ schema: ARTICLE })
    expect(french.entities.slice(0, 3).map((row) => row.brief.title)).toEqual(['Troisième miche', 'Deuxième levée', 'Première lumière'])
  })

  it('asks nothing on a site with no engine, or for a viewer signed out', async () => {
    const none = site(WITHOUT_ENGINE, lists)
    expect((await listEntities({ schema: ARTICLE })).status).toBe('absent')
    expect(none.calls).toHaveLength(0)

    const out = site(WITH_ENGINE, lists)
    setSession(getClient(), ANONYMOUS)
    expect((await listEntities({ schema: ARTICLE })).status).toBe('absent')
    expect(out.calls).toHaveLength(0)
  })

  it('is absent when the engine says no one is signed in', async () => {
    site(WITH_ENGINE, lists, 'a list asked signed out')
    expect(await listEntities({ schema: ARTICLE })).toEqual({ status: 'absent', entities: [], matched: 0, hasMore: false })
  })

  it('refuses a scope it does not take, asking nothing', async () => {
    const fetchFn = site(WITH_ENGINE, lists)
    await expect(listEntities({ schema: ARTICLE, scope: 'everyone' })).rejects.toMatchObject({ kind: 'invalid' })
    expect(fetchFn.calls).toHaveLength(0)
  })
})

describe('listing the entries that hold words', () => {
  const titles = (listed) => listed.entities.map((row) => row.brief.title)

  it('keeps those whose brief holds them, case aside, the words trimmed', async () => {
    const fetchFn = site(WITH_ENGINE, search, 'titles holding "quince"', 'two words, as a title has them', 'the same two words the other way round')
    expect(titles(await listEntities({ schema: ARTICLE, words: '  quince ' }))).toEqual(['Quince jam, 50% sugar', 'Crème brûlée with quince', 'Quince at first light'])
    expect(fetchFn.calls[0].query.q).toBe('quince')
    // Together and in their order.
    expect(titles(await listEntities({ schema: ARTICLE, words: 'first light' }))).toEqual(['Quince at first light'])
    expect(await listEntities({ schema: ARTICLE, words: 'light first' })).toEqual({ status: 'ready', entities: [], matched: 0, hasMore: false })
  })

  it('pages a search as it pages the list, and keeps to the viewer’s own', async () => {
    site(WITH_ENGINE, search, 'titles holding "quince", a page of one', 'titles holding "quince", the page after it', 'the viewer\'s own holding "quince"')
    const first = await listEntities({ schema: ARTICLE, words: 'quince', limit: 1 })
    expect(first).toMatchObject({ status: 'ready', hasMore: true })
    expect(titles(first)).toEqual(['Quince jam, 50% sugar'])
    expect(titles(await listEntities({ schema: ARTICLE, words: 'quince', limit: 1, offset: 1 }))).toEqual(['Crème brûlée with quince'])
    const own = await listEntities({ schema: ARTICLE, words: 'quince', scope: 'mine' })
    expect(own.entities.every((row) => row.via === 'owner')).toBe(true)
  })

  it('looks in the language the page shows', async () => {
    site(FRENCH_PAGE, search, 'a word in French, on a French page', 'an English word, on a French page')
    expect(titles(await listEntities({ schema: ARTICLE, words: 'coing' }))).toEqual(['Confiture de coing, 50 % de sucre', 'Crème brûlée au coing', 'Coing au point du jour'])
    expect(titles(await listEntities({ schema: ARTICLE, words: 'quince' }))).toEqual([])
  })

  it('asks for no search where the words are only spaces', async () => {
    site(WITH_ENGINE, lists, 'a page of one')
    expect((await listEntities({ schema: ARTICLE, words: '   ', limit: 1 })).entities[0].brief.title).toBe('Third loaf')
  })

  it('is absent when the engine says no one is signed in', async () => {
    site(WITH_ENGINE, search, 'a search asked signed out')
    expect((await listEntities({ schema: ARTICLE, words: 'quince' })).status).toBe('absent')
  })

  it('refuses words that aren’t text, asking nothing', async () => {
    const fetchFn = site(WITH_ENGINE, search)
    await expect(listEntities({ schema: ARTICLE, words: ['quince'] })).rejects.toMatchObject({ kind: 'invalid' })
    expect(fetchFn.calls).toHaveLength(0)
  })
})

describe('reading an entry', () => {
  it("labels each item with its section, and answers in the page's language", async () => {
    const fetchFn = site(WITH_ENGINE, entries, 'a read in English', 'the definition in English')
    const { status, entity } = await readEntity({ schema: ARTICLE, uuid: ENTRY })
    expect(status).toBe('ready')
    expect(itemIn(entity, 'brief').data.title).toBe('Fresh bread')
    expect(itemIn(entity, 'body').data.content.type).toBe('doc')
    expect(fetchFn.left()).toBe(0)
  })

  it('reads every language whole', async () => {
    site(WITH_ENGINE, entries, 'a read with no language', 'the definition in English')
    const { entity } = await readEntity({ schema: ARTICLE, uuid: ENTRY, languages: 'all' })
    expect(itemIn(entity, 'brief').data.title).toEqual({ en: 'Fresh bread', fr: 'Pain frais' })
  })

  it('reads a French page in French, then English', async () => {
    site(FRENCH_PAGE, entries, 'a read in French, then English', 'the definition in French')
    const { entity } = await readEntity({ schema: ARTICLE, uuid: ENTRY })
    const brief = itemIn(entity, 'brief')
    expect(brief.data.title).toBe('Pain frais')
    expect(brief.data.excerpt).toBe('Every morning')
  })

  it('is absent when the entry is of another type', async () => {
    site(WITH_ENGINE, entries, 'a read naming another type', "the other type's definition in English")
    expect(await readEntity({ schema: '@std/event', uuid: ENTRY })).toEqual({ status: 'absent', entity: null })
  })

  it('is absent once deleted, with nothing asked', async () => {
    const fetchFn = site(WITH_ENGINE, entries, 'the delete')
    await deleteEntity({ schema: ARTICLE, uuid: ENTRY })
    expect((await readEntity({ schema: ARTICLE, uuid: ENTRY })).status).toBe('absent')
    expect(fetchFn.calls).toHaveLength(1)
  })

  it('is absent when someone else deleted it', async () => {
    site(WITH_ENGINE, entries, 'a read after the delete', 'the definition in English')
    expect((await readEntity({ schema: ARTICLE, uuid: ENTRY })).status).toBe('absent')
  })

  it('needs its type, asking nothing without it', async () => {
    const fetchFn = site(WITH_ENGINE, entries)
    await expect(readEntity({ uuid: ENTRY })).rejects.toMatchObject({ kind: 'invalid', status: 0 })
    expect(fetchFn.calls).toHaveLength(0)
  })
})

describe('making an entry', () => {
  const made = stepOf(entries, 'a create with its items, naming its own uuid')

  it('sends its items by section, and answers its row', async () => {
    const fetchFn = site(WITH_ENGINE, entries, 'a create with its items, naming its own uuid')
    const row = await createEntity({ schema: ARTICLE, uuid: ENTRY, items: made.request.body.items })
    expect(row).toEqual(made.response.body)
    expect(fetchFn.calls[0].body).toEqual(made.request.body)
  })

  it('makes one entry when sent twice', async () => {
    site(WITH_ENGINE, entries, 'a create with its items, naming its own uuid', 'the same create again', 'a read with no language')
    const first = await createEntity({ schema: ARTICLE, uuid: ENTRY, items: made.request.body.items })
    const again = await createEntity({ schema: ARTICLE, uuid: ENTRY, items: made.request.body.items })
    expect(again).toEqual(first)
  })

  it('makes items under items, each naming its parent by uuid', async () => {
    const step = stepOf(itemUuids, 'a message and its part, the part naming its parent by uuid')
    const [message, part] = step.request.body.items
    const fetchFn = site(WITH_ENGINE, itemUuids, step.label)
    await createEntity({
      schema: CONVERSATION,
      uuid: step.request.body.uuid,
      items: [
        { section: message.section, data: message.data, uuid: message.uuid },
        { section: part.section, data: part.data, uuid: part.uuid, parent: part.parent_item_uuid },
      ],
    })
    expect(fetchFn.calls[0].body).toEqual(step.request.body)
  })

  it("keeps a refused create's refusal, once the entry is read back and isn't there", async () => {
    const step = stepOf(itemUuids, 'a uuid an item already has')
    const [message] = step.request.body.items
    site(WITH_ENGINE, itemUuids, step.label, 'the entry that create would have made')
    const refused = await createEntity({
      schema: CONVERSATION,
      uuid: step.request.body.uuid,
      items: [{ section: message.section, data: message.data, uuid: message.uuid }],
    }).catch((e) => e)
    expect(refused).toMatchObject({ kind: 'rule', status: 409 })
  })

  it('refuses what the engine would, asking nothing', async () => {
    const fetchFn = site(WITH_ENGINE, itemUuids)
    await expect(createEntity({ schema: CONVERSATION, items: [{ section: 'messages', uuid: 'not-a-uuid' }] })).rejects.toMatchObject({ kind: 'invalid' })
    await expect(createEntity({ schema: CONVERSATION, data: { title: 'x' } })).rejects.toMatchObject({ kind: 'invalid' })
    expect(fetchFn.calls).toHaveLength(0)
  })

  it('refuses on a site with no engine', async () => {
    site(WITHOUT_ENGINE, entries)
    await expect(createEntity({ schema: ARTICLE })).rejects.toMatchObject({ kind: 'disabled' })
  })
})

describe('writing items', () => {
  const brief = (entity) => itemIn(entity, 'brief')

  it('guards a write by the version the viewer was shown', async () => {
    const step = stepOf(entries, 'an item written, guarded by its token')
    const fetchFn = site(WITH_ENGINE, entries, 'a read in English', 'the definition in English', step.label)
    const { entity } = await readEntity({ schema: ARTICLE, uuid: ENTRY })
    const item = brief(entity)
    const answer = await writeItems({ schema: ARTICLE, uuid: ENTRY, ops: { kind: 'update', item: item.id, data: step.request.body.data } })
    expect(fetchFn.calls[2].body).toEqual(step.request.body)
    expect(fetchFn.calls[2].body.if_unmodified_since).toBe(item.updated_at)
    expect(answer.item_updated_at).toBe(step.response.body.item_updated_at)
  })

  it("refuses a write over someone else's change, and guards the next by its current version", async () => {
    const stale = stepOf(entries, 'the same write, now stale')
    const again = stepOf(entries, 'the write again, guarded by the current token')
    const fetchFn = site(WITH_ENGINE, entries, 'a read in English', 'the definition in English', stale.label, again.label)
    const { entity } = await readEntity({ schema: ARTICLE, uuid: ENTRY })
    const op = { kind: 'update', item: brief(entity).id, data: stale.request.body.data }
    const conflict = await writeItems({ schema: ARTICLE, uuid: ENTRY, ops: op }).catch((e) => e)
    expect(conflict).toMatchObject({ kind: 'conflict', status: 409 })
    await writeItems({ schema: ARTICLE, uuid: ENTRY, ops: { ...op, data: again.request.body.data } })
    expect(fetchFn.calls[3].body.if_unmodified_since).toBe(conflict.extensions.current_updated_at)
  })

  it("is a rule, not a conflict, when the type's rules refuse it", async () => {
    const step = stepOf(entries, 'a second item of a single section')
    const fetchFn = site(WITH_ENGINE, entries, 'the definition in English', step.label)
    const refused = await writeItems({
      schema: ARTICLE,
      uuid: ENTRY,
      ops: { kind: 'create', section: 'body', data: step.request.body.data },
    }).catch((e) => e)
    expect(refused).toMatchObject({ kind: 'rule', status: 409 })
    expect(fetchFn.calls[1].body).toEqual(step.request.body)
  })

  it('makes several items in one write, one under another by its uuid', async () => {
    const step = stepOf(itemOps, 'three items in one write, the last under the second by its uuid')
    const fetchFn = site(WITH_ENGINE, itemOps, 'the definition in English', step.label)
    const [home, about, team] = step.request.body
    const answer = await writeItems({
      schema: NAV,
      uuid: NAV_ENTRY,
      ops: [
        { kind: 'create', section: 'items', uuid: home.uuid, data: home.data },
        { kind: 'create', section: 'items', uuid: about.uuid, data: about.data },
        { kind: 'create', section: 'items', uuid: team.uuid, parent: about.uuid, data: team.data },
      ],
    })
    expect(fetchFn.calls[1].body).toEqual(step.request.body)
    expect(answer.results.map((r) => r.item_uuid)).toEqual([home.uuid, about.uuid, team.uuid])
  })

  it('moves an item, guarded, to the top or after another', async () => {
    const top = stepOf(itemOps, 'an item moved to the top level, first, guarded')
    const after = stepOf(itemOps, 'an item moved after another, guarded')
    const fetchFn = site(WITH_ENGINE, itemOps, 'the entry read back', 'the definition in English', top.label, 'the entry after the move', after.label)
    let { entity } = await readEntity({ schema: NAV, uuid: NAV_ENTRY })
    await writeItems({ schema: NAV, uuid: NAV_ENTRY, ops: { kind: 'move', item: labelled(entity, 'Team').id, position: 'first', parent: null } })
    expect(fetchFn.calls[2].body).toEqual(top.request.body)
    ;({ entity } = await readEntity({ schema: NAV, uuid: NAV_ENTRY }))
    await writeItems({
      schema: NAV,
      uuid: NAV_ENTRY,
      ops: { kind: 'move', item: labelled(entity, 'Home').id, position: { after: labelled(entity, 'Team').id } },
    })
    expect(fetchFn.calls[4].body).toEqual(after.request.body)
  })

  it('rewrites one item and deletes another in one write', async () => {
    const step = stepOf(itemOps, 'a rewrite and a delete in one write')
    const fetchFn = site(WITH_ENGINE, itemOps, 'the entry after the rewrite', 'the definition in English', step.label)
    const { entity } = await readEntity({ schema: NAV, uuid: NAV_ENTRY })
    await writeItems({
      schema: NAV,
      uuid: NAV_ENTRY,
      ops: [
        { kind: 'update', item: labelled(entity, 'Home').id, data: step.request.body[0].data },
        { kind: 'delete', item: labelled(entity, 'About').id },
      ],
    })
    expect(fetchFn.calls[2].body).toEqual(step.request.body)
  })

  it('makes nothing of a write with one stale op', async () => {
    const step = stepOf(itemOps, 'a write whose second op is stale')
    site(WITH_ENGINE, itemOps, 'the entry after the rewrite', 'the definition in English', step.label, 'the entry after the stale write')
    let { entity } = await readEntity({ schema: NAV, uuid: NAV_ENTRY })
    const [create, update] = step.request.body
    const conflict = await writeItems({
      schema: NAV,
      uuid: NAV_ENTRY,
      ops: [
        { kind: 'create', section: 'items', data: create.data },
        { kind: 'update', item: labelled(entity, 'Home').id, data: update.data },
      ],
    }).catch((e) => e)
    expect(conflict.kind).toBe('conflict')
    expect(conflict.extensions.item_id).toBe(update.item_id)
    ;({ entity } = await readEntity({ schema: NAV, uuid: NAV_ENTRY }))
    expect(labelled(entity, 'Contact')).toBeUndefined()
  })

  it('refuses one value for a translated field of an item read in one language', async () => {
    const fetchFn = site(FRENCH_PAGE, entries, 'a read in French, then English', 'the definition in French')
    const { entity } = await readEntity({ schema: ARTICLE, uuid: ENTRY })
    const item = brief(entity)
    const refused = await writeItems({ schema: ARTICLE, uuid: ENTRY, ops: { kind: 'update', item: item.id, data: { ...item.data, title: 'Pain' } } }).catch((e) => e)
    expect(refused).toMatchObject({ kind: 'invalid', title: 'Read In One Language' })
    expect(fetchFn.calls).toHaveLength(2)
  })

  it('writes a translated field in one language, keeping the others and what the page was shown', async () => {
    const step = stepOf(entries, 'a translated field written in one language, the others kept')
    const fetchFn = site(
      FRENCH_PAGE,
      entries,
      'a read in French, then English, after the writes',
      'the definition in French',
      'the entry read whole, for its other languages',
      step.label,
    )
    const { entity } = await readEntity({ schema: ARTICLE, uuid: ENTRY })
    const item = brief(entity)
    // The page shows the English excerpt, which the item has no French for, and writes it back.
    expect(item.data.excerpt).toBe('Every morning, early')
    await writeItems({
      schema: ARTICLE,
      uuid: ENTRY,
      ops: { kind: 'update', item: item.id, data: { ...item.data, title: 'Pain frais du jour' }, language: 'fr' },
    })
    expect(fetchFn.calls[3].body).toEqual(step.request.body)
  })

  it('refuses an op it cannot send, asking nothing', async () => {
    const fetchFn = site(WITH_ENGINE, entries)
    const write = (ops) => writeItems({ schema: ARTICLE, uuid: ENTRY, ops })
    await expect(write({ kind: 'rename', item: 1 })).rejects.toMatchObject({ kind: 'invalid' })
    await expect(write({ kind: 'move', item: 1, position: 'middle' })).rejects.toMatchObject({ kind: 'invalid' })
    await expect(write({ kind: 'update', item: '1', data: {} })).rejects.toMatchObject({ kind: 'invalid' })
    await expect(write([])).rejects.toMatchObject({ kind: 'invalid' })
    expect(fetchFn.calls).toHaveLength(0)
  })
})

describe("a foundation's own type", () => {
  it('is named with the scope its build stamped', () => {
    vi.stubGlobal('__FOUNDATION_SCOPE__', '@acme')
    expect(typeName('@/course', 'test')).toBe('@acme/course')
    expect(typeName('@std/article', 'test')).toBe('@std/article')
  })

  it('is sent as written by a foundation with no scope yet', () => {
    vi.stubGlobal('__FOUNDATION_SCOPE__', null)
    expect(typeName('@/course', 'test')).toBe('@/course')
  })

  it('is refused outside a Uniweb build', async () => {
    vi.unstubAllGlobals()
    const fetchFn = site(WITH_ENGINE, entries)
    await expect(readEntity({ schema: '@/course', uuid: ENTRY })).rejects.toMatchObject({ kind: 'invalid', title: 'Foundation Scope Unknown' })
    expect(fetchFn.calls).toHaveLength(0)
  })
})

describe('the base', () => {
  it('is the one the host gives the site', async () => {
    const fetchFn = site(WITH_ENGINE, entries, 'a read in English', 'the definition in English')
    await readEntity({ schema: ARTICLE, uuid: ENTRY })
    expect(BASE).toBe('/_api')
    expect(fetchFn.calls.map((c) => c.path)).toEqual([`/entities/${ENTRY}`, `/models/${ARTICLE}`])
  })
})
