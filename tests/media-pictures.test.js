/**
 * What a kept picture loses, and what it keeps, against real files written by software this package
 * doesn't own, so the bytes are a camera's kind of bytes and not this suite's beliefs about them
 * (`fixtures/media/`):
 *
 * - photo.jpg, upright.jpg, photo.png, photo.heic, photo.tiff, still.gif: Apple ImageIO
 *   (`make.swift write`), with GPS, make, model, lens and a Display P3 profile; photo.jpg and
 *   photo.heic state orientation 6
 * - photo.avif: photo.heic written again by Apple's AVIF writer (`sips -s format avif`)
 * - photo.webp: `cwebp` from photo.png, then `webpmux -set exif|xmp|icc` with photo.jpg's EXIF, an XMP
 *   packet holding a location, and the P3 profile
 * - anim.png, anim.gif: `ffmpeg -f lavfi -i testsrc`, three frames
 * - clip.mp4, clip.mov: `ffmpeg` H.264 and AAC, with a location in `udta` (mp4) and in QuickTime's
 *   `meta` keys (mov)
 *
 * Readers this package doesn't own agree with what these assert: `make.swift read` (ImageIO) finds no
 * GPS, make or lens in a stripped picture, its profile kept, and orientation 6 where it was kept.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { orientationIn, orientationOnly, tiffOf } from '../src/media/exif.js'
import { gifFrameCount, stripGif } from '../src/media/gif.js'
import { jpegOrientation, stripJpeg } from '../src/media/jpeg.js'
import { isAnimatedPng, pngOrientation, stripPng } from '../src/media/png.js'
import { orientationOf, withoutPrivateData } from '../src/media/private-data.js'
import { stripWebp, webpInfo } from '../src/media/webp.js'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'media')
const read = (name) => new Uint8Array(readFileSync(join(DIR, name)))
const latin1 = (bytes) => Buffer.from(bytes).toString('latin1')

/** The private values the fixtures carry, as they appear in their bytes. */
const PRIVATE = ['TestCam', 'Test Lens', '45.4215', '45,25']
const carriesPrivate = (bytes) => PRIVATE.filter((s) => latin1(bytes).includes(s))

function jpegSegments(b) {
  const out = []
  let i = 2
  while (i < b.length) {
    const marker = b[i + 1]
    if (marker === 0xda || marker === 0xd9) break
    const length = (b[i + 2] << 8) | b[i + 3]
    out.push({ marker, tag: latin1(b.subarray(i + 4, i + 4 + 12)) })
    i += 2 + length
  }
  return out
}

/** From the first frame header to the end: the picture's own bytes, which stripping never touches. */
function jpegImage(b) {
  for (let i = 2; i < b.length; ) {
    const marker = b[i + 1]
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return b.subarray(i)
    i += 2 + ((b[i + 2] << 8) | b[i + 3])
  }
  return null
}

function pngChunks(b) {
  const out = []
  let i = 8
  while (i < b.length) {
    const length = Buffer.from(b).readUInt32BE(i)
    out.push({
      type: latin1(b.subarray(i + 4, i + 8)),
      data: b.subarray(i + 8, i + 8 + length),
      crc: Buffer.from(b).readUInt32BE(i + 8 + length),
      raw: b.subarray(i + 4, i + 8 + length),
    })
    i += 12 + length
  }
  return out
}

function webpChunks(b) {
  const out = []
  let i = 12
  while (i + 8 <= b.length) {
    const size = Buffer.from(b).readUInt32LE(i + 4)
    out.push({ fourcc: latin1(b.subarray(i, i + 4)), data: b.subarray(i + 8, i + 8 + size) })
    i += 8 + size + (size & 1)
  }
  return out
}

/** A WebP made of these chunks, in order. */
function webpOf(chunks) {
  const body = Buffer.concat(
    chunks.map(({ fourcc, data }) => {
      const head = Buffer.alloc(8)
      head.write(fourcc, 0, 'latin1')
      head.writeUInt32LE(data.length, 4)
      return Buffer.concat([head, Buffer.from(data), Buffer.alloc(data.length & 1)])
    }),
  )
  const riff = Buffer.alloc(12)
  riff.write('RIFF', 0, 'latin1')
  riff.writeUInt32LE(body.length + 4, 4)
  riff.write('WEBP', 8, 'latin1')
  return new Uint8Array(Buffer.concat([riff, body]))
}

