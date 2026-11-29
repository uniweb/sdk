/**
 * A video's location and camera data, blanked where they lie, and what is outside the rule about it.
 *
 * A browser encodes no video, so a video goes up as it was made, without its private data. An MP4 or
 * QuickTime file is a tree of boxes: location and camera data live in `udta` and `meta` boxes, in
 * `moov` and in each `trak` (a phone's `©xyz` and `loci`, QuickTime's
 * `com.apple.quicktime.location.ISO6709`, its make, model and software), and in a top-level XMP `uuid`
 * box. Each becomes a `free` box of the same size with its bytes zeroed, so no offset in the file
 * moves, nothing is re-encoded, and every player skips them.
 *
 * Only box headers, `moov` and an XMP box are read: a video is mostly its media data, which rides as
 * slices of the file and is never in memory.
 *
 * @module @uniweb/sdk/media/video
 */
import { bytesOf, latin1, patched, u32be, u64be } from './bytes.js'
import { boxes, childOf, topLevelBoxes } from './boxes.js'
import { UPLOAD_RULE } from './rule.js'

const XMP_UUID = 'be7acfcb97a942e89c71999491e3afac'

/** A `moov` larger than this is not read: no real video's index comes close. */
const MAX_MOOV = 64 * 1024 * 1024

/** A box made a `free` one, its bytes zeroed. */
function blank(buf, box) {
  buf.set([0x66, 0x72, 0x65, 0x65], box.start + 4) // free
  buf.fill(0, box.start + box.header, box.end)
}

const hex = (buf, from, length) => Array.from(buf.subarray(from, from + length), (x) => x.toString(16).padStart(2, '0')).join('')

/** A duration from `mvhd` or `mdhd`: both are full boxes whose version 1 widens their fields. */
function seconds(buf, box) {
  if (!box) return 0
  const fields = box.start + box.header + 4 // past the version and flags
  const v1 = buf[box.start + box.header] === 1
  const timescale = u32be(buf, fields + (v1 ? 16 : 8))
  const duration = v1 ? u64be(buf, fields + 20) : u32be(buf, fields + 12)
  return timescale ? duration / timescale : 0
}

/** The bytes of a track's samples, from its `stsz`. */
function sampleBytes(buf, stsz) {
  if (!stsz) return 0
  const at = stsz.start + stsz.header + 4
  const fixed = u32be(buf, at)
  const count = u32be(buf, at + 4)
  if (fixed) return fixed * count
  let total = 0
  for (let k = 0; k < count && at + 8 + k * 4 + 4 <= stsz.end; k++) total += u32be(buf, at + 8 + k * 4)
  return total
}

/** What one `trak` holds: its handler, its first sample entry's codec, its frame, its bytes and length. */
function track(buf, trak) {
  const mdia = childOf(buf, trak, 'mdia')
  const minf = mdia && childOf(buf, mdia, 'minf')
  const stbl = minf && childOf(buf, minf, 'stbl')
  const hdlr = mdia && childOf(buf, mdia, 'hdlr')
  const stsd = stbl && childOf(buf, stbl, 'stsd')
  const tkhd = childOf(buf, trak, 'tkhd')
  return {
    handler: hdlr ? latin1(buf, hdlr.start + hdlr.header + 8, 4) : '',
    codec: stsd ? latin1(buf, stsd.start + stsd.header + 12, 4) : '',
    // A `tkhd` ends with its width and height, each a 16.16 fixed-point number.
    width: tkhd ? u32be(buf, tkhd.end - 8) >>> 16 : 0,
    height: tkhd ? u32be(buf, tkhd.end - 4) >>> 16 : 0,
    bytes: sampleBytes(buf, stbl && childOf(buf, stbl, 'stsz')),
    seconds: seconds(buf, mdia && childOf(buf, mdia, 'mdhd')),
  }
}

/**
 * An MP4 or QuickTime file without its location and camera data, and its video track's facts.
 *
 * @param {Blob} file
 * @returns {Promise<{ file: Blob, video: null | { codec: string, width: number, height: number,
 *   seconds: number, bitsPerSecond: number } }>} `file` is the same file when nothing was blanked, as
 *   for one that isn't a tree of boxes, whose `video` is null
 */
export async function blankVideoMetadata(file) {
  const patches = []
  let video = null
  for (const box of await topLevelBoxes(file)) {
    const length = box.end - box.start
    if (box.type === 'uuid' && hex(box.head, box.header, 16) === XMP_UUID && length <= MAX_MOOV) {
      const bytes = await bytesOf(file, box.start, box.end)
      blank(bytes, { start: 0, header: box.header, end: bytes.length })
      patches.push({ start: box.start, bytes })
      continue
    }
    if (box.type !== 'moov' || length > MAX_MOOV) continue
    const moov = await bytesOf(file, box.start, box.end)
    const root = boxes(moov, 0, moov.length)[0]
    if (!root) continue
    const tracks = []
    for (const b of boxes(moov, root.start + root.header, root.end)) {
      if (b.type === 'udta' || b.type === 'meta') blank(moov, b)
      if (b.type !== 'trak') continue
      // Read before blanking: a track's own `udta` and `meta` never hold its sample tables.
      tracks.push(track(moov, b))
      for (const c of boxes(moov, b.start + b.header, b.end)) if (c.type === 'udta' || c.type === 'meta') blank(moov, c)
    }
    patches.push({ start: box.start, bytes: moov })
    const v = tracks.find((t) => t.handler === 'vide')
    if (v) {
      const duration = v.seconds || seconds(moov, childOf(moov, root, 'mvhd'))
      video = {
        codec: v.codec,
        width: v.width,
        height: v.height,
        seconds: duration,
        bitsPerSecond: duration ? (v.bytes * 8) / duration : 0,
      }
    }
  }
  return { file: patches.length ? patched(file, patches) : file, video }
}

/** H.264's sample entries. */
const H264 = new Set(['avc1', 'avc3'])

/**
 * Where a video is outside the rule in a way a visitor would feel: a codec fewer browsers play, a long
 * edge over the rule's, or a bitrate over the ceiling for its frame.
 *
 * @param {null | { codec: string, width: number, height: number, bitsPerSecond: number }} video
 * @returns {Array<'codec'|'size'|'bitrate'>} empty for a video within the rule, and for one whose
 *   facts couldn't be read
 */
export function outsideRule(video) {
  if (!video) return []
  const outside = []
  if (video.codec && !H264.has(video.codec)) outside.push('codec')
  if (Math.max(video.width, video.height) > UPLOAD_RULE.videoLongestSide) outside.push('size')
  const ceiling = (UPLOAD_RULE.videoCeilingAt1080p * video.width * video.height) / (1920 * 1080)
  if (ceiling && video.bitsPerSecond > ceiling) outside.push('bitrate')
  return outside
}
