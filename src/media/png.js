/**
 * A PNG without its private data, no pixel re-encoded.
 *
 * The chunks kept are named, never the ones dropped: a PNG may carry any chunk of its own (`eXIf`, XMP
 * in `iTXt`, text, a content-credentials manifest…), and where a picture was taken can be in any of
 * them. Kept are the chunks that make the picture (its header, palette, data and transparency), its
 * colour, which a kept file keeps, and an animated PNG's frames.
 *
 * @module @uniweb/sdk/media/png
 */
import { ascii, concat, latin1, u32be } from './bytes.js'
import { orientationIn, orientationOnly, tiffOf } from './exif.js'

const KEPT = new Set([
  'IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'bKGD', 'hIST', 'pHYs', 'sBIT',
  // colour
  'cHRM', 'gAMA', 'iCCP', 'sRGB', 'cICP', 'mDCv', 'cLLi',
  // animation
  'acTL', 'fcTL', 'fdAT',
])

/** Every chunk up to IEND, each `{ type, start, data, end }`, or null when the bytes don't parse. */
function chunks(buf) {
  if (buf.length < 8 || buf[0] !== 0x89 || latin1(buf, 1, 3) !== 'PNG') return null
  const out = []
  let i = 8
  while (i + 12 <= buf.length) {
    const length = u32be(buf, i)
    const type = latin1(buf, i + 4, 4)
    const end = i + 12 + length
    if (end > buf.length) return null
    out.push({ type, start: i, data: i + 8, end })
    if (type === 'IEND') return out
    i = end
  }
  return null
}

/**
 * Whether a PNG is animated: an `acTL` before its first `IDAT`.
 *
 * @param {Uint8Array} buf
 * @returns {boolean}
 */
export function isAnimatedPng(buf) {
  for (const c of chunks(buf) ?? []) {
    if (c.type === 'IDAT') return false
    if (c.type === 'acTL') return true
  }
  return false
}

/**
 * The orientation a PNG's `eXIf` states ahead of its image data. A decoder reads the orientation
 * before it decodes the picture, so an `eXIf` after the image data turns nothing (libvips, for one,
 * ignores it), and its orientation is not kept: keeping it would turn a picture that was drawn
 * upright.
 *
 * @param {Uint8Array} buf
 * @returns {number} 1–8; 1 when it states none ahead of its image data
 */
export function pngOrientation(buf) {
  for (const c of chunks(buf) ?? []) {
    if (c.type === 'IDAT') return 1
    if (c.type === 'eXIf') return orientationIn(tiffOf(buf.subarray(c.data, c.end - 4)))
  }
  return 1
}

// CRC-32 (IEEE), as a PNG chunk carries it.
let crcTable = null
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** A PNG chunk: its length, its type, its data and their CRC. */
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(ascii(type), 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/**
 * The PNG with only the chunks that make the picture, its colour and its animation.
 *
 * @param {Uint8Array} buf
 * @param {{ orientation?: number }} [options] - an orientation other than 1 is written back as an
 *   `eXIf` that states only it, right after the header (an `eXIf` must come before the image data)
 * @returns {Uint8Array|null} null when the bytes don't parse
 */
export function stripPng(buf, { orientation = 1 } = {}) {
  const list = chunks(buf)
  if (!list) return null
  const parts = [buf.subarray(0, 8)]
  for (const c of list) {
    if (!KEPT.has(c.type)) continue
    parts.push(buf.subarray(c.start, c.end))
    if (c.type === 'IHDR' && orientation !== 1) parts.push(chunk('eXIf', orientationOnly(orientation)))
  }
  return concat(parts)
}
