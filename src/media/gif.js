/**
 * A GIF without its private data, no frame re-encoded.
 *
 * After its header and colour table a GIF is a run of blocks: image descriptors (a frame each),
 * extensions and a trailer. Private data rides in extensions: comments, and application extensions
 * such as XMP's. Kept are the frames, the graphic-control and plain-text extensions (they change what
 * is drawn), and the application extensions that do: the loop count (`NETSCAPE2.0`, `ANIMEXTS1.0`) and
 * a colour profile (`ICCRGBG1012`).
 *
 * @module @uniweb/sdk/media/gif
 */
import { concat, latin1 } from './bytes.js'

const KEPT_APPLICATIONS = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0', 'ICCRGBG1012'])

const tableSize = (packed) => (packed & 0x80 ? 3 * (1 << ((packed & 7) + 1)) : 0)

/** The GIF's header length and its blocks, or null when the bytes don't parse. */
function walk(buf) {
  if (buf.length < 13 || (latin1(buf, 0, 6) !== 'GIF87a' && latin1(buf, 0, 6) !== 'GIF89a')) return null
  const head = 13 + tableSize(buf[10])
  const blocks = []
  let i = head
  while (i < buf.length) {
    const kind = buf[i]
    if (kind === 0x3b) {
      blocks.push({ kind: 'trailer', start: i, end: i + 1 })
      return { head, blocks }
    }
    if (kind === 0x21) {
      const label = buf[i + 1]
      let j = i + 2
      const identifier = label === 0xff && j < buf.length ? latin1(buf, j + 1, Math.min(buf[j], 11)) : ''
      while (j < buf.length && buf[j] !== 0) j += 1 + buf[j]
      if (j >= buf.length) return null
      blocks.push({ kind: 'extension', label, identifier, start: i, end: j + 1 })
      i = j + 1
      continue
    }
    if (kind === 0x2c) {
      if (i + 10 > buf.length) return null
      let j = i + 10 + tableSize(buf[i + 9]) + 1 // and the LZW minimum code size
      while (j < buf.length && buf[j] !== 0) j += 1 + buf[j]
      if (j >= buf.length) return null
      blocks.push({ kind: 'image', start: i, end: j + 1 })
      i = j + 1
      continue
    }
    return null
  }
  return { head, blocks } // no trailer: as a decoder reads it
}

/**
 * How many frames a GIF holds.
 *
 * @param {Uint8Array} buf
 * @returns {number} 0 when the bytes don't parse
 */
export function gifFrameCount(buf) {
  return (walk(buf)?.blocks ?? []).filter((b) => b.kind === 'image').length
}

function keeps(block) {
  if (block.kind !== 'extension') return true
  if (block.label === 0xf9 || block.label === 0x01) return true // graphic control, plain text
  if (block.label === 0xff) return KEPT_APPLICATIONS.has(block.identifier)
  return false // comments, and extensions this doesn't name
}

/**
 * The GIF without its comments and the application extensions that don't change what is drawn.
 *
 * @param {Uint8Array} buf
 * @returns {Uint8Array|null} null when the bytes don't parse
 */
export function stripGif(buf) {
  const walked = walk(buf)
  if (!walked) return null
  return concat([buf.subarray(0, walked.head), ...walked.blocks.filter(keeps).map((b) => buf.subarray(b.start, b.end))])
}
