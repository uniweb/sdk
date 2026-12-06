import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { uploadAttached } from '../src/agent-tools.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const uploads = tape('uploads')
const stepOf = (label) => uploads.steps.find((s) => s.label === label)
const NOTE = stepOf('a note for the files').request.body.uuid
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

/** Files as a member's turn shows them, and as a tool's `run` is given them. */
const dot = Object.freeze({ name: 'dot.png', kind: 'picture', file: new File([PNG], 'dot.png', { type: 'image/png' }) })
const list = Object.freeze({ name: 'list.txt', kind: 'text', file: new File(['Bread, milk and eggs.\n'], 'list.txt', { type: 'text/plain' }) })

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(uploads, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the files a member attached, uploaded where a write names them', () => {
  it('are each uploaded once for the entry, and the address each is served from put in its place', async () => {
    const fetchFn = site('a plan for two files', 'the bytes of dot.png', 'the bytes of list.txt')
    const ops = [
      { kind: 'update', item: 9, data: { title: 'Pictures', image: dot }, language: 'en' },
      { kind: 'create', section: 'gallery', data: { images: [dot, list], caption: { en: 'All of it' } } },
    ]
    const written = await uploadAttached(ops, { entity: NOTE })
    const [png, txt] = stepOf('a plan for two files').response.body.uploads.map((slot) => slot.serve_url)
    expect(written).toEqual([
      { kind: 'update', item: 9, data: { title: 'Pictures', image: png }, language: 'en' },
      { kind: 'create', section: 'gallery', data: { images: [png, txt], caption: { en: 'All of it' } } },
    ])
    expect(fetchFn.calls[0].body).toMatchObject({ entity: NOTE, files: [{ path: 'dot.png' }, { path: 'list.txt' }] })
    expect(fetchFn.calls).toHaveLength(3)
    // What was given is left as it was.
    expect(ops[0].data.image).toBe(dot)
  })

  it("are the member's own for an entry not made yet", async () => {
    const fetchFn = site('a plan for no entry')
    const items = [{ section: 'brief', data: { title: { en: 'Shopping' }, file: list } }]
    const [{ data }] = await uploadAttached(items)
    expect(data.file).toBe(stepOf('a plan for no entry').response.body.uploads[0].serve_url)
    expect(fetchFn.calls[0].body).not.toHaveProperty('entity')
  })

  it('asks nothing where nothing is attached', async () => {
    const fetchFn = site()
    const items = [{ section: 'brief', data: { title: 'Shopping', file: '/files/list.txt' } }]
    expect(await uploadAttached(items, { entity: NOTE })).toBe(items)
    expect(fetchFn.calls).toHaveLength(0)
  })
})
