import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { ASSETS } from '../src/engine.js'
import { uploadFiles } from '../src/index.js'
import { namesAsSent } from '../src/uploads.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const uploads = tape('uploads')
const stepOf = (label) => uploads.steps.find((s) => s.label === label)
const NOTE = stepOf('a note for the files').request.body.uuid
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const files = () => [new File([PNG], 'dot.png', { type: 'image/png' }), new File(['Bread, milk and eggs.\n'], 'list.txt', { type: 'text/plain' })]

function site(content, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(content)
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

describe("a member's upload", () => {
  it('plans the files, sends each where the plan says, and answers where each is served', async () => {
    const fetchFn = site(WITH_ENGINE, 'a plan for two files', 'the bytes of dot.png', 'the bytes of list.txt')
    const [picture, list] = await uploadFiles(files(), { entity: NOTE })
    const plan = stepOf('a plan for two files').response.body.uploads
    expect(picture).toMatchObject({ url: plan[0].serve_url, assetId: plan[0].id, assetExt: 'png', name: 'dot.png', type: 'image/png' })
    expect(list).toMatchObject({ url: plan[1].serve_url, assetExt: 'txt', prepared: 'as-is' })

    const [asked, png] = fetchFn.calls
    expect(asked.body).toMatchObject({ entity: NOTE, files: [{ path: 'dot.png', size: picture.size, content_type: 'image/png' }, { path: 'list.txt' }] })
    expect(asked.body.files[0].sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(png).toMatchObject({ method: 'PUT', headers: { 'content-type': 'image/png', 'x-uniweb-csrf': '1' } })
    // The prepared file itself is sent, which the replay reads as its text.
    expect(png.body).toContain('PNG')
    expect(fetchFn.calls[2].body).toBe('Bread, milk and eggs.\n')
  })

  it("⭐ plans each file under the member's own name, as written", async () => {
    const fetchFn = site(WITH_ENGINE, 'a plan for two files', 'the bytes of dot.png', 'the bytes of list.txt')
    const named = [new File([PNG], '写真 2026.png', { type: 'image/png' }), new File(['Bread, milk and eggs.\n'], 'list.txt', { type: 'text/plain' })]
    const [picture] = await uploadFiles(named, { entity: NOTE })
    expect(fetchFn.calls[0].body.files.map((f) => f.path)).toEqual(['写真 2026.png', 'list.txt'])
    expect(picture).toMatchObject({ name: '写真 2026.png', assetExt: 'png' })
  })

  it('the engine answers each file by its name as sent, in any script, decomposed or long, and takes its extension from it', () => {
    const [step] = tape('upload-names').steps
    const sent = step.request.body.files
    const answered = step.response.body.uploads
    expect(answered.map((u) => u.path)).toEqual(sent.map((f) => f.path))
    for (const [i, u] of answered.entries()) expect(u.ext).toBe(sent[i].path.split('.').pop())
    // The premise: two names that read alike, one composed and one decomposed, each answered as it was sent.
    expect(sent[3].path).not.toBe(sent[1].path)
    expect(sent[3].path.normalize('NFC')).toBe(sent[1].path)
    expect(new TextEncoder().encode(sent[4].path).length).toBe(253)
  })

  it('sends nothing the engine already holds', async () => {
    const fetchFn = site(WITH_ENGINE, 'the same plan again')
    const answered = await uploadFiles(files(), { entity: NOTE })
    expect(answered).toHaveLength(2)
    expect(fetchFn.calls).toHaveLength(1)
  })

  it('refuses on a site with no engine, and takes no entry that is no uuid', async () => {
    site(WITHOUT_ENGINE)
    await expect(uploadFiles(files())).rejects.toMatchObject({ kind: 'disabled' })
    site(WITH_ENGINE)
    await expect(uploadFiles(files(), { entity: 'course-1' })).rejects.toMatchObject({ kind: 'invalid' })
    expect(await uploadFiles([])).toEqual([])
  })
})

describe('a file kept as the site’s agent was sent it', () => {
  const kept = tape('kept-types')
  const slots = kept.steps.find((s) => s.label === 'files of each kind planned for it').response.body.uploads
  const typed = (path) => slots.find((slot) => slot.path === path).headers['content-type']

  it('is planned under its name with the extension of the type it was sent as, one no other has', () => {
    const files = [
      { name: 'notes.md', type: 'text/plain' },
      { name: 'notes.csv', type: 'text/plain' },
      { name: 'photo.heic', type: 'image/jpeg' },
      { name: 'scan.PDF', type: 'application/pdf' },
      { name: 'square.png', type: 'image/png' },
      { name: 'file', type: 'text/plain' },
      { name: '.notes', type: 'text/plain' },
    ]
    expect(namesAsSent(files)).toEqual(['notes.txt', 'notes (2).txt', 'photo.jpg', 'scan.pdf', 'square.png', 'file.txt', '.notes.txt'])
  })

  it('takes an extension the engine types as the type it was sent as', () => {
    for (const [type, ext] of Object.entries(ASSETS.extension)) expect(typed(`${type.startsWith('image/') ? 'square' : 'notes'}.${ext}`)).toBe(type)
  })

  it('would be typed otherwise under the name a member gave it, and refused with none', () => {
    expect([typed('notes.md'), typed('notes.json'), typed('photo.heic')]).toEqual(['application/octet-stream', 'application/json', 'application/octet-stream'])
    const refused = kept.steps.find((s) => s.label === 'its first exchange, naming the text planned as notes.md').response
    expect(refused).toMatchObject({ status: 400, body: { reason: 'invalid_field', rule: 'mime_type', allowed: ['application/pdf', 'text/*'] } })
    expect(kept.steps.find((s) => s.label === 'a text planned under a name with no extension').response.status).toBe(400)
  })
})
