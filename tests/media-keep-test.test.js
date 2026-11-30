/**
 * The keep test, and the formats it governs, with the browser's canvas stood in for: Node has none, so
 * `encodePicture` answers with a picture of the size each case needs, a WebP, or a JPEG where the
 * canvas stood in for makes no WebP and the caller allows one. What is under test is the decision
 * (which file goes up, under which name and type), and the decision is real; the canvas encode itself
 * runs only in a browser.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { stripWebp } from '../src/media/webp.js'

/** `makes`: what the canvas stood in for makes, `webp` (a JPEG too) or `jpeg` alone. */
const encoder = vi.hoisted(() => ({ ratio: 0.5, makes: 'webp', calls: [] }))

vi.mock('../src/media/encode.js', () => ({
  encodePicture: async (file, { format, orientation = 1, jpeg = false } = {}) => {
    encoder.calls.push({ format, orientation, jpeg })
    const made = encoder.makes === 'webp' ? 'webp' : jpeg ? 'jpeg' : null
    if (encoder.ratio === null || !made) return null
    return { bytes: new Uint8Array(Math.max(1, Math.round(file.size * encoder.ratio))), format: made }
  },
}))

const { prepareUpload, UPLOAD_RULE } = await import('../src/media/index.js')

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'media')
const read = (name) => readFileSync(join(DIR, name))
const fixture = (name, type) => new File([read(name)], name, { type })

/** The smallest header a BMP's bytes are known by, then pixels. */
const bmp = () => {
  const b = new Uint8Array(512)
  b.set([0x42, 0x4d, 0x00, 0x02, 0, 0, 0, 0, 0, 0, 0x36, 0, 0, 0])
  return new File([b], 'scan.bmp', { type: 'image/bmp' })
}

beforeEach(() => {
  encoder.ratio = 0.5
  encoder.makes = 'webp'
  encoder.calls = []
})

describe('the keep test: a WebP replaces the upload only when at least 10% smaller', () => {
  it('is 10%', () => {
    expect(UPLOAD_RULE.keepRatio).toBe(0.9)
  })

  it("holds the rule's numbers and nothing else: a format's own limits stay inside the SDK", () => {
    expect(Object.keys(UPLOAD_RULE).sort()).toEqual(['keepRatio', 'quality', 'videoCeilingAt1080p', 'videoLongestSide'])
  })

  it('converts when the WebP is small enough, named and typed as a WebP', async () => {
    const p = await prepareUpload(fixture('upright.jpg', 'image/jpeg'))
    expect(p).toMatchObject({ name: 'upright.webp', ext: 'webp', type: 'image/webp', format: 'webp', prepared: 'converted' })
    expect(p.file.type).toBe('image/webp')
  })

  it('keeps the upload when the WebP saves less than 10%', async () => {
    encoder.ratio = 0.95
    const p = await prepareUpload(fixture('upright.jpg', 'image/jpeg'))
    expect(p).toMatchObject({ name: 'upright.jpg', type: 'image/jpeg', prepared: 'kept' })
  })

  it('⭐ converts a picture that needs turning whatever the sizes, and asks for the turn', async () => {
    encoder.ratio = 1.2
    const p = await prepareUpload(fixture('photo.jpg', 'image/jpeg'))
    expect(p.type).toBe('image/webp')
    expect(encoder.calls[0]).toEqual({ format: 'jpeg', orientation: 6, jpeg: true })
  })

  it('converts a WebP only when it needs turning', async () => {
    encoder.ratio = 1.2
    expect((await prepareUpload(fixture('photo.webp', 'image/webp'))).prepared).toBe('converted')
    expect(encoder.calls).toEqual([{ format: 'webp', orientation: 6, jpeg: false }])
    const upright = new File([stripWebp(new Uint8Array(read('photo.webp')))], 'upright.webp', { type: 'image/webp' })
    expect((await prepareUpload(upright)).prepared).toBe('kept')
    expect(encoder.calls).toHaveLength(1)
  })

  it('converts a HEIC or TIFF the browser decodes, whatever the sizes', async () => {
    encoder.ratio = 3
    const heic = await prepareUpload(fixture('photo.heic', ''))
    expect(heic).toMatchObject({ name: 'photo.webp', prepared: 'converted' })
    expect(heic.note).toBeUndefined()
    expect((await prepareUpload(fixture('photo.tiff', ''))).type).toBe('image/webp')
  })

  it('converts a BMP only when that makes it smaller', async () => {
    expect((await prepareUpload(bmp())).prepared).toBe('converted')
    encoder.ratio = 0.95
    expect((await prepareUpload(bmp())).prepared).toBe('as-is')
  })

  it('never converts an animation, an AVIF, or a picture that keeps its format', async () => {
    await prepareUpload(fixture('anim.png', 'image/png'))
    await prepareUpload(fixture('anim.gif', 'image/gif'))
    await prepareUpload(fixture('photo.avif', 'image/avif'))
    await prepareUpload(fixture('upright.jpg', 'image/jpeg'), { keepFormat: true })
    await prepareUpload(fixture('photo.heic', 'image/heic'), { keepFormat: true })
    expect(encoder.calls).toEqual([])
  })
})

