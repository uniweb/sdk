/**
 * The agent's pictures: the door and a drawing while the owner holds no key for pictures, then, with
 * one, the door again, the choices, a picture drawn and the page's upload of it, and a drawing asked
 * by a member the owner does not admit, the second account. Needs `--owner`, the engine as
 * `recorder/agent.js` says, its site's foundation declaring the fixture's `draw_picture`, which uses
 * pictures, and `SDK_RECORD_PICTURES_KEY`, a key for the engine's pictures provider, which the owner
 * saves for the recording and deletes after it. The owner may hold none before it.
 */
import { createHash } from 'node:crypto'
import { restore, setAgent } from '../agent.js'

const DRAW = '/solution-agent/pictures/draw'
const KEY = '/config/solution-agent/key/pictures'
const ASKED = { description: 'A small red circle in the middle of a plain white square.', aspect_ratio: '1:1' }
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

export default {
  name: 'solution-agent-pictures',
  about: "The agent's pictures: refused with no key for them, then the choices, a picture drawn and uploaded",
  needs: ['member', 'second', 'owner'],
  async run(t) {
    const key = process.env.SDK_RECORD_PICTURES_KEY
    if (!key) throw new Error('SDK_RECORD_PICTURES_KEY: a key for the pictures provider, which the owner saves for this recording')
    const found = await setAgent(t, { tools: ['lookup_word', 'draw_picture'] })
    t.note('The owner turned the agent on as solution-agent does, offering lookup_word and draw_picture, and held no key for pictures.')
    try {
      await t.call('the door, with no key for pictures', 'GET', '/solution-agent')
      await t.call('a picture, with no key for pictures', 'POST', DRAW, { body: ASKED })
      await t.owner('PUT', KEY, { value: key })
      t.note('Then the owner saved a key for pictures, deleted after the recording.')
      await t.call('the door, with a key for pictures', 'GET', '/solution-agent')
      await t.call('the choices', 'GET', DRAW)
      const drawn = await t.call('a picture drawn', 'POST', DRAW, { body: ASKED })
      const picture = drawn.body?.picture
      if (picture?.data) {
        const bytes = Buffer.from(picture.data, 'base64')
        const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[picture.mime_type] ?? 'png'
        const files = [{ path: `picture.${ext}`, sha256: sha256(bytes), size: bytes.length, content_type: picture.mime_type }]
        const plan = await t.call('the picture planned', 'POST', '/assets', { body: { files } })
        for (const slot of plan.body?.uploads ?? []) {
          if (slot.present) continue
          await t.call("the picture's bytes", slot.method ?? 'PUT', null, { url: slot.url, bytes, headers: slot.headers ?? {} })
        }
      }
      await t.call('a picture, from a member the owner did not admit', 'POST', DRAW, { as: 'second', body: ASKED })
    } finally {
      await t.owner('DELETE', KEY).catch(() => {})
      await restore(t, found)
    }
  },
}
