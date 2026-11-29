/**
 * What a file is, read from its first bytes.
 *
 * Never from its name or its type: a browser fills a file's `type` from its name, so a `photo.jpg`
 * that is really a HEIC (a phone's export renamed, a messaging app's save) would be prepared as the
 * wrong thing. The bytes are the only witness.
 *
 * @module @uniweb/sdk/media/formats
 */
import { bytesOf, holds, u32be } from './bytes.js'

/** How many leading bytes tell every format here apart. */
export const FORMAT_BYTES = 64

const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'])
const AVIF_BRANDS = new Set(['avif', 'avis'])

/** The brands of an ISO base media file's `ftyp` box: the major one, then the compatible ones. */
function brandsOf(head) {
  const size = u32be(head, 0)
  const end = Math.min(size > 0 ? size : head.length, head.length)
  const brands = []
  if (head.length >= 12) brands.push(String.fromCharCode(head[8], head[9], head[10], head[11]))
  for (let i = 16; i + 4 <= end; i += 4) brands.push(String.fromCharCode(head[i], head[i + 1], head[i + 2], head[i + 3]))
  return brands
}

/**
 * The format a file's leading bytes hold.
 *
 * @param {Uint8Array} head - the file's first bytes (`FORMAT_BYTES` of them are enough)
 * @returns {'jpeg'|'png'|'gif'|'webp'|'bmp'|'tiff'|'heic'|'avif'|'mp4'|'mov'|'webm'|null} null for
 *   anything else: an SVG, an ICO, a PDF, a font…
 */
export function formatOfBytes(head) {
  if (!head || head.length < 4) return null
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg'
  if (head[0] === 0x89 && holds(head, 1, 'PNG\r\n\x1a\n')) return 'png'
  if (holds(head, 0, 'GIF87a') || holds(head, 0, 'GIF89a')) return 'gif'
  if (holds(head, 0, 'RIFF') && holds(head, 8, 'WEBP')) return 'webp'
  if (holds(head, 0, 'II') && head[2] === 42 && head[3] === 0) return 'tiff'
  if (holds(head, 0, 'MM') && head[2] === 0 && head[3] === 42) return 'tiff'
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'webm'
  if (holds(head, 4, 'ftyp')) {
    const brands = brandsOf(head)
    // An AVIF names `mif1` too, so it is asked about first.
    if (brands.some((b) => AVIF_BRANDS.has(b))) return 'avif'
    if (brands.some((b) => HEIF_BRANDS.has(b))) return 'heic'
    return brands[0] === 'qt  ' ? 'mov' : 'mp4'
  }
  // Two letters are a weak signature; the four reserved bytes after the size make it a BMP.
  if (holds(head, 0, 'BM') && head.length >= 10 && head[6] === 0 && head[7] === 0 && head[8] === 0 && head[9] === 0) return 'bmp'
  return null
}

/**
 * A file's format, from its first bytes rather than its name or type: what `prepareUpload` goes by,
 * and a way to tell whether a file a member picked or dropped is a picture or a video at all.
 *
 * ```js
 * const format = await formatOf(file) // 'jpeg', 'heic', 'mp4'… or null
 * ```
 *
 * @param {Blob|Uint8Array} file - a file, or its bytes
 * @returns {Promise<'jpeg'|'png'|'gif'|'webp'|'bmp'|'tiff'|'heic'|'avif'|'mp4'|'mov'|'webm'|null>}
 *   null for any other format, and for a file that can't be read
 */
export async function formatOf(file) {
  if (file instanceof Uint8Array) return formatOfBytes(file.subarray(0, FORMAT_BYTES))
  try {
    return formatOfBytes(await bytesOf(file, 0, FORMAT_BYTES))
  } catch {
    return null
  }
}
