/**
 * A JPEG without its private data, no pixel re-encoded.
 *
 * A JPEG is a run of marker segments: the picture is its frame, its tables and its entropy-coded
 * scans. What a camera adds lives in APPn and COM segments: EXIF and XMP (APP1), IPTC (APP13), MPF
 * (APP2, and the extra pictures it points at after EOI, each with EXIF of its own) and maker data. So
 * every APPn and COM goes, except the three that change how the picture looks:
 *
 * - APP0 `JFIF` / `JFXX`: pixel density, and the colour model of a plain JFIF
 * - APP2 `ICC_PROFILE`: the colour profile, which a kept file keeps
 * - APP14 `Adobe`: the colour transform of a CMYK or YCCK JPEG
 *
 * What follows EOI goes too: it is MPF's extra pictures (a gain map, a depth map, a preview), each able
 * to carry where it was taken.
 *
 * @module @uniweb/sdk/media/jpeg
 */
import { concat, holds } from './bytes.js'
import { EXIF_ID, orientationIn, orientationOnly, tiffOf } from './exif.js'

const SOI = 0xd8
const EOI = 0xd9
const SOS = 0xda
const APP0 = 0xe0
const APP1 = 0xe1
const APP2 = 0xe2
const APP14 = 0xee
const COM = 0xfe

/** Markers with no length: TEM, RST0–7, SOI and EOI. */
const standalone = (marker) => marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)

/**
 * The segments up to and including EOI, each `{ marker, start, end, payload }`. A scan's segment runs
 * on through its entropy-coded data, to the next marker. A JPEG cut off in its last scan ends there,
 * as a decoder reads it.
 *
 * @returns {Array<{ marker: number, start: number, end: number, payload: number }>|null} null when
 *   the bytes are not a JPEG this can walk
 */
function segments(buf) {
  if (buf[0] !== 0xff || buf[1] !== SOI) return null
  const out = [{ marker: SOI, start: 0, end: 2, payload: 2 }]
  let i = 2
  while (i < buf.length) {
    if (buf[i] !== 0xff) return null
    let m = i
    while (m < buf.length && buf[m] === 0xff) m++ // fill bytes before a marker
    if (m >= buf.length) return null
    const marker = buf[m]
    if (marker === EOI) {
      out.push({ marker, start: i, end: m + 1, payload: m + 1 })
      return out
    }
    if (standalone(marker)) {
      out.push({ marker, start: i, end: m + 1, payload: m + 1 })
      i = m + 1
      continue
    }
    if (m + 2 >= buf.length) return null
    const length = (buf[m + 1] << 8) | buf[m + 2]
    let end = m + 1 + length
    if (length < 2 || end > buf.length) return null
    if (marker === SOS) {
      // The scan's data ends at the first 0xFF followed by neither a stuffed 0x00 nor a restart marker.
      let k = end
      while (k < buf.length) {
        if (buf[k] === 0xff) {
          const next = buf[k + 1]
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { k += 2; continue }
          if (next === 0xff) { k += 1; continue }
          break
        }
        k++
      }
      end = k
    }
    out.push({ marker, start: i, end, payload: m + 3 })
    if (end >= buf.length) return out // a scan cut off before EOI
    i = end
  }
  return out
}

const isJfif = (buf, s) => holds(buf, s.payload, 'JFIF\0') || holds(buf, s.payload, 'JFXX\0')
const isExif = (buf, s) => holds(buf, s.payload, 'Exif\0')

/** Whether a segment stays: the colour profile only while `profile` keeps it. */
function keeps(buf, s, profile) {
  if (s.marker === APP0) return isJfif(buf, s)
  if (s.marker === APP2) return profile && holds(buf, s.payload, 'ICC_PROFILE\0')
  if (s.marker === APP14) return holds(buf, s.payload, 'Adobe')
  if (s.marker >= 0xe0 && s.marker <= 0xef) return false
  return s.marker !== COM
}

/**
 * The orientation a JPEG's EXIF states.
 *
 * @param {Uint8Array} buf
 * @returns {number} 1–8; 1 when it states none
 */
export function jpegOrientation(buf) {
  for (const s of segments(buf) ?? []) {
    if (s.marker === SOS) break
    if (s.marker === APP1 && isExif(buf, s)) return orientationIn(tiffOf(buf.subarray(s.payload, s.end)))
  }
  return 1
}

/** An APP1 segment holding an EXIF block that states only `orientation`. */
function orientationSegment(orientation) {
  const payload = concat([EXIF_ID, orientationOnly(orientation)])
  const length = payload.length + 2
  return concat([Uint8Array.of(0xff, APP1, length >> 8, length & 0xff), payload])
}

/**
 * The JPEG without its private data, its picture byte for byte.
 *
 * @param {Uint8Array} buf
 * @param {{ orientation?: number, profile?: boolean }} [options] - an orientation other than 1 is
 *   written back as an EXIF block that states only it, right after SOI (or after JFIF's APP0).
 *   `profile: false` drops the colour profile too, for a JPEG the canvas made in sRGB, which the rule
 *   sends with none
 * @returns {Uint8Array|null} null when the bytes are not a JPEG this can walk
 */
export function stripJpeg(buf, { orientation = 1, profile = true } = {}) {
  const list = segments(buf)
  if (!list) return null
  const parts = []
  let placed = orientation === 1
  for (const s of list) {
    if (!placed && s.marker !== SOI && !(s.marker === APP0 && isJfif(buf, s))) {
      parts.push(orientationSegment(orientation))
      placed = true
    }
    if (keeps(buf, s, profile)) parts.push(buf.subarray(s.start, s.end))
  }
  return concat(parts)
}