/** A PNG with one more chunk, put before IEND, its CRC computed. */
function withChunkAtEnd(png, type, data) {
  const iend = png.length - 12
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'latin1'), Buffer.from(data)])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body) >>> 0)
  return new Uint8Array(Buffer.concat([png.subarray(0, iend), length, body, crc, png.subarray(iend)]))
}

describe('JPEG', () => {
  const original = read('photo.jpg')

  it('reads the orientation a camera wrote', () => {
    expect(jpegOrientation(original)).toBe(6)
    expect(jpegOrientation(read('upright.jpg'))).toBe(1)
  })

  it('⭐ loses EXIF, keeps JFIF and the colour profile, and leaves the picture byte for byte', () => {
    expect(carriesPrivate(original)).not.toEqual([]) // the premise
    const out = stripJpeg(original)
    expect(carriesPrivate(out)).toEqual([])
    const segments = jpegSegments(out).filter((s) => s.marker >= 0xe0 && s.marker <= 0xef)
    expect(segments.map((s) => s.tag.slice(0, 4))).toEqual(['JFIF', 'ICC_'])
    expect(jpegImage(out)).toEqual(jpegImage(original))
    expect(jpegOrientation(out)).toBe(1)
  })

  it('keeps an orientation as an EXIF block that states only it', () => {
    const out = stripJpeg(original, { orientation: 6 })
    expect(carriesPrivate(out)).toEqual([])
    expect(jpegOrientation(out)).toBe(6)
    expect(jpegSegments(out).filter((s) => s.marker === 0xe1)).toHaveLength(1)
    expect(jpegImage(out)).toEqual(jpegImage(original))
  })

  it('drops the colour profile too when asked, as for a JPEG the canvas made in sRGB', () => {
    const out = stripJpeg(original, { profile: false })
    expect(carriesPrivate(out)).toEqual([])
    const segments = jpegSegments(out).filter((s) => s.marker >= 0xe0 && s.marker <= 0xef)
    expect(segments.map((s) => s.tag.slice(0, 4))).toEqual(['JFIF'])
    expect(jpegImage(out)).toEqual(jpegImage(original))
  })

  it('drops what follows EOI: a phone appends pictures with EXIF of their own', () => {
    const trailing = new Uint8Array([...original, ...new TextEncoder().encode('TestCam trailing picture')])
    expect(carriesPrivate(stripJpeg(trailing))).toEqual([])
  })

  it('refuses bytes it cannot walk rather than guessing', () => {
    expect(stripJpeg(original.subarray(0, 40))).toBeNull()
  })
})

describe('PNG', () => {
  const original = read('photo.png')

  it('⭐ keeps only the chunks that make the picture and its colour', () => {
    expect(carriesPrivate(original)).not.toEqual([])
    const out = stripPng(original)
    expect(pngChunks(out).map((c) => c.type)).toEqual(['IHDR', 'iCCP', 'cICP', 'IDAT', 'IEND'])
    expect(carriesPrivate(out)).toEqual([])
  })

  it('writes an orientation-only eXIf after the header, with a CRC zlib agrees with', () => {
    const out = stripPng(original, { orientation: 6 })
    const chunks = pngChunks(out)
    expect(chunks.map((c) => c.type).slice(0, 2)).toEqual(['IHDR', 'eXIf'])
    expect(orientationIn(tiffOf(chunks[1].data))).toBe(6)
    for (const c of chunks) expect(c.crc).toBe(crc32(c.raw))
    expect(pngOrientation(out)).toBe(6)
  })

  it('⭐ takes no turn from an eXIf after the image data, which no decoder applies, and drops it', () => {
    const late = withChunkAtEnd(stripPng(original), 'eXIf', orientationOnly(6))
    expect(orientationOf(late, 'png')).toBe(1)
    expect(pngChunks(withoutPrivateData(late, 'png')).map((c) => c.type)).not.toContain('eXIf')
    // CONTROL — the same eXIf ahead of the image data turns the picture, and stays.
    const early = stripPng(original, { orientation: 6 })
    expect(orientationOf(early, 'png')).toBe(6)
    expect(pngChunks(withoutPrivateData(early, 'png')).map((c) => c.type)).toContain('eXIf')
  })

  it('tells an animated PNG apart, and keeps its frames', () => {
    expect(isAnimatedPng(read('anim.png'))).toBe(true)
    expect(isAnimatedPng(original)).toBe(false)
    const types = pngChunks(stripPng(read('anim.png'))).map((c) => c.type)
    expect(types.filter((t) => t === 'fcTL')).toHaveLength(3)
    expect(types).toContain('acTL')
  })
})

