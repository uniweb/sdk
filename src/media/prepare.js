/**
 * A file a member picked, made ready to upload under the rule for uploaded media, in the browser, with
 * what a browser has: a canvas to make a WebP, or a JPEG where it makes no WebP, and the format modules
 * to drop a kept file's location and camera data without re-encoding it.
 *
 * What happens to a file, by what its bytes say it is, never by its name:
 *
 * | it is | what goes up |
 * |---|---|
 * | JPEG, PNG, GIF, BMP | a WebP at quality 85, when that is at least 10% smaller or the picture needs turning; else the file, without its private data |
 * | WebP | the file, without its private data, made again only when its EXIF says to turn it |
 * | TIFF | a WebP where this browser decodes one, whatever the sizes; else the file as it is, `unconverted` |
 * | HEIC | a WebP where this browser decodes one, whatever the sizes; else the HEIC with its EXIF and XMP zeroed, `unconverted` |
 * | AVIF | the file, with its EXIF and XMP zeroed |
 * | an animated PNG, GIF or WebP | the file, without its private data: a canvas encodes one frame |
 * | MP4, QuickTime | the file, its location and camera data blanked; `unreduced` when it is outside the rule |
 * | anything else (SVG, ICO, WebM, a PDF…) | the file as it is |
 *
 * Where this browser's canvas makes no WebP, a JPEG at the same quality stands in for one, on the same
 * terms, for a JPEG, a HEIC or a TIFF with no transparency in it. Any other picture is kept: a JPEG
 * holds no alpha, and the rule's quality was measured on graphics only as a WebP.
 *
 * A picture the rule makes is turned upright as the EXIF says, its colour managed into sRGB, and no
 * profile embedded; a WebP keeps its alpha. A picture this browser can't convert faithfully is kept, its
 * orientation tag kept. Nothing here scales a picture: a prepared upload is the only copy kept. And
 * preparing never stops an upload: a file this can't read goes up as it is.
 *
 * @module @uniweb/sdk/media/prepare
 */
import { bytesOf } from './bytes.js'
import { encodePicture } from './encode.js'
import { FORMAT_BYTES, formatOfBytes } from './formats.js'
import { zeroHeifFile } from './heif.js'
import { isAnimated, orientationOf, withoutPrivateData } from './private-data.js'
import { UPLOAD_RULE } from './rule.js'
import { blankVideoMetadata, outsideRule } from './video.js'

export { UPLOAD_RULE } from './rule.js'

/**
 * Why a file went up other than as the rule would make it, for the page to tell the member:
 * - `unconverted`: a TIFF or HEIC this browser could not convert, uploaded in its own format, which
 *   not every browser draws; a page's picture needs it exported as a JPEG.
 * - `unreduced`: a video outside the rule, uploaded as it was made, since a browser encodes no video;
 *   its `video.outside` says how.
 */
export const UPLOAD_NOTE = Object.freeze({ unconverted: 'unconverted', unreduced: 'unreduced' })

/** The extensions each format goes up under, its own first. */
const EXTENSIONS = {
  jpeg: ['jpg', 'jpeg', 'jpe', 'jfif'],
  png: ['png', 'apng'],
  gif: ['gif'],
  webp: ['webp'],
  bmp: ['bmp'],
  tiff: ['tif', 'tiff'],
  heic: ['heic', 'heif'],
  avif: ['avif'],
  mp4: ['mp4', 'm4v'],
  mov: ['mov', 'qt'],
  webm: ['webm'],
}

const TYPES = {
  jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', tiff: 'image/tiff',
  heic: 'image/heic', avif: 'image/avif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
}

/** The types of a few files the rule leaves alone, by extension, for a file that states none. */
const OTHER_TYPES = { svg: 'image/svg+xml', ico: 'image/x-icon', pdf: 'application/pdf' }

const EXT_OF_TYPE = {
  ...Object.fromEntries(Object.entries(TYPES).map(([format, type]) => [type, EXTENSIONS[format][0]])),
  ...Object.fromEntries(Object.entries(OTHER_TYPES).map(([ext, type]) => [type, ext])),
}

/** A file's extension, from its name, else from its type. */
function ownExt(file) {
  const fromName = /\.([a-z0-9]+)$/i.exec(file?.name || '')?.[1]?.toLowerCase()
  return fromName || EXT_OF_TYPE[file?.type] || 'bin'
}

/** The extension a file of a format goes up under: its own where that names its format, else the format's. */
function extFor(file, format) {
  const own = ownExt(file)
  if (!format) return own
  if (!EXTENSIONS[format].includes(own)) return EXTENSIONS[format][0]
  return own === 'jpeg' ? 'jpg' : own
}

/**
 * The name a file goes up under: the member's own, as they wrote it, with the extension of what goes
 * up, since the engine takes a file's extension from its name and serves the file under it
 * (`photo.jpg` made a WebP goes up as `photo.webp`). The engine stores and serves a file by its hash,
 * never by its name, and takes a name in any script and of any length. A file with no name of its
 * own is `file`.
 */
function nameOf(file, ext) {
  const stem = String(file?.name || '').replace(/\.[^.]*$/, '')
  return `${stem || 'file'}.${ext}`
}

