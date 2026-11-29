/**
 * A member's upload: a plan for two files, for an entry they may edit; each file's bytes sent where
 * the plan says; the same plan again, which the engine answers already holding them; and a plan
 * for no entry. On the engine fixture's `note` (`recorder/fixture/`). Each recording's files are
 * new bytes, so the engine never holds them before the first plan.
 */
import { createHash, randomBytes } from 'node:crypto'

/** A 1×1 transparent PNG, with bytes of this recording's own after its end, which a reader ignores. */
const PNG = Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
  randomBytes(8),
])
const TEXT = Buffer.from(`Bread, milk and eggs. ${randomBytes(4).toString('hex')}\n`)
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

export default {
  name: 'uploads',
  about: 'Two files planned for a note, their bytes sent where the plan says, and the same plan again',
  needs: ['member', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const uuid = t.uuid()
    const made = await t.call('a note for the files', 'POST', '/entities', {
      query: { model: NOTE },
      body: { uuid, items: [{ section: 'brief', data: { title: 'Pictures' } }] },
    })
    if (made.status !== 201) return
    const files = [
      { path: 'dot.png', sha256: sha256(PNG), size: PNG.length, content_type: 'image/png' },
      { path: 'list.txt', sha256: sha256(TEXT), size: TEXT.length, content_type: 'text/plain' },
    ]
    const plan = await t.call('a plan for two files', 'POST', '/assets', { body: { entity: uuid, files } })
    const bytes = { 'dot.png': PNG, 'list.txt': TEXT }
    for (const slot of plan.body?.uploads ?? []) {
      if (slot.present) continue
      await t.call(`the bytes of ${slot.path}`, slot.method ?? 'PUT', null, { url: slot.url, bytes: bytes[slot.path], headers: slot.headers ?? {} })
    }
    await t.call('the same plan again', 'POST', '/assets', { body: { entity: uuid, files } })
    await t.call('a plan for no entry', 'POST', '/assets', { body: { files: files.slice(1) } })
    await t.call('the note deleted', 'DELETE', `/entities/${uuid}`)
  },
}
