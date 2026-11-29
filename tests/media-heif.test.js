/**
 * A HEIF picture's EXIF and XMP items, zeroed where they lie. The fixtures were written by Apple's
 * ImageIO (`fixtures/media/make.swift`; photo.avif by its AVIF writer), and ImageIO reads the zeroed
 * files back with no GPS, make or lens, the same pixels, and their orientation and Display P3 profile.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { boxes } from '../src/media/boxes.js'
import { zeroHeifFile, zeroHeifItems } from '../src/media/heif.js'
import { withoutPrivateData } from '../src/media/private-data.js'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'media')
const read = (name) => new Uint8Array(readFileSync(join(DIR, name)))
const latin1 = (b) => Buffer.from(b).toString('latin1')
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer())

/** The picture's properties (`ipco`'s boxes: `colr`, `irot`, `ispe`…), as bytes. */
function properties(b) {
  const meta = boxes(b, 0, b.length).find((x) => x.type === 'meta')
  const iprp = boxes(b, meta.start + meta.header + 4, meta.end).find((x) => x.type === 'iprp')
  const ipco = boxes(b, iprp.start + iprp.header, iprp.end).find((x) => x.type === 'ipco')
  return boxes(b, ipco.start + ipco.header, ipco.end).map((x) => ({ type: x.type, bytes: latin1(b.subarray(x.start, x.end)) }))
}

describe.each([
  ['photo.heic', 'image/heic'],
  ['photo.avif', 'image/avif'],
])('%s', (name, type) => {
  it('⭐ loses its camera data and its XMP, every size kept and only zeros written', async () => {
    const before = read(name)
    expect(latin1(before)).toContain('TestCam')
    expect(latin1(before)).toContain('<x:xmpmeta') // ImageIO writes an XMP item beside the EXIF one
    const after = await bytesOf(await zeroHeifFile(new File([before], name, { type })))
    expect(after.length).toBe(before.length)
    expect(latin1(after)).not.toContain('TestCam')
    expect(latin1(after)).not.toContain('Test Lens')
    expect(latin1(after)).not.toContain('xmpmeta')
    for (let i = 0; i < before.length; i++) if (after[i] !== before[i]) expect(after[i]).toBe(0)
  })

  it("keeps the picture's properties (colour, orientation, size) byte for byte", async () => {
    const before = read(name)
    const after = await bytesOf(await zeroHeifFile(new File([before], name, { type })))
    const kept = properties(before)
    expect(kept.map((p) => p.type)).toEqual(expect.arrayContaining(['colr', 'irot', 'ispe']))
    expect(properties(after)).toEqual(kept)
  })

  it('zeroes the same bytes whether it reads the file or holds its bytes', async () => {
    const before = read(name)
    const fromFile = await bytesOf(await zeroHeifFile(new File([before], name, { type })))
    expect(zeroHeifItems(before)).toEqual(fromFile)
    expect(withoutPrivateData(before, name.split('.').pop())).toEqual(fromFile)
  })
})

/** A box: size, type, payload. */
const box = (type, ...payload) => {
  const body = payload.flatMap((p) => Array.from(p))
  const size = 8 + body.length
  return Uint8Array.from([size >>> 24, (size >> 16) & 255, (size >> 8) & 255, size & 255, ...Buffer.from(type, 'latin1'), ...body])
}
const u16 = (n) => [(n >> 8) & 255, n & 255]
const u32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]
const str = (s) => Buffer.from(s, 'latin1')

describe("an item placed in `meta`'s own `idat` (construction method 1)", () => {
  // Built by hand, since neither fixture uses it: an `Exif` item (id 1) and an XMP item (id 2, `mime`
  // `application/rdf+xml`) whose bytes sit in `idat`, and a picture item (id 3) that is neither, whose
  // byte must stay. An `infe` holds the item's name, empty here as writers leave it, and a `mime`
  // item's content type after it.
  const infe = (id, type, extra = []) => box('infe', [2, 0, 0, 0], u16(id), u16(0), str(type), [0], extra)
  const meta = box(
    'meta',
    [0, 0, 0, 0],
    box('hdlr', [0, 0, 0, 0], u32(0), str('pict'), new Array(12).fill(0), [0]),
    box('iinf', [0, 0, 0, 0], u16(3), infe(1, 'Exif'), infe(2, 'mime', [...str('application/rdf+xml'), 0]), infe(3, 'hvc1')),
    // iloc version 1: offsets and lengths of 4 bytes, no base, no index; three items, method 1, one extent each.
    box('iloc', [1, 0, 0, 0], [0x44, 0x00], u16(3),
      u16(1), u16(1), u16(0), u16(1), u32(0), u32(9),
      u16(2), u16(1), u16(0), u16(1), u32(9), u32(5),
      u16(3), u16(1), u16(0), u16(1), u32(14), u32(1)),
    box('idat', str('CAMERA!!!'), str('<xmp>'), [0x7f]),
  )
  const file = Uint8Array.from([...box('ftyp', str('heic'), u32(0), str('mif1heic')), ...meta, ...box('mdat', [1, 2, 3])])

  it("zeroes the EXIF and XMP bytes in `idat`, and leaves another item's", async () => {
    const after = await bytesOf(await zeroHeifFile(new File([file], 'made.heic')))
    expect(after.length).toBe(file.length)
    expect(latin1(after)).not.toContain('CAMERA')
    expect(latin1(after)).not.toContain('<xmp>')
    const idat = latin1(file).indexOf('CAMERA!!!')
    expect(after[idat + 14]).toBe(0x7f)
    expect(zeroHeifItems(file)).toEqual(after)
  })

  it('CONTROL — a file with no `meta` comes back as the same file', async () => {
    const plain = new File([box('ftyp', str('isom')), box('mdat', [1])], 'plain.mp4')
    expect(await zeroHeifFile(plain)).toBe(plain)
  })
})
