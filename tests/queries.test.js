// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { queryEntities, queryItems, setEntityDraft, useEntityQuery, useItemQuery } from '../src/index.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const ARTICLE = '@std/article'
const CONVERSATION = '@uniweb/conversation'
const NAV = '@std/nav'

const queries = tape('queries')
const session = tape('session')
const stepOf = (label) => {
  const step = queries.steps.find((s) => s.label === label)
  if (!step) throw new Error(`queries has no step "${label}"`)
  return step
}
const madeBy = (label) => stepOf(label).request.body.uuid
const LOADING = madeBy('an article titled in English and French, its excerpt in French only')
const FIRING = madeBy('an article titled in English')
const CHAT = madeBy('a conversation, two messages each holding a part')
const MENU = madeBy('a navigation, an item nested under another')
const VIEWER = stepOf('the viewer').response.body.account.uuid

const OURS = { $uuid: { in: [LOADING, FIRING] } }
const BY_TITLE = { schema: ARTICLE, where: OURS, sort: 'title' }
const MESSAGES = { schema: CONVERSATION, section: 'messages', where: { $entity: CHAT }, sort: 'index' }

/** A French page of a site that also has English. */
const FRENCH_PAGE = { config: { ...WITH_ENGINE.config, languages: ['en', 'fr'], activeLocale: 'fr' } }

