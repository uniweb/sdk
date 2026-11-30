/**
 * A picture as a WebP, made by the browser's own canvas: lossy at the rule's quality, turned upright,
 * its colour managed into sRGB as the canvas draws it, its alpha kept and no profile embedded.
 *
 * Nothing here is assumed of a browser. Where it can't make the WebP faithfully, the answer is null and
 * the file is kept:
 *
 * - a picture this browser doesn't decode;
 * - a canvas whose output the browser alters, as a setting against fingerprinting can: a picture
 *   encoded through one would come out changed;
 * - a picture larger than a WebP can be, or than this browser's canvas holds: a canvas past its limits
 *   draws nothing, so a mark drawn first has to read back, and the picture drawn over it has to cover
 *   it;
 * - a canvas that makes no WebP, which answers with a PNG instead.
 *
 * It turns the picture itself. Browsers differ on which formats they turn by EXIF, so the canvas
 * decodes a copy with no orientation left and draws it turned as the orientation says: the same picture
 * in every browser.
 *
 * @module @uniweb/sdk/media/encode
 */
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

/** The longest side a WebP can have, in pixels: the format's own limit, so a larger picture is kept. */
const WEBP_MAX_SIDE = 16383

function makeCanvas(width, height) {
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

function encode(canvas, type, quality) {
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

const isMark = (context) => Array.from(context.getImageData(0, 0, 1, 1).data).every((value, i) => value === MARK[i])

/**
 * The picture as a WebP, or null where this browser can't make one faithfully.
 *
 * @param {Blob} file - the picture as picked
 * @param {{ format: string, orientation?: number, bytes?: Uint8Array }} options - `orientation`: the
 *   one its EXIF states, which the canvas applies; `bytes`: the file's bytes, from which the decoder's
 *   copy with no orientation is made, needed when `orientation` is not 1
 * @returns {Promise<Uint8Array|null>}
 */
export async function toWebp(file, { format, orientation = 1, bytes } = {}) {
  if (typeof createImageBitmap !== 'function' || !canvasIsFaithful()) return null
  const turn = TURNS[orientation] ? orientation : 1
  if (turn !== 1 && !bytes) return null
  const source = turn === 1 ? file : new Blob([withoutPrivateData(bytes, format, { keepOrientation: false })], { type: file.type })
  const bitmap = await decode(source)
  if (!bitmap) return null
  try {
    const { width, height } = bitmap
    if (!width || !height || width > WEBP_MAX_SIDE || height > WEBP_MAX_SIDE) return null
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
    const blob = await encode(canvas, 'image/webp', UPLOAD_RULE.quality / 100)
    if (!blob || blob.type !== 'image/webp') return null // a canvas that makes no WebP makes a PNG instead
    const encoded = new Uint8Array(await blob.arrayBuffer())
    // Some browsers write the sRGB the canvas drew in as a profile; the rule embeds none.
    return stripWebp(encoded, { profile: false }) ?? encoded
  } catch {
    return null
  } finally {
    bitmap.close?.()
  }
}
