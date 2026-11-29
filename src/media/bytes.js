/**
 * Small readers and writers for the bytes the media modules walk, and for a file read in parts.
 *
 * A number read past the end of the bytes reads as zero, never as an error, so a file cut short walks
 * as one that doesn't parse: every walker here moves forward by at least a header each step, so a zero
 * can't hold it in place.
 *
 * @module @uniweb/sdk/media/bytes
 */

const at = (buf, i) => buf[i] ?? 0

/**
 * The bytes of a string of ASCII characters.
 *
 * @param {string} text
 * @returns {Uint8Array}
 */
export const ascii = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0))

/**
 * `length` bytes from `from`, one character each.
 *
 * @param {Uint8Array} buf
 * @param {number} from
 * @param {number} length
 * @returns {string}
 */
export function latin1(buf, from, length) {
  let text = ''
  for (let i = 0; i < length && from + i < buf.length; i++) text += String.fromCharCode(buf[from + i])
  return text
}

/**
 * Whether `buf` holds `text` at `from`.
 *
 * @param {Uint8Array} buf
 * @param {number} from
 * @param {string} text
 * @returns {boolean}
 */
export const holds = (buf, from, text) => latin1(buf, from, text.length) === text

/**
 * An unsigned 16-bit number, big-endian.
 *
 * @param {Uint8Array} buf
 * @param {number} i
 * @returns {number}
 */
export const u16be = (buf, i) => (at(buf, i) << 8) | at(buf, i + 1)

/**
 * An unsigned 32-bit number, big-endian.
 *
 * @param {Uint8Array} buf
 * @param {number} i
 * @returns {number}
 */
export const u32be = (buf, i) => ((at(buf, i) << 24) >>> 0) + (at(buf, i + 1) << 16) + (at(buf, i + 2) << 8) + at(buf, i + 3)

/**
 * An unsigned 32-bit number, little-endian.
 *
 * @param {Uint8Array} buf
 * @param {number} i
 * @returns {number}
 */
export const u32le = (buf, i) => at(buf, i) + (at(buf, i + 1) << 8) + (at(buf, i + 2) << 16) + ((at(buf, i + 3) << 24) >>> 0)

/**
 * An unsigned 64-bit number, big-endian, as a number (exact up to 2^53).
 *
 * @param {Uint8Array} buf
 * @param {number} i
 * @returns {number}
 */
export const u64be = (buf, i) => u32be(buf, i) * 2 ** 32 + u32be(buf, i + 4)

/**
 * The parts, one after another.
 *
 * @param {Uint8Array[]} parts
 * @returns {Uint8Array}
 */
export function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/**
 * A file's bytes, or those from `start` to `end`: read with `arrayBuffer()` where the file has it,
 * else the older way. Only the part asked for is read, where the file can be sliced.
 *
 * @param {Blob} file
 * @param {number} [start]
 * @param {number} [end]
 * @returns {Promise<Uint8Array>}
 */
export async function bytesOf(file, start, end) {
  const whole = start === undefined && end === undefined
  const sliceable = typeof file.slice === 'function'
  const part = whole || !sliceable ? file : file.slice(start, end)
  let bytes
  if (typeof part.arrayBuffer === 'function') bytes = new Uint8Array(await part.arrayBuffer())
  else {
    const buffer = await new Promise((done, fail) => {
      const reader = new FileReader()
      reader.onload = () => done(reader.result)
      reader.onerror = () => fail(reader.error)
      reader.readAsArrayBuffer(part)
    })
    bytes = new Uint8Array(buffer)
  }
  return whole || sliceable ? bytes : bytes.subarray(start ?? 0, end ?? bytes.length)
}

/**
 * The file with some of its bytes replaced, each patch `{ start, bytes }` of the same length as what
 * it covers, so nothing in the file moves. The rest of the file is never read: it rides as slices of
 * the original.
 *
 * @param {Blob} file
 * @param {Array<{ start: number, bytes: Uint8Array }>} patches - in any order; one that overlaps an
 *   earlier one is dropped, since the earlier already covers it
 * @returns {Blob}
 */
export function patched(file, patches) {
  const sorted = [...patches].sort((a, b) => a.start - b.start)
  const parts = []
  let from = 0
  for (const patch of sorted) {
    if (patch.start < from) continue
    parts.push(file.slice(from, patch.start), patch.bytes)
    from = patch.start + patch.bytes.length
  }
  parts.push(file.slice(from, file.size))
  return new Blob(parts, { type: file.type })
}
