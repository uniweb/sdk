// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { SignedIn, SignedOut, useDefinition, useEntities, useEntity, useEntityWriter, useSession } from '../src/index.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const ARTICLE = '@std/article'
const session = tape('session')
const entries = tape('entries')
const lists = tape('lists')
const search = tape('entry-search')
const ENTRY = entries.steps.find((s) => s.label === 'a create with its items, naming its own uuid').request.body.uuid

function site(content, recording, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(content)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('useSession', () => {
  it('is loading until the engine answers, then the viewer it names', async () => {
    site(WITH_ENGINE, session, 'the session, signed in')
    const { result } = renderHook(() => useSession())
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('authenticated'))
    expect(result.current.viewer.account.handle).toBe('alice')
    expect(result.current.canSignIn).toBe(true)
  })

  it('is anonymous at once on a site with no engine, asking nothing', () => {
    const fetchFn = site(WITHOUT_ENGINE, session)
    const { result } = renderHook(() => useSession())
    expect(result.current.status).toBe('anonymous')
    expect(result.current.canSignIn).toBe(false)
    expect(fetchFn.calls).toHaveLength(0)
  })

  // What stands for the engine where it isn't there to answer: the network, or whoever serves the site's
  // address. None of it is the engine's own answer, so none is on a tape.
  const ABSENCES = {
    'no answer at all': () => Promise.reject(new TypeError('fetch failed')),
    'a 503 from its address': async () =>
      new Response(JSON.stringify({ status: 503, title: 'Service Unavailable' }), { status: 503, headers: { 'content-type': 'application/problem+json' } }),
    "a 502 from the site's host, in its own shape": async () =>
      new Response(JSON.stringify({ error: 'no answer' }), { status: 502, headers: { 'content-type': 'application/json' } }),
  }
  it.each(Object.entries(ABSENCES))("says the engine can't be reached, and asks again: %s", async (_what, absence) => {
    const answers = site(WITH_ENGINE, session, 'the session, signed in')
    getClient().fetchFn = absence
    const { result } = renderHook(() => [useSession(), useEntities({ schema: ARTICLE })])
    await waitFor(() => expect(result.current[0].status).toBe('anonymous'))
    expect(result.current[0]).toMatchObject({ error: { kind: 'unavailable' }, canSignIn: true })
    expect(result.current[1]).toMatchObject({ status: 'absent', error: null })
    getClient().fetchFn = answers
    await act(() => result.current[0].refresh())
    expect(result.current[0]).toMatchObject({ status: 'authenticated', error: null })
  })

  it('shows each gate its part once the engine answers', async () => {
    site(WITH_ENGINE, session, 'the session, anonymous')
    render(
      createElement('div', null, [
        createElement(SignedIn, { key: 'in', fallback: createElement('span', null, 'waiting') }, createElement('span', null, 'members')),
        createElement(SignedOut, { key: 'out' }, createElement('span', null, 'sign in')),
      ]),
    )
    expect(screen.queryByText('sign in')).toBeNull()
    await waitFor(() => expect(screen.getByText('sign in')).toBeTruthy())
    expect(screen.getByText('waiting')).toBeTruthy()
    expect(screen.queryByText('members')).toBeNull()
  })
})

