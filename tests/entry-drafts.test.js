// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { mayDo, setEntityDraft, useEntities, useEntity, useEntityWriter } from '../src/index.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const ARTICLE = '@std/article'
const drafts = tape('entry-drafts')
const stepOf = (label) => drafts.steps.find((s) => s.label === label)
const ENTRY = stepOf('a new entry').request.body.uuid
const rowOf = (entities) => entities.find((row) => row.uuid === ENTRY)

function site(content, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(content)
  const fetchFn = answering(drafts, ...labels)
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

describe('setEntityDraft', () => {
  it('makes an entry a draft, naming it alone', async () => {
    const fetchFn = site(WITH_ENGINE, 'made a draft')
    await expect(setEntityDraft({ schema: ARTICLE, uuid: ENTRY, draft: true })).resolves.toBeUndefined()
    expect(fetchFn.calls[0]).toMatchObject({ method: 'POST', path: '/entities/disable', body: { uuids: [ENTRY] } })
  })

  it('makes it no longer a draft', async () => {
    const fetchFn = site(WITH_ENGINE, 'no longer a draft')
    await setEntityDraft({ schema: ARTICLE, uuid: ENTRY, draft: false })
    expect(fetchFn.calls[0]).toMatchObject({ method: 'POST', path: '/entities/enable', body: { uuids: [ENTRY] } })
  })

  it('changes nothing, and is no error, for an entry already in that state', async () => {
    site(WITH_ENGINE, 'made a draft again')
    await expect(setEntityDraft({ uuid: ENTRY, draft: true })).resolves.toBeUndefined()
  })

  it('is refused, forbidden, to someone the entry is shared with to edit, whom mayDo tells no', async () => {
    const theirs = stepOf('read by the second account, who may edit it').response.body
    expect(mayDo(theirs, 'edit')).toBe('now')
    expect(mayDo(theirs, 'draft')).toBe('no')
    site(WITH_ENGINE, 'no longer a draft, asked by the second account, who may edit it')
    await expect(setEntityDraft({ schema: ARTICLE, uuid: ENTRY, draft: false })).rejects.toMatchObject({ kind: 'forbidden', status: 403 })
  })

  it('is answered for someone given admin on the entry, whom mayDo tells now', async () => {
    expect(mayDo(stepOf('read by the second account, who administers it').response.body, 'draft')).toBe('now')
    expect(mayDo(stepOf('read, a draft').response.body, 'draft')).toBe('now')
    site(WITH_ENGINE, 'made a draft by the second account, who administers it')
    await expect(setEntityDraft({ schema: ARTICLE, uuid: ENTRY, draft: true })).resolves.toBeUndefined()
  })

  it('needs the entry and a state, asking nothing without them', async () => {
    const fetchFn = site(WITH_ENGINE)
    await expect(setEntityDraft({ schema: ARTICLE, draft: true })).rejects.toMatchObject({ kind: 'invalid', title: 'No Entry' })
    await expect(setEntityDraft({ schema: ARTICLE, uuid: ENTRY })).rejects.toMatchObject({ kind: 'invalid', title: 'Draft' })
    await expect(setEntityDraft({ schema: ARTICLE, uuid: ENTRY, draft: 'yes' })).rejects.toMatchObject({ kind: 'invalid', title: 'Draft' })
    expect(fetchFn.calls).toHaveLength(0)
  })

  it('refuses with disabled on a site with no engine, asking nothing', async () => {
    const fetchFn = site(WITHOUT_ENGINE)
    await expect(setEntityDraft({ schema: ARTICLE, uuid: ENTRY, draft: true })).rejects.toMatchObject({ kind: 'disabled' })
    expect(fetchFn.calls).toHaveLength(0)
  })
})

describe("useEntityWriter's setDraft", () => {
  it('makes the entry a draft, and the list on the page reads it again, its row saying disabled', async () => {
    const fetchFn = site(WITH_ENGINE, 'the viewer', 'listed, not a draft', 'made a draft', 'listed, a draft')
    const { result } = renderHook(() => ({
      list: useEntities({ schema: ARTICLE, scope: 'mine', limit: 5 }),
      writer: useEntityWriter({ schema: ARTICLE, uuid: ENTRY }),
    }))
    await waitFor(() => expect(result.current.list.status).toBe('ready'))
    expect(rowOf(result.current.list.entities).disabled).toBe(false)

    await act(() => result.current.writer.setDraft(true))
    expect(result.current.writer.status).toBe('done')
    await waitFor(() => expect(rowOf(result.current.list.entities).disabled).toBe(true))
    expect(fetchFn.left()).toBe(0)
  })

  it('makes it no longer a draft, and the entry on the page reads it again', async () => {
    const fetchFn = site(WITH_ENGINE, 'the viewer', 'read, a draft', 'the definition in English', 'no longer a draft', 'read, no longer a draft')
    const { result } = renderHook(() => ({
      read: useEntity({ schema: ARTICLE, uuid: ENTRY }),
      writer: useEntityWriter({ schema: ARTICLE, uuid: ENTRY }),
    }))
    await waitFor(() => expect(result.current.read.status).toBe('ready'))
    expect(result.current.read.entity.hydrated.entity.disabled).toBe(true)

    await act(() => result.current.writer.setDraft(false))
    await waitFor(() => expect(result.current.read.entity.hydrated.entity.disabled).toBe(false))
    expect(fetchFn.left()).toBe(0)
  })

  it('holds the refusal as its error', async () => {
    site(WITH_ENGINE, 'no longer a draft, asked by the second account, who may edit it')
    const { result } = renderHook(() => useEntityWriter({ schema: ARTICLE, uuid: ENTRY }))
    await act(() => result.current.setDraft(false).catch(() => {}))
    expect(result.current.status).toBe('error')
    expect(result.current.error.kind).toBe('forbidden')
  })
})