/** What a file goes up as: `sent`, the file itself or bytes the rule made, and what to send it as. */
function prepared(file, sent, format, how, extras = {}) {
  const ext = format ? extFor(file, format) : ownExt(file)
  const type = format ? TYPES[format] : file?.type || OTHER_TYPES[ext] || 'application/octet-stream'
  const name = nameOf(file, ext)
  const out = sent === file ? file : new File([sent], name, { type, lastModified: file?.lastModified ?? Date.now() })
  return { file: out, name, ext, type, format, prepared: how, ...extras }
}

/**
 * Prepare a file for upload under the rule: what `uploadFiles` does to each file before it plans and
 * sends it, for a page or an app that sends files its own way.
 *
 * ```js
 * const { file, name, type, prepared, note } = await prepareUpload(picked)
 * ```
 *
 * @param {Blob|File} file
 * @param {{ keepFormat?: boolean }} [options] - `keepFormat`: a picture other software fetches by its
 *   address (a favicon, a social image), which keeps its format and only loses its private data
 * @returns {Promise<{ file: Blob, name: string, ext: string, type: string, format: string|null,
 *   prepared: 'converted'|'kept'|'as-is', note?: 'unconverted'|'unreduced', video?: { codec: string,
 *   width: number, height: number, seconds: number, bitsPerSecond: number,
 *   outside: Array<'codec'|'size'|'bitrate'> } }>} `file` is what to send, the file itself when it goes
 *   up as it is, and `name`, `ext` and `type` what to send it as. `format` is what its bytes are, null
 *   for a format the rule leaves alone. `prepared`: `converted`, a picture the rule made again, a WebP
 *   or, where this browser's canvas makes none, a JPEG, as `format`, `ext` and `type` say; `kept`, the
 *   file in its own format without its private data; `as-is`, the file unchanged. `note` says why a file
 *   went up other than as the rule would make it, and `video` holds a video's facts and how it is
 *   outside the rule.
 */
export async function prepareUpload(file, { keepFormat = false } = {}) {
  let format = null
  try {
    format = formatOfBytes(await bytesOf(file, 0, FORMAT_BYTES))
    if (format === 'mp4' || format === 'mov') return await prepareVideo(file, format)
    if (format && format !== 'webm') return await preparePicture(file, format, keepFormat)
  } catch {
    // A file this can't read goes up as it is.
  }
  const unconverted = format === 'heic' || format === 'tiff' ? { note: UPLOAD_NOTE.unconverted } : {}
  return prepared(file, file, format, 'as-is', unconverted)
}

async function preparePicture(file, format, keepFormat) {
  const unconverted = format === 'heic' || format === 'tiff' ? { note: UPLOAD_NOTE.unconverted } : {}
  if (format === 'heic' || format === 'avif') {
    // Few browsers draw a HEIC, so one this browser decodes is made again whatever the sizes. An AVIF
    // is drawn everywhere already, and its turn is a property of the picture, not a tag.
    const made = format === 'heic' && !keepFormat ? await encodePicture(file, { format, jpeg: true }) : null
    if (made) return prepared(file, made.bytes, made.format, 'converted')
    const zeroed = await zeroHeifFile(file)
    return prepared(file, zeroed, format, zeroed === file ? 'as-is' : 'kept', unconverted)
  }
  if (format === 'tiff' || format === 'bmp') {
    // Few browsers draw a TIFF, so one this browser decodes is made again whatever the sizes; a BMP
    // only as a WebP that makes it smaller. Kept, either goes up as it is: a BMP holds no metadata.
    const made = keepFormat ? null : await encodePicture(file, { format, jpeg: format === 'tiff' })
    if (made && (format === 'tiff' || made.bytes.length <= file.size * UPLOAD_RULE.keepRatio)) return prepared(file, made.bytes, made.format, 'converted')
    return prepared(file, file, format, 'as-is', unconverted)
  }
  const bytes = await bytesOf(file)
  const kept = () => {
    const out = withoutPrivateData(bytes, format)
    return out === bytes ? prepared(file, file, format, 'as-is') : prepared(file, out, format, 'kept')
  }
  // A picture other software fetches keeps its format; an animation would lose its frames on a canvas.
  if (keepFormat || isAnimated(bytes, format)) return kept()
  const orientation = orientationOf(bytes, format)
  // A WebP is drawn everywhere as it is: only one its EXIF says to turn is made again.
  if (format === 'webp' && orientation === 1) return kept()
  const made = await encodePicture(file, { format, orientation, bytes, jpeg: format === 'jpeg' })
  // A picture that needs turning is converted whatever the sizes, so none stands up only on a tag.
  if (made && (orientation !== 1 || made.bytes.length <= bytes.length * UPLOAD_RULE.keepRatio)) return prepared(file, made.bytes, made.format, 'converted')
  return kept()
}

async function prepareVideo(file, format) {
  const { file: blanked, video } = await blankVideoMetadata(file)
  const outside = outsideRule(video)
  return prepared(file, blanked, format, blanked === file ? 'as-is' : 'kept', {
    ...(outside.length ? { note: UPLOAD_NOTE.unreduced } : {}),
    ...(video ? { video: { ...video, outside } } : {}),
  })
}
