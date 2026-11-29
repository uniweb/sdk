/**
 * The one EXIF fact a kept picture keeps: its orientation.
 *
 * EXIF is a TIFF structure: a byte order (`II` little-endian, `MM` big-endian), the number 42, the
 * offset of the first directory, and entries of 12 bytes. Orientation is tag `0x0112`, whose value 1–8
 * says how to turn the stored pixels upright. A kept picture loses every other tag (where it was
 * taken, the camera, the lens, the dates) and keeps its orientation as an EXIF block of its own, so a
 * reader that turns by the tag still stands a portrait photo up.
 *
 * @module @uniweb/sdk/media/exif
 */
import { ascii, holds } from './bytes.js'

const ORIENTATION = 0x0112

/** `Exif\0\0`, which JPEG and some writers put before the TIFF structure. */
export const EXIF_ID = ascii('Exif\0\0')

/**
 * The TIFF structure in a block of EXIF, past the `Exif\0\0` some writers put first.
 *
 * @param {Uint8Array} payload
 * @returns {Uint8Array}
 */
export const tiffOf = (payload) => (holds(payload, 0, 'Exif\0\0') ? payload.subarray(6) : payload)

/**
 * The orientation a block of EXIF's first directory states.
 *
 * @param {Uint8Array|null} tiff - its TIFF structure
 * @returns {number} 1–8; 1 when it states none, or doesn't parse
 */
export function orientationIn(tiff) {
  if (!tiff || tiff.length < 8) return 1
  const little = tiff[0] === 0x49 && tiff[1] === 0x49
  if (!little && !(tiff[0] === 0x4d && tiff[1] === 0x4d)) return 1
  const u16 = (i) => (little ? tiff[i] | (tiff[i + 1] << 8) : (tiff[i] << 8) | tiff[i + 1])
  const u32 = (i) => (little ? u16(i) + u16(i + 2) * 65536 : u16(i) * 65536 + u16(i + 2))
  if (u16(2) !== 42) return 1
  const directory = u32(4)
  if (directory + 2 > tiff.length) return 1
  for (let k = 0, count = u16(directory); k < count; k++) {
    const entry = directory + 2 + k * 12
    if (entry + 12 > tiff.length) return 1
    if (u16(entry) !== ORIENTATION) continue
    // A SHORT, as the standard has it, or a LONG, as some writers put it.
    const value = u16(entry + 2) === 4 ? u32(entry + 8) : u16(entry + 8)
    return value >= 1 && value <= 8 ? value : 1
  }
  return 1
}

/**
 * A TIFF structure stating an orientation and nothing else: a header, one entry, no next directory.
 *
 * @param {number} orientation - 2–8 (1 needs no block at all)
 * @returns {Uint8Array} 26 bytes
 */
export function orientationOnly(orientation) {
  const tiff = new Uint8Array(26)
  const view = new DataView(tiff.buffer)
  tiff.set(ascii('MM\0*'), 0)
  view.setUint32(4, 8) // the first directory
  view.setUint16(8, 1) // one entry
  view.setUint16(10, ORIENTATION)
  view.setUint16(12, 3) // a SHORT
  view.setUint32(14, 1) // one value
  view.setUint16(18, orientation)
  return tiff // the next directory, at 22, is 0: there is none
}
