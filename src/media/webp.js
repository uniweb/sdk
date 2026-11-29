/**
 * A WebP without its private data, no pixel re-encoded.
 *
 * A WebP is a RIFF of chunks. Its extended form opens with `VP8X`, whose flags say which chunks follow:
 * a colour profile (`ICCP`, 0x20), alpha (0x10), `EXIF` (0x08), `XMP ` (0x04) and an animation (0x02).
 * Kept are the chunks that make the picture and its colour; `EXIF` and `XMP ` go, and so does any chunk
 * this doesn't name. The flags are written again to say what remains.
 *
 * @module @uniweb/sdk/media/webp
 */
import { ascii, concat, holds, latin1, u32le } from './bytes.js'
import { EXIF_ID, orientationIn, orientationOnly, tiffOf } from './exif.js'

const KEPT = new Set(['VP8X', 'ICCP', 'ANIM', 'ANMF', 'ALPH', 'VP8 ', 'VP8L'])
const ICC_FLAG = 0x20
const EXIF_FLAG = 0x08
const XMP_FLAG = 0x04
const ANIMATION_FLAG = 0x02

/** Every chunk, each `{ fourcc, start, data, size, end }`, or null when the bytes don't parse. */
function riffChunks(buf) {
  if (buf.length < 12 || latin1(buf, 0, 4) !== 'RIFF' || latin1(buf, 8, 4) !== 'WEBP') return null
  const end = Math.min(buf.length, 8 + u32le(buf, 4))
  const out = []
  let i = 12
  while (i + 8 <= end) {
    const fourcc = latin1(buf, i, 4)
    const size = u32le(buf, i + 4)
    if (i + 8 + size > buf.length) return null
    const next = i + 8 + size + (size & 1) // a chunk is padded to an even length
    out.push({ fourcc, start: i, data: i + 8, size, end: Math.min(next, buf.length) })
    i = next
  }
  return out
}

/**
 * Whether a WebP is animated, and the orientation its EXIF states.
 *
 * @param {Uint8Array} buf
 * @returns {{ animated: boolean, orientation: number }} not animated, and 1, for bytes that don't parse
 */
export function webpInfo(buf) {
  const list = riffChunks(buf)
  if (!list) return { animated: false, orientation: 1 }
  const vp8x = list.find((c) => c.fourcc === 'VP8X')
  const animated = Boolean(vp8x && buf[vp8x.data] & ANIMATION_FLAG) || list.some((c) => c.fourcc === 'ANIM')
  const exif = list.find((c) => c.fourcc === 'EXIF')
  const orientation = exif ? orientationIn(tiffOf(buf.subarray(exif.data, exif.data + exif.size))) : 1
  return { animated, orientation }
}

/** Whether a WebP holds a chunk of this type. */
export const hasWebpChunk = (buf, fourcc) => (riffChunks(buf) ?? []).some((c) => c.fourcc === fourcc)

/** A RIFF chunk: its type, its size, its data and the byte that pads it to an even length. */
function riffChunk(fourcc, data) {
  const out = new Uint8Array(8 + data.length + (data.length & 1))
  out.set(ascii(fourcc), 0)
  new DataView(out.buffer).setUint32(4, data.length, true)
  out.set(data, 8)
  return out
}

/**
 * The WebP with only the chunks that make the picture and its colour.
 *
 * @param {Uint8Array} buf
 * @param {{ orientation?: number, profile?: boolean }} [options] - an orientation other than 1 is
 *   written back as an `EXIF` chunk that states only it (only the extended form carries EXIF, and a
 *   WebP with an orientation to keep has that form), with the `Exif\0\0` the file's own EXIF began
 *   with, if it did: writers differ on it, so the form is kept for whatever turned the picture by it.
 *   `profile: false` drops the colour profile too, for a WebP a canvas made in sRGB, never for a kept
 *   upload.
 * @returns {Uint8Array|null} null when the bytes don't parse
 */
export function stripWebp(buf, { orientation = 1, profile = true } = {}) {
  const list = riffChunks(buf)
  if (!list) return null
  const extended = list.some((c) => c.fourcc === 'VP8X')
  const addExif = orientation !== 1 && extended
  const exif = list.find((c) => c.fourcc === 'EXIF')
  const prefixed = Boolean(exif) && holds(buf, exif.data, 'Exif\0\0')
  const dropped = EXIF_FLAG | XMP_FLAG | (profile ? 0 : ICC_FLAG)
  const parts = []
  for (const c of list) {
    if (!KEPT.has(c.fourcc) || (!profile && c.fourcc === 'ICCP')) continue
    if (c.fourcc === 'VP8X') {
      const copy = buf.slice(c.start, c.end)
      copy[8] = (copy[8] & ~dropped) | (addExif ? EXIF_FLAG : 0)
      parts.push(copy)
      continue
    }
    parts.push(buf.subarray(c.start, c.end))
  }
  // Metadata chunks follow the image data.
  if (addExif) parts.push(riffChunk('EXIF', prefixed ? concat([EXIF_ID, orientationOnly(orientation)]) : orientationOnly(orientation)))
  const body = concat(parts)
  const out = new Uint8Array(12 + body.length)
  out.set(ascii('RIFF'), 0)
  new DataView(out.buffer).setUint32(4, 4 + body.length, true)
  out.set(ascii('WEBP'), 8)
  out.set(body, 12)
  return out
}
