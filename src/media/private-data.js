/**
 * A file kept in its own format, without the location and camera data in it: what a picture kept for
 * upload loses, its pixels untouched, and what is read to decide what to do with it.
 *
 * Each format keeps the parts that draw the picture, named, never a list of what to drop, so data a
 * camera or an editor puts in a part nobody named goes with the rest:
 *
 * - **JPEG** (`./jpeg.js`): every APPn and COM segment goes but JFIF, the colour profile and Adobe's
 *   colour transform, and whatever trails the image (a second picture a phone appends, with EXIF of
 *   its own).
 * - **PNG** (`./png.js`): only the chunks that make the picture, its colour and its animation stay.
 * - **WebP** (`./webp.js`): only the chunks that make the picture and its colour stay, and its flags
 *   say so.
 * - **GIF** (`./gif.js`): comments and application extensions go, but the loop count and a colour
 *   profile.
 * - **HEIC, AVIF** (`./heif.js`): the bytes of its EXIF and XMP items are zeroed where they lie, every
 *   size and offset unchanged, its colour profile and turn untouched.
 * - **MP4, QuickTime** (`./video.js`): every `udta` and `meta` box in `moov` and in each `trak`, and a
 *   top-level XMP box, becomes a `free` box of the same size, zeroed.
 *
 * A picture's orientation, the one tag that turns it, stays, alone. Anything else, or a file that
 * doesn't parse as its format, comes back as it is.
 *
 * @module @uniweb/sdk/media/private-data
 */
import { gifFrameCount, stripGif } from './gif.js'
import { zeroHeifItems } from './heif.js'
import { jpegOrientation, stripJpeg } from './jpeg.js'
import { isAnimatedPng, pngOrientation, stripPng } from './png.js'
import { hasWebpChunk, stripWebp, webpInfo } from './webp.js'

export { blankVideoMetadata } from './video.js'

const FORMATS = { jpg: 'jpeg', jpeg: 'jpeg', jpe: 'jpeg', jfif: 'jpeg', png: 'png', apng: 'png', gif: 'gif', webp: 'webp', heic: 'heic', heif: 'heic', avif: 'avif' }

/** A format's name, from it or from an extension: `jpg`, `.PNG`, `jpeg`… */
const formatName = (format) => FORMATS[String(format || '').toLowerCase().replace(/^\./, '')] ?? null

/**
 * A kept picture without its location and camera data, its pixels untouched.
 *
 * @param {Uint8Array} bytes
 * @param {string} format - `jpeg`, `png`, `gif`, `webp`, `heic` or `avif`, or an extension (`jpg`,
 *   `.PNG`…)
 * @param {{ keepOrientation?: boolean }} [options] - `keepOrientation: false` drops the orientation
 *   too: for a copy a canvas decodes and turns itself, so no browser turns it a second time
 * @returns {Uint8Array} the same bytes for a format this doesn't change, or bytes that don't parse
 */
export function withoutPrivateData(bytes, format, { keepOrientation = true } = {}) {
  switch (formatName(format)) {
    case 'jpeg':
      return stripJpeg(bytes, { orientation: keepOrientation ? jpegOrientation(bytes) : 1 }) ?? bytes
    case 'png':
      return stripPng(bytes, { orientation: keepOrientation ? pngOrientation(bytes) : 1 }) ?? bytes
    case 'webp':
      return stripWebp(bytes, { orientation: keepOrientation ? webpInfo(bytes).orientation : 1 }) ?? bytes
    case 'gif':
      return stripGif(bytes) ?? bytes
    case 'heic':
    case 'avif':
      return zeroHeifItems(bytes) ?? bytes
    default:
      return bytes
  }
}

/**
 * The orientation a picture's EXIF states: what says whether a kept picture would stand up only on
 * its tag. A HEIC's or an AVIF's turn is a property of the picture, which its decoder applies, so it
 * reads as 1 here.
 *
 * @param {Uint8Array} bytes
 * @param {string} format
 * @returns {number} 1–8; 1 when it states none, or the bytes don't parse
 */
export function orientationOf(bytes, format) {
  switch (formatName(format)) {
    case 'jpeg':
      return jpegOrientation(bytes)
    case 'png':
      return pngOrientation(bytes)
    case 'webp':
      return webpInfo(bytes).orientation
    default:
      return 1
  }
}

/**
 * Whether a picture holds more than one frame: an animated PNG (`acTL` before its image data), GIF (a
 * second image) or WebP (its animation flag, or an `ANIM` chunk). A canvas encodes one frame, so such a
 * picture is kept.
 *
 * @param {Uint8Array} bytes
 * @param {string} format
 * @returns {boolean}
 */
export function isAnimated(bytes, format) {
  switch (formatName(format)) {
    case 'png':
      return isAnimatedPng(bytes)
    case 'gif':
      return gifFrameCount(bytes) > 1
    case 'webp':
      return webpInfo(bytes).animated
    default:
      return false
  }
}

/**
 * A WebP a canvas made, without the sRGB profile some browsers write into it: the rule embeds none, and
 * sRGB is what a reader assumes. Only the chunks that make the picture stay.
 *
 * @param {Uint8Array} bytes
 * @returns {Uint8Array} the same bytes when they hold no profile, or don't parse
 */
export function withoutWebpProfile(bytes) {
  if (!hasWebpChunk(bytes, 'ICCP')) return bytes
  return stripWebp(bytes, { profile: false }) ?? bytes
}