describe('useEntities', () => {
  it('waits for the session, then reads once for every component that shows the list', async () => {
    const fetchFn = site(WITH_ENGINE, lists, 'the viewer', 'a page of fifty')
    const { result } = renderHook(() => [useEntities({ schema: ARTICLE }), useEntities({ schema: ARTICLE })])
    expect(result.current[0].status).toBe('loading')
    await waitFor(() => expect(result.current[0].status).toBe('ready'))
    expect(result.current[1].entities).toBe(result.current[0].entities)
    expect(result.current[0].entities[0].brief.title).toBe('Third loaf')
    expect(fetchFn.left()).toBe(0)
  })

  it('searches the words it is given, and reads afresh when they change', async () => {
    const fetchFn = site(WITH_ENGINE, search, 'the viewer', 'titles holding "quince"', 'two words, as a title has them')
    const { result, rerender } = renderHook(({ words }) => useEntities({ schema: ARTICLE, words }), { initialProps: { words: 'quince ' } })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.entities.map((row) => row.brief.title)).toEqual(['Quince jam, 50% sugar', 'Crème brûlée with quince', 'Quince at first light'])
    rerender({ words: 'first light' })
    await waitFor(() => expect(result.current.entities.map((row) => row.brief.title)).toEqual(['Quince at first light']))
    expect(fetchFn.left()).toBe(0)
  })

  it('is absent for a viewer the engine says is signed out, asking nothing more', async () => {
    const fetchFn = site(WITH_ENGINE, session, 'the session, anonymous')
    const { result } = renderHook(() => useEntities({ schema: ARTICLE }))
    await waitFor(() => expect(result.current.status).toBe('absent'))
    expect(fetchFn.calls).toHaveLength(1)
  })

  it('is absent on a site with no engine, and while it names no type', () => {
    site(WITHOUT_ENGINE, lists)
    expect(renderHook(() => useEntities({ schema: ARTICLE })).result.current.status).toBe('absent')
    expect(renderHook(() => useEntities(null)).result.current.status).toBe('absent')
  })

  it("renders a foundation's own type it can't name as an error", () => {
    vi.unstubAllGlobals()
    site(WITH_ENGINE, lists)
    const { result } = renderHook(() => useEntities({ schema: '@/course' }))
    expect(result.current.status).toBe('error')
    expect(result.current.error.title).toBe('Foundation Scope Unknown')
  })
})

describe('useEntity and useEntityWriter', () => {
  it('reads the entry, writes an item, and shows the write', async () => {
    const write = entries.steps.find((s) => s.label === 'an item written, guarded by its token')
    const fetchFn = site(
      WITH_ENGINE,
      entries,
      'the viewer',
      'a read in English',
      'the definition in English',
      write.label,
      'a read in English, after the first write',
    )
    const { result } = renderHook(() => ({
      read: useEntity({ schema: ARTICLE, uuid: ENTRY }),
      writer: useEntityWriter({ schema: ARTICLE, uuid: ENTRY }),
    }))
    await waitFor(() => expect(result.current.read.status).toBe('ready'))
    const brief = result.current.read.entity.hydrated.items.find((item) => item.section === 'brief')
    expect(brief.data.title).toBe('Fresh bread')

    await act(() => result.current.writer.update(brief.id, write.request.body.data))
    expect(result.current.writer.status).toBe('done')
    expect(fetchFn.calls[3].body.if_unmodified_since).toBe(brief.updated_at)
    await waitFor(() =>
      expect(result.current.read.entity.hydrated.items.find((item) => item.section === 'brief').data.title).toBe('Fresh bread, daily'),
    )
    expect(fetchFn.left()).toBe(0)
  })

  it("answers a write over someone else's change with an error whose kind is conflict", async () => {
    const stale = entries.steps.find((s) => s.label === 'the same write, now stale')
    site(WITH_ENGINE, entries, 'the viewer', 'a read in English', 'the definition in English', stale.label)
    const { result } = renderHook(() => ({
      read: useEntity({ schema: ARTICLE, uuid: ENTRY }),
      writer: useEntityWriter({ schema: ARTICLE, uuid: ENTRY }),
    }))
    await waitFor(() => expect(result.current.read.status).toBe('ready'))
    const brief = result.current.read.entity.hydrated.items.find((item) => item.section === 'brief')
    await act(() => result.current.writer.update(brief.id, stale.request.body.data).catch(() => {}))
    expect(result.current.writer.status).toBe('error')
    expect(result.current.writer.error.kind).toBe('conflict')
  })
})

describe('useDefinition', () => {
  it("answers a type's sections as a form reads them, in the page's language", async () => {
    site(WITH_ENGINE, entries, 'the viewer', 'the definition in English')
    const { result } = renderHook(() => useDefinition({ schema: ARTICLE }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const brief = result.current.sections.find((section) => section.brief)
    expect(brief.path).toBe('brief')
    expect(brief.fields.find((field) => field.key === 'title')).toMatchObject({ kind: 'string', required: true, localized: true })
  })
})