describe('WebP', () => {
  const original = read('photo.webp')

  it('reads the EXIF orientation', () => {
    expect(webpInfo(original)).toEqual({ animated: false, orientation: 6 })
  })

  it('⭐ loses EXIF and XMP, keeps the profile and the image, and says so in its flags', () => {
    expect(carriesPrivate(original)).not.toEqual([])
    const out = stripWebp(original)
    expect(carriesPrivate(out)).toEqual([])
    const chunks = webpChunks(out)
    expect(chunks.map((c) => c.fourcc)).toEqual(['VP8X', 'ICCP', 'VP8 '])
    expect(chunks[0].data[0] & 0x2c).toBe(0x20) // ICC on, EXIF and XMP off
    expect(Buffer.from(out).readUInt32LE(4)).toBe(out.length - 8)
    const image = (b) => webpChunks(b).find((c) => c.fourcc === 'VP8 ').data
    expect(image(out)).toEqual(image(original))
  })

  it('drops the profile too, on request: for a WebP a canvas made in sRGB', () => {
    const chunks = webpChunks(stripWebp(original, { profile: false }))
    expect(chunks.map((c) => c.fourcc)).toEqual(['VP8X', 'VP8 '])
    expect(chunks[0].data[0] & 0x2c).toBe(0)
  })

  it('keeps an orientation as an EXIF chunk that states only it', () => {
    const out = stripWebp(original, { orientation: 6 })
    expect(webpInfo(out).orientation).toBe(6)
    expect(webpChunks(out)[0].data[0] & 0x08).toBe(0x08)
    expect(carriesPrivate(out)).toEqual([])
  })

  it("⭐ keeps the orientation in the form the file's EXIF had: writers differ on a leading Exif\\0\\0", () => {
    const chunks = webpChunks(original)
    const raw = tiffOf(chunks.find((c) => c.fourcc === 'EXIF').data)
    const prefixed = Uint8Array.from([...Buffer.from('Exif\0\0', 'latin1'), ...raw])
    for (const [form, data] of [['raw', raw], ['prefixed', prefixed]]) {
      const file = webpOf(chunks.map((c) => (c.fourcc === 'EXIF' ? { fourcc: 'EXIF', data } : c)))
      const kept = webpChunks(withoutPrivateData(file, 'webp')).find((c) => c.fourcc === 'EXIF').data
      expect(latin1(kept).startsWith('Exif\0\0'), form).toBe(form === 'prefixed')
      expect(orientationIn(tiffOf(kept)), form).toBe(6)
    }
  })
})

describe('GIF', () => {
  it('⭐ loses an XMP extension and keeps the frame', () => {
    const original = read('still.gif')
    expect(carriesPrivate(original)).not.toEqual([])
    const out = stripGif(original)
    expect(carriesPrivate(out)).toEqual([])
    expect(gifFrameCount(out)).toBe(1)
  })

  it('loses a comment, wherever it lies', () => {
    const original = read('still.gif')
    const comment = Uint8Array.from([0x21, 0xfe, 12, ...Buffer.from('TestCam here', 'latin1'), 0])
    const head = 13 + (original[10] & 0x80 ? 3 * (1 << ((original[10] & 7) + 1)) : 0)
    const commented = new Uint8Array([...original.subarray(0, head), ...comment, ...original.subarray(head)])
    expect(gifFrameCount(commented)).toBe(1) // the premise: still a GIF a reader walks
    expect(carriesPrivate(stripGif(commented))).toEqual([])
  })

  it("keeps an animation's frames and its loop", () => {
    const original = read('anim.gif')
    expect(gifFrameCount(original)).toBe(3)
    const out = stripGif(original)
    expect(gifFrameCount(out)).toBe(3)
    expect(latin1(out)).toContain('NETSCAPE2.0')
  })
})