describe('where the canvas makes no WebP, a JPEG stands in for a JPEG, a HEIC or a TIFF', () => {
  beforeEach(() => {
    encoder.makes = 'jpeg'
  })

  it('⭐ makes a HEIC a JPEG whatever the sizes, named and typed as one, with no note', async () => {
    encoder.ratio = 3
    const p = await prepareUpload(fixture('photo.heic', ''))
    expect(p).toMatchObject({ name: 'photo.jpg', ext: 'jpg', type: 'image/jpeg', format: 'jpeg', prepared: 'converted' })
    expect(p.file.type).toBe('image/jpeg')
    expect(p.note).toBeUndefined()
  })

  it('makes a TIFF a JPEG whatever the sizes', async () => {
    encoder.ratio = 3
    expect(await prepareUpload(fixture('photo.tiff', ''))).toMatchObject({ name: 'photo.jpg', type: 'image/jpeg', prepared: 'converted' })
  })

  it('makes a JPEG a JPEG on the keep test, or whatever the sizes when it needs turning', async () => {
    expect(await prepareUpload(fixture('upright.jpg', 'image/jpeg'))).toMatchObject({ name: 'upright.jpg', type: 'image/jpeg', prepared: 'converted' })
    encoder.ratio = 0.95
    expect((await prepareUpload(fixture('upright.jpg', 'image/jpeg'))).prepared).toBe('kept')
    encoder.ratio = 1.2
    expect((await prepareUpload(fixture('photo.jpg', 'image/jpeg'))).prepared).toBe('converted')
  })

  it('makes no JPEG of a PNG, a GIF, a BMP or a WebP: each is kept as where nothing converts', async () => {
    expect((await prepareUpload(fixture('photo.png', 'image/png'))).prepared).toBe('kept')
    expect((await prepareUpload(fixture('still.gif', 'image/gif'))).prepared).toBe('kept')
    expect((await prepareUpload(bmp())).prepared).toBe('as-is')
    expect(await prepareUpload(fixture('photo.webp', 'image/webp'))).toMatchObject({ type: 'image/webp', prepared: 'kept' })
    expect(encoder.calls.map((c) => [c.format, c.jpeg])).toEqual([['png', false], ['gif', false], ['bmp', false], ['webp', false]])
  })

  it('keeps a HEIC or TIFF that becomes neither, and says so', async () => {
    encoder.ratio = null
    expect(await prepareUpload(fixture('photo.heic', ''))).toMatchObject({ type: 'image/heic', note: 'unconverted' })
    expect(await prepareUpload(fixture('photo.tiff', ''))).toMatchObject({ type: 'image/tiff', note: 'unconverted' })
  })
})
