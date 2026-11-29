/**
 * `prepareUpload` where the browser can't convert, which is exactly Node: no `createImageBitmap`, no
 * canvas. So a picture is kept, its private data dropped and its orientation tag kept; a HEIC or TIFF
 * goes up in its own format, `unconverted`; a video is blanked and held to the rule. The keep test,
 * which needs a canvas, is `media-keep-test.test.js`.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { prepareUpload, UPLOAD_NOTE } from '../src/media/index.js'
import { gifFrameCount } from '../src/media/gif.js'
import { jpegOrientation } from '../src/media/jpeg.js'
import { webpInfo } from '../src/media/webp.js'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'media')
const fixture = (name, type, as = name) => new File([readFileSync(join(DIR, name))], as, { type })
const bytes = async (file) => new Uint8Array(await file.arrayBuffer())
const latin1 = (b) => Buffer.from(b).toString('latin1')
const leaks = (b) => ['TestCam', 'Test Lens', '45.4215'].filter((s) => latin1(b).includes(s))

describe('prepareUpload where the browser cannot convert', () => {
  it('⭐ keeps a JPEG in its format, without its private data, its orientation tag kept', async () => {
    const p = await prepareUpload(fixture('photo.jpg', 'image/jpeg'))
    expect(p).toMatchObject({ name: 'photo.jpg', ext: 'jpg', type: 'image/jpeg', format: 'jpeg', prepared: 'kept' })
    expect(p.note).toBeUndefined()
    const out = await bytes(p.file)
    expect(leaks(out)).toEqual([])
    expect(jpegOrientation(out)).toBe(6)
  })

  it('keeps a WebP that needs turning, with only its orientation', async () => {
    const p = await prepareUpload(fixture('photo.webp', 'image/webp'))
    const out = await bytes(p.file)
    expect(leaks(out)).toEqual([])
    expect(webpInfo(out).orientation).toBe(6)
  })

  it('keeps an animated GIF whole', async () => {
    const p = await prepareUpload(fixture('anim.gif', 'image/gif'))
    expect(p.type).toBe('image/gif')
    expect(gifFrameCount(await bytes(p.file))).toBe(3)
  })

  it('uploads a TIFF it cannot decode as it is, and says so', async () => {
    const original = fixture('photo.tiff', '')
    const p = await prepareUpload(original)
    expect(p.file).toBe(original)
    expect(p).toMatchObject({ name: 'photo.tiff', type: 'image/tiff', format: 'tiff', prepared: 'as-is', note: UPLOAD_NOTE.unconverted })
  })

  it('uploads a HEIC it cannot decode as a HEIC without its private data, and says so', async () => {
    const original = fixture('photo.heic', 'image/heic')
    expect(leaks(await bytes(original)).length).toBeGreaterThan(0) // the premise
    const p = await prepareUpload(original)
    expect(p).toMatchObject({ name: 'photo.heic', format: 'heic', prepared: 'kept', note: UPLOAD_NOTE.unconverted })
    expect(p.file.size).toBe(original.size)
    expect(leaks(await bytes(p.file))).toEqual([])
  })

  it('uploads an AVIF as an AVIF without its private data, and says nothing', async () => {
    const original = fixture('photo.avif', 'image/avif')
    expect(leaks(await bytes(original)).length).toBeGreaterThan(0)
    const p = await prepareUpload(original)
    expect(p).toMatchObject({ name: 'photo.avif', type: 'image/avif', prepared: 'kept' })
    expect(p.note).toBeUndefined()
    expect(p.file.size).toBe(original.size)
    expect(leaks(await bytes(p.file))).toEqual([])
  })

  it("⭐ blanks a video's location and camera data, and says how it is outside the rule", async () => {
    const p = await prepareUpload(fixture('clip.mov', 'video/quicktime'))
    expect(p).toMatchObject({ name: 'clip.mov', type: 'video/quicktime', format: 'mov', prepared: 'kept', note: UPLOAD_NOTE.unreduced })
    expect(leaks(await bytes(p.file))).toEqual([])
    // 64×48 puts the rule's ceiling at about 7 kbps, and the clip is about 24 kbps.
    expect(p.video).toMatchObject({ codec: 'avc1', width: 64, height: 48, outside: ['bitrate'] })
  })

  it('keeps a picture other software fetches in its format, without its private data (keepFormat)', async () => {
    const p = await prepareUpload(fixture('upright.jpg', 'image/jpeg'), { keepFormat: true })
    expect(p.type).toBe('image/jpeg')
    expect(leaks(await bytes(p.file))).toEqual([])
  })

  it('names a file by what its bytes are: a PNG named photo.jpg goes up as a PNG', async () => {
    const p = await prepareUpload(fixture('photo.png', 'image/jpeg', 'photo.jpg'))
    expect(p).toMatchObject({ name: 'photo.png', ext: 'png', type: 'image/png', format: 'png' })
    expect(leaks(await bytes(p.file))).toEqual([])
  })

  it("⭐ keeps the member's own name as written, in any script and at any length: only its extension follows what goes up", async () => {
    const decomposed = 'Résumé 2026'
    const long = 'a'.repeat(200)
    for (const [as, name] of [
      ['写真 2026.jpg', '写真 2026.jpg'],
      ['صورة (1).JPG', 'صورة (1).jpg'],
      [`${decomposed}.jpg`, `${decomposed}.jpg`],
      [`${long}.jpg`, `${long}.jpg`],
      ['Résumé.photo.jpeg', 'Résumé.photo.jpg'], // the extension is what goes up, in its usual spelling
    ]) {
      const p = await prepareUpload(fixture('photo.jpg', 'image/jpeg', as))
      expect(p.name).toBe(name)
      expect(p.file.name).toBe(name)
    }
    // A misnamed file keeps its own name, under the extension of what it is.
    expect((await prepareUpload(fixture('photo.png', 'image/jpeg', '写真.jpg'))).name).toBe('写真.png')
    // CONTROL — a file with no name of its own gets one.
    const nameless = new Blob([readFileSync(join(DIR, 'photo.jpg'))], { type: 'image/jpeg' })
    expect((await prepareUpload(nameless)).name).toBe('file.jpg')
  })

  it('leaves anything else alone: the same file', async () => {
    const pdf = new File([new TextEncoder().encode('%PDF-1.7\n')], 'a.pdf', { type: 'application/pdf' })
    const p = await prepareUpload(pdf)
    expect(p.file).toBe(pdf)
    expect(p).toMatchObject({ name: 'a.pdf', ext: 'pdf', type: 'application/pdf', format: null, prepared: 'as-is' })
    const alike = { name: 'x.png', type: 'image/png', size: 3, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }
    expect((await prepareUpload(alike)).file).toBe(alike)
  })

  it('⭐ never stops an upload: a file it cannot read goes up as it is', async () => {
    const gone = { name: 'gone.jpg', type: 'image/jpeg', size: 9, slice() { return this }, arrayBuffer: async () => { throw new Error('the file was moved') } }
    const p = await prepareUpload(gone)
    expect(p.file).toBe(gone)
    expect(p.prepared).toBe('as-is')
  })
})
