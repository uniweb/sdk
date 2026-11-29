import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { uploadFiles } from '../src/index.js'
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
