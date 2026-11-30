// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { readEntity, useEntityWriter, writeItems } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const NAV = '@std/nav'
const recording = tape('create-positions')
const stepIn = (label) => recording.steps.find((s) => s.label === label)
const ENTRY = stepIn('an entry with two items').request.body.uuid
const HOME = stepIn('the entry, read').response.body.hydrated.items.find((item) => item.data.label === 'Home')

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  getClient().session = { status: 'authenticated', viewer: { account: { uuid: 'member' } }, error: null }
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('where a created item lands', () => {
  it('first, after another, or last when no position is named, in the order the entry reads back', async () => {
    const fetchFn = site(
      'the definition in English',
      'an item created first',
      'an item created after another',
      'an item created, no position named',
      'the entry, in its new order',
    )
    await writeItems({ schema: NAV, uuid: ENTRY, ops: { kind: 'create', section: 'items', data: { label: 'News', href: '/news' }, position: 'first' } })
    await writeItems({ schema: NAV, uuid: ENTRY, ops: { kind: 'create', section: 'items', data: { label: 'Blog', href: '/blog' }, position: { after: HOME.id } } })
    await writeItems({ schema: NAV, uuid: ENTRY, ops: { kind: 'create', section: 'items', data: { label: 'Contact', href: '/contact' } } })
    expect(fetchFn.calls.slice(1, 4).map((call) => call.body.position)).toEqual(['first', { after: HOME.id }, undefined])
    const { entity } = await readEntity({ schema: NAV, uuid: ENTRY })
    expect(entity.hydrated.items.map((item) => item.data.label)).toEqual(['News', 'Home', 'Blog', 'Docs', 'Contact'])
  })

  it('refuses a position that is none of them', async () => {
    site('the definition in English')
    await expect(writeItems({ schema: NAV, uuid: ENTRY, ops: { kind: 'create', section: 'items', data: {}, position: 'top' } })).rejects.toMatchObject({
      title: 'Position',
    })
  })

  it("useEntityWriter's create takes a position", async () => {
    const fetchFn = site('the definition in English', 'an item created first')
    const { result } = renderHook(() => useEntityWriter({ schema: NAV, uuid: ENTRY }))
    await act(() => result.current.create({ label: 'News', href: '/news' }, { section: 'items', position: 'first' }))
    expect(fetchFn.calls[1].body).toEqual(stepIn('an item created first').request.body)
  })
})
