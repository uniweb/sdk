import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { formatOf } from '../src/media/index.js'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'media')
const read = (name) => new Uint8Array(readFileSync(join(DIR, name)))

describe('formatOf: what a file is, from its bytes', () => {
  it.each([
    ['photo.jpg', 'jpeg'], ['photo.png', 'png'], ['anim.png', 'png'], ['photo.webp', 'webp'], ['still.gif', 'gif'],
    ['photo.heic', 'heic'], ['photo.avif', 'avif'], ['photo.tiff', 'tiff'], ['clip.mp4', 'mp4'], ['clip.mov', 'mov'],
  ])('%s is %s, as bytes and as a file', async (name, format) => {
    expect(await formatOf(read(name))).toBe(format)
    expect(await formatOf(new File([read(name)], 'no-extension'))).toBe(format)
  })

  it('⭐ goes by the bytes, never the name or the type: a HEIC named photo.jpg is a HEIC', async () => {
    expect(await formatOf(new File([read('photo.heic')], 'photo.jpg', { type: 'image/jpeg' }))).toBe('heic')
  })

  it('names nothing it does not know, so it goes up as it is', async () => {
    expect(await formatOf(new TextEncoder().encode('%PDF-1.7\n'))).toBeNull()
    expect(await formatOf(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(await formatOf(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})
