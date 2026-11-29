/**
 * A HEIF picture's EXIF and XMP, zeroed where they lie: for a HEIC or an AVIF kept in its own format.
 *
 * Both are HEIF, a tree of boxes like an MP4's. Their metadata are items, named in `meta`'s `iinf` (an
 * `Exif` item, and a `mime` item of type `application/rdf+xml` for XMP), whose bytes `iloc` places: in
 * the file (construction method 0, usually in `mdat`) or in `meta`'s own `idat` (method 1). Those bytes
 * are zeroed and nothing else moves. Every size and offset stays, and the picture's properties
 * (`colr`, `irot`, `ispe`…) are untouched, so its colour profile and the turn a decoder applies
 * survive.
 *
 * An item this can't place safely, inside another item (method 2) or in an extent of length 0 ("to
 * the end"), is left as it is rather than guessed at.
 *
 * @module @uniweb/sdk/media/heif
 */
import { bytesOf, latin1, patched, u16be, u32be, u64be } from './bytes.js'
import { boxes, topLevelBoxes } from './boxes.js'

/** A `meta` larger than this is not read: no real picture's comes close. */
const MAX_META = 16 * 1024 * 1024

/** An unsigned field of 0, 2, 4 or 8 bytes, as `iloc` sizes them; NaN for any other size. */
function sized(buf, i, size) {
  if (size === 0) return 0
  if (size === 2) return u16be(buf, i)
  if (size === 4) return u32be(buf, i)
  if (size === 8) return u64be(buf, i)
  return NaN
}

/** The ids of the EXIF and XMP items `iinf` names. */
function privateItems(buf, iinf) {
  const ids = new Set()
  const version = buf[iinf.start + iinf.header]
  const first = iinf.start + iinf.header + 4 + (version === 0 ? 2 : 4)
  for (const infe of boxes(buf, first, iinf.end)) {
    if (infe.type !== 'infe') continue
    const v = buf[infe.start + infe.header]
    if (v < 2) continue // an item is typed from version 2
    let p = infe.start + infe.header + 4
    const id = v === 2 ? u16be(buf, p) : u32be(buf, p)
    p += (v === 2 ? 2 : 4) + 2 // its id, then its protection index
    const type = latin1(buf, p, 4)
    p += 4
    if (type === 'Exif') ids.add(id)
    if (type === 'mime') {
      // The item's name comes first, then its content type, each ending in a zero.
      let name = p
      while (name < infe.end && buf[name] !== 0) name++
      let end = name + 1
      while (end < infe.end && buf[end] !== 0) end++
      if (/xmp|rdf\+xml/i.test(latin1(buf, name + 1, end - name - 1))) ids.add(id)
    }
  }
  return ids
}

/** Where `iloc` places each wanted item's bytes: `[{ method, start, length }]`. */
function itemExtents(buf, iloc, wanted) {
  const out = []
  const version = buf[iloc.start + iloc.header]
  let p = iloc.start + iloc.header + 4
  const offsetSize = buf[p] >> 4
  const lengthSize = buf[p] & 15
  const baseSize = buf[p + 1] >> 4
  const indexSize = version === 1 || version === 2 ? buf[p + 1] & 15 : 0
  p += 2
  const count = version < 2 ? u16be(buf, p) : u32be(buf, p)
  p += version < 2 ? 2 : 4
  for (let n = 0; n < count && p < iloc.end; n++) {
    const id = version < 2 ? u16be(buf, p) : u32be(buf, p)
    p += version < 2 ? 2 : 4
    let method = 0
    if (version === 1 || version === 2) {
      method = u16be(buf, p) & 15
      p += 2
    }
    p += 2 // the data reference index
    const base = sized(buf, p, baseSize)
    p += baseSize
    const extents = u16be(buf, p)
    p += 2
    for (let e = 0; e < extents; e++) {
      p += indexSize
      const offset = sized(buf, p, offsetSize)
      p += offsetSize
      const length = sized(buf, p, lengthSize)
      p += lengthSize
      if (!Number.isFinite(base + offset + length)) return out // a field size `iloc` can't have
      if (wanted.has(id)) out.push({ method, start: base + offset, length })
    }
  }
  return out
}

/**
 * Where a HEIF file's EXIF and XMP bytes lie, as offsets in the file.
 *
 * @param {Uint8Array} meta - its `meta` box, read whole
 * @param {number} at - where that box starts in the file
 * @returns {Array<{ start: number, length: number }>}
 */
function privatePlaces(meta, at) {
  const root = boxes(meta, 0, meta.length)[0]
  if (!root || root.type !== 'meta') return []
  const children = boxes(meta, root.start + root.header + 4, root.end) // `meta` is a full box
  const iinf = children.find((b) => b.type === 'iinf')
  const iloc = children.find((b) => b.type === 'iloc')
  const idat = children.find((b) => b.type === 'idat')
  if (!iinf || !iloc) return []
  const wanted = privateItems(meta, iinf)
  if (!wanted.size) return []
  const places = []
  for (const { method, start, length } of itemExtents(meta, iloc, wanted)) {
    if (!(length > 0)) continue
    if (method === 0) places.push({ start, length })
    else if (method === 1 && idat && idat.start + idat.header + start + length <= idat.end) {
      places.push({ start: at + idat.start + idat.header + start, length })
    }
  }
  return places
}

/**
 * A HEIF file's bytes with its EXIF and XMP zeroed.
 *
 * @param {Uint8Array} buf
 * @returns {Uint8Array|null} the same bytes when there is nothing to zero; null when they hold no
 *   `meta` to read
 */
export function zeroHeifItems(buf) {
  const meta = boxes(buf, 0, buf.length).find((b) => b.type === 'meta')
  if (!meta) return null
  const places = privatePlaces(buf.subarray(meta.start, meta.end), meta.start).filter((p) => p.start + p.length <= buf.length)
  if (!places.length) return buf
  const out = buf.slice()
  for (const p of places) out.fill(0, p.start, p.start + p.length)
  return out
}

/**
 * A HEIF file with its EXIF and XMP zeroed, read no further than its `meta`: the picture's own data
 * rides as slices of the file.
 *
 * @param {Blob} file
 * @returns {Promise<Blob>} the same file when there is nothing to zero, or nothing to read
 */
export async function zeroHeifFile(file) {
  const meta = (await topLevelBoxes(file)).find((b) => b.type === 'meta')
  if (!meta || meta.end - meta.start > MAX_META) return file
  const bytes = await bytesOf(file, meta.start, meta.end)
  const places = privatePlaces(bytes, meta.start).filter((p) => p.start + p.length <= file.size)
  if (!places.length) return file
  const patches = []
  let metaTouched = false
  for (const p of places) {
    // Inside `meta` itself, the copy in hand takes the zeros; anywhere else, a patch of its own.
    if (p.start >= meta.start && p.start + p.length <= meta.end) {
      bytes.fill(0, p.start - meta.start, p.start - meta.start + p.length)
      metaTouched = true
    } else patches.push({ start: p.start, bytes: new Uint8Array(p.length) })
  }
  if (metaTouched) patches.push({ start: meta.start, bytes })
  return patched(file, patches)
}
