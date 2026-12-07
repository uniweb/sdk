/**
 * A file a member gives the site's agent, made into what the call takes. No React.
 *
 * | the file is | what the agent is sent |
 * |---|---|
 * | a picture | a copy no larger than 1024 pixels on its longest side, upright, as a JPEG, where this browser can make one; the file itself when it is no larger and a JPEG, PNG, GIF or WebP, without its location and camera data |
 * | a PDF | its bytes |
 * | a text in UTF-8, such as Markdown, CSV or JSON | its words, titled with the file's name |
 *
 * What a file is, is read from its bytes, never from its name. Anything else is refused before
 * anything is sent, and so is a picture this browser can't read in a format the agent doesn't take.
 *
 * A conversation names each file once, so the agent can name it to a tool: by its own name, or where
 * an earlier file has that name, by it with a number (`photo (2).jpg`). A PDF and a text carry the
 * name as their title, and a picture comes after a line that gives it (`attachedLine`).
 */
import { AGENT } from './engine.js'
import { UniwebError } from './errors.js'
import { encode, makeCanvas } from './media/encode.js'
import { FORMAT_BYTES, formatOfBytes } from './media/formats.js'
import { withoutPrivateData } from './media/private-data.js'

const { block: BLOCK, source: SOURCE, mediaType: MEDIA } = AGENT

/**
 * The longest side of the copy of a picture the agent is sent, in pixels: enough to read what the
 * picture shows, and small enough to send again with every message after it.
 */
export const PICTURE_SIDE = 1024

/** The quality of the JPEG a copy is made as. */
const COPY_QUALITY = 0.85

/** The pictures the agent takes as they are, by format. */
const TAKEN = { jpeg: MEDIA.jpeg, png: MEDIA.png, gif: MEDIA.gif, webp: MEDIA.webp }

/** The formats `formatOfBytes` reads that are pictures, which a browser may read to make a copy. */
const PICTURES = new Set(['jpeg', 'png', 'gif', 'webp', 'bmp', 'tiff', 'heic', 'avif'])

/** How far into a file a PDF's header may start. */
const PDF_HEADER_WITHIN = 1024

/** A file's own name, or `file` for a `Blob` with none. */
export function fileName(file) {
  return typeof file?.name === 'string' && file.name.trim() ? file.name.trim() : 'file'
}

/** A name no file in `taken` has: the name itself, else it with a number, `photo (2).jpg`. */
export function uniqueName(name, taken) {
  if (!taken.has(name)) return name
  const dot = name.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  let n = 2
  while (taken.has(`${stem} (${n})${ext}`)) n++
  return `${stem} (${n})${ext}`
}

/** The line a picture comes after, which gives the agent its name. */
export function attachedLine(name) {
  return `Attached ${JSON.stringify(name)}:`
}

/** The name an `attachedLine` gives, or `null` for any other text. */
export function attachedName(text) {
  const named = /^Attached (".*"):$/s.exec(typeof text === 'string' ? text : '')
  if (!named) return null
  try {
    return JSON.parse(named[1])
  } catch {
    return null
  }
}

/** The media type a picture's bytes are sent as: its format's, a JPEG's where it is none the agent takes. */
export function pictureType(bytes) {
  return TAKEN[formatOfBytes(bytes.subarray(0, FORMAT_BYTES))] ?? MEDIA.jpeg
}

/**
 * A member's file, as the agent is sent it, and how the conversation shows it.
 *
 * @param {Blob & { name?: string }} file - a `File` the member picked, or any `Blob`
 * @param {string} [name] - the name the conversation gives it, its own by default
 * @returns {Promise<{ block: object, kind: 'picture'|'pdf'|'text', name: string, file: Blob }>}
 * @throws {UniwebError} `invalid` for a file the agent doesn't read, its name in `extensions.file`
 */
export async function attachmentOf(file, name = fileName(file)) {
  if (typeof file?.arrayBuffer !== 'function') throw unreadable(name, 'is not a file')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!bytes.length) throw unreadable(name, 'is empty')
  const format = formatOfBytes(bytes.subarray(0, FORMAT_BYTES))
  if (format && PICTURES.has(format)) {
    const picture = await pictureFor(file, bytes, format)
    if (!picture) throw unreadable(name, 'is a picture this browser can’t read, in a format the agent doesn’t take: send it as a JPEG or PNG')
    return { block: { [BLOCK.type]: BLOCK.image, [BLOCK.source]: base64Source(picture.type, picture.bytes) }, kind: 'picture', name, file }
  }
  if (isPdf(bytes)) {
    return { block: { [BLOCK.type]: BLOCK.document, [BLOCK.source]: base64Source(MEDIA.pdf, bytes), [BLOCK.title]: name }, kind: 'pdf', name, file }
  }
  const text = textOf(bytes)
  if (text !== null) {
    const source = { [SOURCE.type]: SOURCE.text, [SOURCE.mediaType]: MEDIA.text, [SOURCE.data]: text }
    return { block: { [BLOCK.type]: BLOCK.document, [BLOCK.source]: source, [BLOCK.title]: name }, kind: 'text', name, file }
  }
  throw unreadable(name, 'is none of what the agent reads: pictures, PDFs and text')
}

/**
 * The picture the agent is sent: the file itself where it is no larger than `PICTURE_SIDE` and in a
 * format the agent takes; else a copy that size, upright, as a JPEG on white. Where this browser
 * can't read the picture or make a copy, the file itself if the agent takes its format, else `null`.
 * The file itself goes without its location and camera data, as an upload does, its pixels untouched.
 */
async function pictureFor(file, bytes, format) {
  const asItIs = TAKEN[format] ? { type: TAKEN[format], bytes: withoutPrivateData(bytes, format) } : null
  if (typeof createImageBitmap !== 'function') return asItIs
  let bitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return asItIs
  }
  try {
    const { width, height } = bitmap
    if (!width || !height) return asItIs
    if (asItIs && Math.max(width, height) <= PICTURE_SIDE) return asItIs
    const scale = Math.min(1, PICTURE_SIDE / Math.max(width, height))
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    const canvas = makeCanvas(w, h)
    const context = canvas?.getContext('2d')
    if (!context) return asItIs
    // A JPEG holds no transparency: what was transparent is white, as on a page.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, w, h)
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, w, h)
    const blob = await encode(canvas, MEDIA.jpeg, COPY_QUALITY)
    if (!blob || blob.type !== MEDIA.jpeg) return asItIs
    return { type: MEDIA.jpeg, bytes: new Uint8Array(await blob.arrayBuffer()) }
  } catch {
    return asItIs
  } finally {
    bitmap.close?.()
  }
}

/** Whether the bytes are a PDF: its header within the first kilobyte. */
export function isPdf(bytes) {
  const head = bytes.subarray(0, PDF_HEADER_WITHIN)
  for (let i = 0; i + 5 <= head.length; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return true
  }
  return false
}

/** The bytes' words, where they are UTF-8 with no NUL in them; else `null`. */
function textOf(bytes) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return text.includes('\u0000') ? null : text
  } catch {
    return null
  }
}

function base64Source(type, bytes) {
  return { [SOURCE.type]: SOURCE.base64, [SOURCE.mediaType]: type, [SOURCE.data]: base64Of(bytes) }
}

function base64Of(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

function unreadable(name, why) {
  return new UniwebError({ title: 'Unreadable File', detail: `${name} ${why}`, kind: 'invalid', extensions: { file: name } })
}