function site(content, recording, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(content)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

/** The questions the client asked are those its steps asked, so each step's answer is the answer to one. */
function askedAs(fetchFn, ...labels) {
  const asked = fetchFn.calls.filter((call) => call.path.startsWith('/query/')).map(({ method, path, body }) => ({ method, path, body }))
  expect(asked).toEqual(labels.map((label) => ({ method: 'POST', path: stepOf(label).request.path, body: stepOf(label).request.body })))
}

const titles = (records) => records.map((record) => record.title)

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('queryEntities', () => {
  it("asks in the page's languages, then any, a page of fifty, and answers each entry's brief", async () => {
    const fetchFn = site(WITH_ENGINE, queries, 'the articles, by title')
    const answer = await queryEntities(BY_TITLE)
    askedAs(fetchFn, 'the articles, by title')
    expect(fetchFn.calls[0].path).toBe('/query/en,*')
    expect(answer).toMatchObject({ status: 'ready', whole: false, next: null, note: null })
    expect(titles(answer.records)).toEqual(['Kiln firing', 'Kiln loading'])
    const loading = answer.records.find((record) => record.$uuid === LOADING)
    expect(loading).toMatchObject({ $person: VIEWER, $disabled: false, author: 'Ada', date: '2026-12-14' })
    // Held in French alone, it is read in French: the languages asked end with any.
    expect(loading.excerpt).toBe('Les pièces lourdes en bas')
  })

  it('leaves out a value held in none of the languages asked, which is why it asks for any last', () => {
    const [alone, any] = ['the articles, asked in English alone', 'the articles, by title'].map((label) =>
      stepOf(label).response.body.data.query.find((record) => record.$uuid === LOADING),
    )
    expect(alone.title).toBe('Kiln loading')
    expect(alone).not.toHaveProperty('excerpt')
    expect(any.excerpt).toBe('Les pièces lourdes en bas')
  })

  it('reads a French page in French, then English, then any', async () => {
    const fetchFn = site(FRENCH_PAGE, queries, 'the articles, asked on a French page')
    const { records } = await queryEntities(BY_TITLE)
    askedAs(fetchFn, 'the articles, asked on a French page')
    expect(records.find((record) => record.$uuid === LOADING).title).toBe('Chargement du four')
    expect(records.find((record) => record.$uuid === FIRING).title).toBe('Kiln firing')
  })

  it('reads each entry whole when asked, every section under its name', async () => {
    const fetchFn = site(WITH_ENGINE, queries, 'the articles, whole')
    const answer = await queryEntities({ ...BY_TITLE, whole: true })
    askedAs(fetchFn, 'the articles, whole')
    expect(answer.whole).toBe(true)
    expect(answer.records.map((record) => record.brief.title)).toEqual(['Kiln firing', 'Kiln loading'])
  })

  it('sorts and keeps what the question says', async () => {
    const fetchFn = site(WITH_ENGINE, queries, 'the articles, latest first', 'the articles dated from the tenth')
    expect(titles((await queryEntities({ ...BY_TITLE, sort: 'date desc' })).records)).toEqual(['Kiln loading', 'Kiln firing'])
    expect(titles((await queryEntities({ ...BY_TITLE, where: { ...OURS, date: { gte: '2026-12-10' } } })).records)).toEqual(['Kiln loading'])
    askedAs(fetchFn, 'the articles, latest first', 'the articles dated from the tenth')
  })

  it('pages: a page of one, then the page after it from its cursor', async () => {
    const fetchFn = site(WITH_ENGINE, queries, 'the articles, a page of one', 'the articles, the page after it')
    const first = await queryEntities({ ...BY_TITLE, limit: 1 })
    expect(titles(first.records)).toEqual(['Kiln firing'])
    expect(first.next).toEqual(expect.any(String))
    const after = await queryEntities({ ...BY_TITLE, limit: 1, cursor: first.next })
    expect(titles(after.records)).toEqual(['Kiln loading'])
    expect(after.next).toBeNull()
    askedAs(fetchFn, 'the articles, a page of one', 'the articles, the page after it')
  })

  it('answers every record at once with all, asking for no page', async () => {
    const fetchFn = site(WITH_ENGINE, queries, 'the articles, every one in one answer')
    const answer = await queryEntities({ ...BY_TITLE, all: true })
    askedAs(fetchFn, 'the articles, every one in one answer')
    expect(fetchFn.calls[0].body.query).not.toHaveProperty('narrow')
    expect(titles(answer.records)).toEqual(['Kiln firing', 'Kiln loading'])
    expect(answer.next).toBeNull()
  })

  it('says why an answer looks wrong, as the engine names it', async () => {
    site(WITH_ENGINE, queries, 'a title asked as a number')
    const answer = await queryEntities({ ...BY_TITLE, where: { ...OURS, title: { gte: 3 } } })
    expect(answer.records).toEqual([])
    expect(answer.note).toMatchObject({ code: 'kind_mismatch' })
  })

  it('keeps the entries of the people it names', async () => {
    const fetchFn = site(WITH_ENGINE, queries, "the viewer's own articles")
    const answer = await queryEntities({ ...BY_TITLE, people: { accounts: [VIEWER] } })
    askedAs(fetchFn, "the viewer's own articles")
    expect(titles(answer.records)).toEqual(['Kiln firing', 'Kiln loading'])
  })

  it('is absent for a unit there is none of', async () => {
    const step = stepOf('the articles of the people in a unit there is none of')
    site(WITH_ENGINE, queries, step.label)
    const answer = await queryEntities({ ...BY_TITLE, people: step.request.body.query.narrow.people })
    expect(answer).toMatchObject({ status: 'absent', records: [] })
  })

  it('shows a draft among the entries, and leaves drafts out when the question says so', async () => {
    const fetchFn = site(WITH_ENGINE, queries, 'the articles, one a draft', 'the articles, drafts left out')
    const all = await queryEntities(BY_TITLE)
    expect(all.records.find((record) => record.$uuid === FIRING).$disabled).toBe(true)
    const kept = await queryEntities({ ...BY_TITLE, where: { ...OURS, $disabled: false } })
    expect(titles(kept.records)).toEqual(['Kiln loading'])
    askedAs(fetchFn, 'the articles, one a draft', 'the articles, drafts left out')
  })

  it('is absent for a viewer the engine says is signed out', async () => {
    site(WITH_ENGINE, queries, 'the articles, asked signed out')
    expect(await queryEntities(BY_TITLE)).toMatchObject({ status: 'absent', records: [] })
  })

  it('asks nothing on a site with no engine', async () => {
    const fetchFn = site(WITHOUT_ENGINE, queries)
    expect(await queryEntities(BY_TITLE)).toMatchObject({ status: 'absent', records: [] })
    expect(fetchFn.calls).toHaveLength(0)
  })

  it('refuses a question it can tell is wrong, asking nothing', async () => {
    const fetchFn = site(WITH_ENGINE, queries)
    for (const options of [
      { where: OURS },
      { ...BY_TITLE, where: [OURS] },
      { ...BY_TITLE, sort: ['title'] },
      { ...BY_TITLE, limit: 0 },
      { ...BY_TITLE, all: true, limit: 10 },
      { ...BY_TITLE, people: { unit: 'u', accounts: [VIEWER] } },
      { ...BY_TITLE, people: { accounts: VIEWER } },
    ]) {
      await expect(queryEntities(options)).rejects.toMatchObject({ kind: 'invalid' })
    }
    await expect(queryItems({ schema: CONVERSATION })).rejects.toMatchObject({ kind: 'invalid' })
    expect(fetchFn.calls).toHaveLength(0)
  })
})

describe('queryItems', () => {
  it("answers a section's items across the entries, each saying the entry it is in", async () => {
    const fetchFn = site(WITH_ENGINE, queries, "the conversation's messages")
    const answer = await queryItems(MESSAGES)
    askedAs(fetchFn, "the conversation's messages")
    expect(answer.records.map((record) => record.role)).toEqual(['user', 'assistant'])
    expect(answer.records.every((record) => record.$entity === CHAT && record.$person === VIEWER)).toBe(true)
  })

  it('keeps the items the question says', async () => {
    site(WITH_ENGINE, queries, "the assistant's messages")
    const answer = await queryItems({ ...MESSAGES, where: { $entity: CHAT, role: 'assistant' } })
    expect(answer.records.map((record) => record.index)).toEqual([1])
  })

  it('reads each item with the sections beneath it when whole', async () => {
    site(WITH_ENGINE, queries, "the conversation's messages, whole")
    const answer = await queryItems({ ...MESSAGES, whole: true })
    expect(answer.records.map((record) => record.parts.map((part) => part.text))).toEqual([['Is the kiln cool?'], ['Not below 100 degrees yet.']])
  })

  it('says why an answer looks wrong', async () => {
    site(WITH_ENGINE, queries, 'a message asked by its index as text')
    const answer = await queryItems({ ...MESSAGES, where: { $entity: CHAT, index: '1' } })
    expect(answer.records).toEqual([])
    expect(answer.note).toMatchObject({ code: 'kind_mismatch' })
  })

  it("refuses a section beneath another's items, and one the type doesn't have", async () => {
    site(WITH_ENGINE, queries, 'the parts under the messages', 'a section the type does not have')
    await expect(queryItems({ ...MESSAGES, section: 'messages.parts' })).rejects.toMatchObject({ kind: 'invalid' })
    await expect(queryItems({ ...MESSAGES, section: 'stages' })).rejects.toMatchObject({ kind: 'invalid' })
  })

  it('answers a section whose items nest by its top level, each carrying those beneath it when whole', async () => {
    site(WITH_ENGINE, queries, "the navigation's items", "the navigation's items, whole")
    const items = { schema: NAV, section: 'items', where: { $entity: MENU } }
    expect((await queryItems(items)).records.map((record) => record.label)).toEqual(['Home', 'About'])
    const whole = await queryItems({ ...items, whole: true })
    const about = whole.records.find((record) => record.label === 'About')
    expect(about.$children.map((record) => record.label)).toEqual(['Team'])
  })
})

describe('a type with no brief', () => {
  it('answers whole, and says so', async () => {
    site(WITH_ENGINE, queries, 'the navigation')
    const answer = await queryEntities({ schema: NAV, where: { $uuid: MENU } })
    expect(answer.whole).toBe(true)
    expect(answer.records[0].items.map((item) => item.label)).toEqual(['Home', 'About'])
  })
})

describe('useEntityQuery', () => {
  it('waits for the session, then asks once for every component that asks the same', async () => {
    const fetchFn = site(WITH_ENGINE, queries, 'the viewer', 'the articles, by title')
    const { result } = renderHook(() => [useEntityQuery(BY_TITLE), useEntityQuery({ ...BY_TITLE })])
    expect(result.current[0].status).toBe('loading')
    await waitFor(() => expect(result.current[0].status).toBe('ready'))
    expect(result.current[1].records).toBe(result.current[0].records)
    expect(titles(result.current[0].records)).toEqual(['Kiln firing', 'Kiln loading'])
    expect(fetchFn.left()).toBe(0)
  })

  it('reads the pages after the first with more()', async () => {
    const fetchFn = site(WITH_ENGINE, queries, 'the viewer', 'the articles, a page of one', 'the articles, the page after it')
    const { result } = renderHook(() => useEntityQuery({ ...BY_TITLE, limit: 1 }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.next).toEqual(expect.any(String))
    await act(() => result.current.more())
    expect(titles(result.current.records)).toEqual(['Kiln firing', 'Kiln loading'])
    expect(result.current.next).toBeNull()
    expect(fetchFn.left()).toBe(0)
  })

  it('reads again when an entry it shows is made a draft, its type named or not', async () => {
    const fetchFn = site(WITH_ENGINE, queries, 'the viewer', 'the articles, by title', 'the second article made a draft', 'the articles, one a draft')
    const { result } = renderHook(() => useEntityQuery(BY_TITLE))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => setEntityDraft({ uuid: FIRING, draft: true }))
    await waitFor(() => expect(result.current.records.find((record) => record.$uuid === FIRING)?.$disabled).toBe(true))
    expect(fetchFn.left()).toBe(0)
  })

  it('is absent for a viewer the engine says is signed out, asking nothing more', async () => {
    const fetchFn = site(WITH_ENGINE, session, 'the session, anonymous')
    const { result } = renderHook(() => useEntityQuery(BY_TITLE))
    await waitFor(() => expect(result.current.status).toBe('absent'))
    expect(fetchFn.calls).toHaveLength(1)
  })

  it('is absent on a site with no engine, and while it names no type', () => {
    site(WITHOUT_ENGINE, queries)
    expect(renderHook(() => useEntityQuery(BY_TITLE)).result.current.status).toBe('absent')
    expect(renderHook(() => useEntityQuery(null)).result.current.status).toBe('absent')
  })

  it("renders a foundation's own type it can't name as an error", () => {
    vi.unstubAllGlobals()
    site(WITH_ENGINE, queries)
    const { result } = renderHook(() => useEntityQuery({ schema: '@/course' }))
    expect(result.current.status).toBe('error')
    expect(result.current.error.title).toBe('Foundation Scope Unknown')
  })
})

describe('useItemQuery', () => {
  it("reads a section's items across the entries", async () => {
    const fetchFn = site(WITH_ENGINE, queries, 'the viewer', "the conversation's messages")
    const { result } = renderHook(() => useItemQuery(MESSAGES))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.records.map((record) => record.role)).toEqual(['user', 'assistant'])
    askedAs(fetchFn, "the conversation's messages")
  })

  it('is absent while it names no section', () => {
    site(WITH_ENGINE, queries)
    expect(renderHook(() => useItemQuery({ schema: CONVERSATION })).result.current.status).toBe('absent')
  })
})
