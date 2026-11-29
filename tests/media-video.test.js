/**
 * A video's location and camera data, blanked in place, against real files (`fixtures/media/`,
 * `ffmpeg` H.264 and AAC with a location; see `media-pictures.test.js`). `ffmpeg -f framemd5` finds
 * every frame identical before and after, and `ffprobe` finds no location tag left in either.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { blankVideoMetadata, outsideRule } from '../src/media/video.js'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'media')
const read = (name) => new Uint8Array(readFileSync(join(DIR, name)))
const latin1 = (bytes) => Buffer.from(bytes).toString('latin1')
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer())
const PRIVATE = ['TestCam', 'Test Lens', '45.4215', '45,25']
const carriesPrivate = (bytes) => PRIVATE.filter((s) => latin1(bytes).includes(s))

/** A box: size, type, payload. */
const box = (type, ...payload) => {
  const body = payload.flatMap((p) => Array.from(p))
  const size = 8 + body.length
  return Uint8Array.from([size >>> 24, (size >> 16) & 255, (size >> 8) & 255, size & 255, ...Buffer.from(type, 'latin1'), ...body])
}

describe('MP4 and QuickTime: blanked in place', () => {
  // mp4 keeps its location in `loci`, binary; mov keeps it as text in `meta` keys.
  const boxNames = (b) => ['udta', 'meta', 'loci', 'keys'].filter((t) => latin1(b).includes(t))

  it.each(['clip.mp4', 'clip.mov'])('⭐ %s: location and camera data gone, every offset where it was', async (name) => {
    const original = read(name)
    expect(boxNames(original)).toContain('udta') // the premise
    const { file, video } = await blankVideoMetadata(new Blob([original]))
    const out = await bytesOf(file)
    expect(out.length).toBe(original.length)
    expect(boxNames(out)).toEqual([])
    expect(carriesPrivate(out)).toEqual([])
    // Only bytes inside the blanked boxes moved: everything else is where it was.
    const mdat = latin1(original).indexOf('mdat')
    expect(out.subarray(0, mdat + 4)).toEqual(original.subarray(0, mdat + 4))
    expect(video).toMatchObject({ codec: 'avc1', width: 64, height: 48 })
    expect(video.seconds).toBeCloseTo(0.5, 1)
  })

  it('blanks a top-level XMP box the same way, which can carry where a video was made', async () => {
    const xmp = Buffer.from('be7acfcb97a942e89c71999491e3afac', 'hex')
    const mvhd = box('mvhd', [0, 0, 0, 0], new Array(8).fill(0), [0, 0, 3, 232], [0, 0, 7, 208], new Array(80).fill(0))
    const made = Uint8Array.from([
      ...box('ftyp', Buffer.from('isom\0\0\0\0isom', 'latin1')),
      ...box('uuid', xmp, Buffer.from('<x:xmpmeta>GPS 45.4215,-75.6972</x:xmpmeta>', 'latin1')),
      ...box('moov', mvhd),
      ...box('mdat', [1, 2, 3]),
    ])
    expect(carriesPrivate(made)).not.toEqual([]) // the premise
    const out = await bytesOf((await blankVideoMetadata(new Blob([made]))).file)
    expect(out.length).toBe(made.length)
    expect(carriesPrivate(out)).toEqual([])
    expect(latin1(out)).toContain('free')
  })

  it('comes back as the same file when it is not a tree of boxes', async () => {
    const junk = new Blob([new Uint8Array([0, 0, 0, 3, 1, 2, 3])])
    const { file, video } = await blankVideoMetadata(junk)
    expect(file).toBe(junk)
    expect(video).toBeNull()
  })
})

describe('outsideRule: 5 Mbps at 1080p, the ceiling scaled by frame size', () => {
  const v = (codec, width, height, mbps) => ({ codec, width, height, seconds: 10, bitsPerSecond: mbps * 1e6 })

  it('is empty for a video within the rule, and for one whose facts were not read', () => {
    expect(outsideRule(v('avc1', 1920, 1080, 4.9))).toEqual([])
    expect(outsideRule(v('avc1', 1280, 720, 2.1))).toEqual([])
    expect(outsideRule(null)).toEqual([])
  })

  it('names each way a video is outside it', () => {
    expect(outsideRule(v('avc1', 1920, 1080, 20.2))).toEqual(['bitrate'])
    expect(outsideRule(v('hvc1', 1920, 1080, 4))).toEqual(['codec'])
    expect(outsideRule(v('avc1', 3840, 2160, 18))).toEqual(['size'])
    expect(outsideRule(v('avc1', 1280, 720, 2.4))).toEqual(['bitrate'])
  })
})
