/**
 * A member's files planned under their own names: in other scripts, one with its accents decomposed
 * as a Mac may give it, and one as long as a file system allows. The engine answers each file by its
 * name as sent, and takes its extension from it. Nothing is sent after the plan, so the engine holds
 * none of the files: the bytes are this scenario's own, the same each recording, and never present.
 */
import { createHash } from 'node:crypto'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** Each file's name, and its type. */
const FILES = [
  ['写真 2026.png', 'image/png'],
  ['Résumé 2026.pdf', 'application/pdf'],
  ['صورة.jpg', 'image/jpeg'],
  ['Résumé 2026.pdf', 'application/pdf'], // the same name, its accents decomposed
  [`${'写'.repeat(83)}.png`, 'image/png'], // 253 bytes of UTF-8: as long as a file system allows
]

export default {
  name: 'upload-names',
  about: 'Files planned under names in other scripts, decomposed and long, each answered by its name as sent',
  needs: ['member'],
  async run(t) {
    const files = FILES.map(([path, type], n) => {
      const bytes = Buffer.from(`upload-names, file ${n + 1}, never sent`)
      return { path, sha256: sha256(bytes), size: bytes.length, content_type: type }
    })
    await t.call('files named in other scripts', 'POST', '/assets', { body: { files } })
  },
}
