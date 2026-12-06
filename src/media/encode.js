/**
 * A picture made again by the browser's own canvas: lossy at the rule's quality, turned upright, its
 * colour managed into sRGB as the canvas draws it, and no profile embedded. It is a WebP, its alpha
 * kept. Where this browser's canvas makes no WebP, which answers with a PNG instead, a JPEG stands in
 * for a caller that allows one, of a picture with no transparency in it, since a JPEG holds no alpha.
 *
 * Nothing here is assumed of a browser. Where it can't make the picture faithfully, the answer is null
 * and the file is kept:
 *
 * - a picture this browser doesn't decode;
 * - a canvas whose output the browser alters, as a setting against fingerprinting can: a picture
 *   encoded through one would come out changed;
 * - a picture larger than its format can be, or than this browser's canvas holds: a canvas past its
 *   limits draws nothing, so a mark drawn first has to read back, and the picture drawn over it has to
 *   cover it;
 * - a canvas that makes no WebP, for a caller that allows no JPEG, or a picture with transparency.
 *
 * It turns the picture itself. Browsers differ on which formats they turn by EXIF, so the canvas
 * decodes a copy with no orientation left and draws it turned as the orientation says: the same picture
 * in every browser.
 *
 * @module @uniweb/sdk/media/encode
 */
import { stripJpeg } from './jpeg.js'
import { withoutPrivateData } from './private-data.js'
import { UPLOAD_RULE } from './rule.js'
import { stripWebp } from './webp.js'

/** For each EXIF orientation, the canvas transform that draws the stored picture upright. */
const TURNS = {
  1: () => [1, 0, 0, 1, 0, 0],
  2: (w) => [-1, 0, 0, 1, w, 0], // mirrored
  3: (w, h) => [-1, 0, 0, -1, w, h], // turned half round
  4: (w, h) => [1, 0, 0, -1, 0, h], // upside down, mirrored
  5: () => [0, 1, 1, 0, 0, 0], // mirrored, a quarter turn
  6: (w, h) => [0, 1, -1, 0, h, 0], // a quarter turn clockwise
  7: (w, h) => [0, -1, -1, 0, h, w], // mirrored, three quarters
  8: (w) => [0, -1, 1, 0, 0, w], // a quarter turn counter-clockwise
}

/** A colour a decoded picture is unlikely to leave in its first pixel: proof that a draw happened. */
const MARK = [3, 1, 4, 255]

/** The longest side each format can have, in pixels: its own limit, so a larger picture is kept. */
const MAX_SIDE = { webp: 16383, jpeg: 65535 }

/** How many rows are read back at a time when looking for transparency, so little is held at once. */
const ROWS_READ = 256

/** A canvas of that size, offscreen where this browser makes one; `null` where it makes none that large. */
export function makeCanvas(width, height) {
  try {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height)
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
  } catch {
    return null // larger than this browser makes one
  }
}

/** What is drawn on a canvas, encoded as `type`, or `null` where this browser refuses. */
export function encode(canvas, type, quality) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type, quality }).catch(() => null)
  return new Promise((done) => canvas.toBlob(done, type, quality))
}

/** The picture decoded, its colour managed; a HEIF picture's own turn is applied by its decoder. */
async function decode(blob) {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image', colorSpaceConversion: 'default' })
  } catch {
    try {
      return await createImageBitmap(blob)
    } catch {
      return null // not a picture this browser decodes
    }
  }
}

/**
 * Whether what this browser's canvas gives back is what was drawn. A browser that guards against
 * fingerprinting can add noise to a canvas's output, and a picture encoded through one would come out
 * altered. A small pattern, drawn and read back exactly.
 */
function canvasIsFaithful() {
  try {
    const canvas = makeCanvas(4, 4)
    const context = canvas?.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true })
    if (!context) return false
    const pattern = new Uint8ClampedArray(4 * 4 * 4)
    for (let i = 0; i < pattern.length; i += 4) {
      pattern[i] = (i * 37) & 255
      pattern[i + 1] = (i * 91) & 255
      pattern[i + 2] = (i * 53) & 255
      pattern[i + 3] = 255
    }
    context.putImageData(new ImageData(pattern, 4, 4), 0, 0)
    const back = context.getImageData(0, 0, 4, 4).data
    return back.every((value, i) => value === pattern[i])
  } catch {
    return false
  }
}

