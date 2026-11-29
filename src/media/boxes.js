/**
 * The boxes of an ISO base media file (an MP4, a QuickTime file, a HEIC or an AVIF): a tree of boxes,
 * each a size, a type and its payload.
 *
 * @module @uniweb/sdk/media/boxes
 */
import { bytesOf, latin1, u32be, u64be } from './bytes.js'

/**
 * The boxes from `start` to `end`, each `{ type, start, header, end }`. The walk stops at the first box
 * that doesn't fit.
 *
 * @param {Uint8Array} buf
 * @param {number} start
 * @param {number} end
 * @returns {Array<{ type: string, start: number, header: number, end: number }>}
 */
export function boxes(buf, start, end) {
  const out = []
  let i = start
  while (i + 8 <= end) {
    let size = u32be(buf, i)
    let header = 8
    if (size === 1) {
      if (i + 16 > end) break
      size = u64be(buf, i + 8)
      header = 16
    } else if (size === 0) size = end - i // to the end
    if (size < header || i + size > end) break
    out.push({ type: latin1(buf, i + 4, 4), start: i, header, end: i + size })
    i += size
  }
  return out
}

/**
 * A box's first child of a type.
 *
 * @param {Uint8Array} buf
 * @param {{ start: number, header: number, end: number }} box
 * @param {string} type
 * @returns {{ type: string, start: number, header: number, end: number } | null}
 */
export const childOf = (buf, box, type) => boxes(buf, box.start + box.header, box.end).find((b) => b.type === type) ?? null

/**
 * A file's top-level boxes, read header by header: only each box's first 32 bytes are read, never its
 * payload, so a video's media data is never in memory.
 *
 * @param {Blob} file
 * @returns {Promise<Array<{ type: string, start: number, header: number, end: number, head: Uint8Array }>>}
 */
export async function topLevelBoxes(file) {
  const size = file.size
  const out = []
  let i = 0
  while (i + 8 <= size) {
    const head = await bytesOf(file, i, Math.min(i + 32, size))
    const stated = u32be(head, 0)
    let header = 8
    let end = i + stated
    if (stated === 1) {
      if (head.length < 16) break
      header = 16
      end = i + u64be(head, 8)
    } else if (stated === 0) end = size // to the end
    if (end - i < header || end > size) break
    out.push({ type: latin1(head, 4, 4), start: i, header, end, head })
    i = end
  }
  return out
}