/**
 * Whether this browser's canvas makes pictures of a type, asked of one pixel before any picture is
 * decoded: a canvas that makes none answers with a PNG.
 */
async function canvasMakes(type) {
  try {
    const canvas = makeCanvas(1, 1)
    if (!canvas?.getContext('2d')) return false
    return (await encode(canvas, type, 1))?.type === type
  } catch {
    return false
  }
}

/** Whether every pixel drawn is opaque, read back a band of rows at a time. */
function isOpaque(context, width, height) {
  for (let y = 0; y < height; y += ROWS_READ) {
    const { data } = context.getImageData(0, y, width, Math.min(ROWS_READ, height - y))
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false
  }
  return true
}

const isMark = (context) => Array.from(context.getImageData(0, 0, 1, 1).data).every((value, i) => value === MARK[i])

/**
 * The picture made again: a WebP, or where this browser's canvas makes none, a JPEG when the caller
 * allows one and the picture has no transparency. Null where this browser can make neither faithfully.
 *
 * @param {Blob} file - the picture as picked
 * @param {{ format: string, orientation?: number, bytes?: Uint8Array, jpeg?: boolean }} options -
 *   `format`: what its bytes are; `orientation`: the one its EXIF states, which the canvas applies;
 *   `bytes`: the file's bytes, from which the decoder's copy with no orientation is made, needed when
 *   `orientation` is not 1; `jpeg`: whether a JPEG may stand in for a WebP this browser can't make
 * @returns {Promise<{ bytes: Uint8Array, format: 'webp'|'jpeg' }|null>}
 */
export async function encodePicture(file, { format, orientation = 1, bytes, jpeg = false } = {}) {
  if (typeof createImageBitmap !== 'function' || !canvasIsFaithful()) return null
  const made = (await canvasMakes('image/webp')) ? 'webp' : jpeg && (await canvasMakes('image/jpeg')) ? 'jpeg' : null
  if (!made) return null
  const turn = TURNS[orientation] ? orientation : 1
  if (turn !== 1 && !bytes) return null
  const source = turn === 1 ? file : new Blob([withoutPrivateData(bytes, format, { keepOrientation: false })], { type: file.type })
  const bitmap = await decode(source)
  if (!bitmap) return null
  try {
    const { width, height } = bitmap
    if (!width || !height || width > MAX_SIDE[made] || height > MAX_SIDE[made]) return null
    const sideways = turn >= 5
    const canvas = makeCanvas(sideways ? height : width, sideways ? width : height)
    const context = canvas?.getContext('2d', { colorSpace: 'srgb' })
    if (!context) return null
    context.fillStyle = `rgba(${MARK[0]}, ${MARK[1]}, ${MARK[2]}, 1)`
    context.fillRect(0, 0, 1, 1)
    if (!isMark(context)) return null // a canvas past this browser's limits keeps nothing drawn on it
    // The picture's own first pixel replaces the mark, a transparent one included.
    context.globalCompositeOperation = 'copy'
    context.setTransform(...TURNS[turn](width, height))
    context.drawImage(bitmap, 0, 0)
    context.setTransform(1, 0, 0, 1, 0, 0)
    if (isMark(context)) return null // a draw this browser refused leaves the mark standing
    // A JPEG holds no alpha, so a picture with transparency is kept; a JPEG's own pixels have none.
    if (made === 'jpeg' && format !== 'jpeg' && !isOpaque(context, canvas.width, canvas.height)) return null
    const type = `image/${made}`
    const blob = await encode(canvas, type, UPLOAD_RULE.quality / 100)
    if (!blob || blob.type !== type) return null
    const encoded = new Uint8Array(await blob.arrayBuffer())
    // Some browsers write the sRGB the canvas drew in as a profile; the rule embeds none.
    const out = made === 'webp' ? stripWebp(encoded, { profile: false }) : stripJpeg(encoded, { profile: false })
    return { bytes: out ?? encoded, format: made }
  } catch {
    return null
  } finally {
    bitmap.close?.()
  }
}
