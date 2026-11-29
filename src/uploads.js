/**
 * A member's upload: each file prepared under the rule for uploaded media (`./media/prepare.js`),
 * then planned and sent. No React.
 */
import { ASSETS, CSRF_HEADER } from './engine.js'
import { requireClient, send } from './client.js'
import { isCrossOrigin } from './http.js'
import { prepareUpload } from './media/prepare.js'
import { UniwebError } from './errors.js'
import { isUuid } from './uuid.js'

/**
 * Upload files a member picked. Each is prepared first: a picture becomes a WebP when that makes it
 * at least 10% smaller or turns it upright, and anything kept in its own format loses its location
 * and camera data. Then one plan names them all, and each file the engine doesn't hold yet is sent.
 *
 * What comes back, one per file in order, is what an entry stores: `url`, the address the file is
 * served from, as the engine gives it, and `assetId` and `assetExt`, its identity there.
 *
 * ```js
 * const [picture] = await uploadFiles(input.files, { entity: uuid })
 * await course.update(brief.id, { ...brief.data, image: picture.url })
 * ```
 *
 * @param {Iterable<Blob|File>} files
 * @param {{ entity?: string, keepFormat?: boolean, signal?: AbortSignal }} [options] - `entity`: the
 *   entry the files are for, which the member must be able to edit, and whose owner the storage is
 *   charged to. `keepFormat`: pictures other software fetches by their address, kept in their format.
 * @returns {Promise<Array<{ url: string, assetId: string, assetExt: string, name: string, type: string,
 *   size: number, prepared: 'converted'|'kept'|'as-is', note?: 'unconverted'|'unreduced' }>>}
 * @throws {UniwebError} `forbidden` for an entry the member can't edit, `full` for storage that is
 *   full, and `disabled` on a site with no engine
 */
export async function uploadFiles(files, { entity, keepFormat = false, signal } = {}) {
  const list = [...(files || [])]
  if (!list.length) return []
  if (entity != null && !isUuid(entity)) throw UniwebError.invalid('No Entry', "uploadFiles' entity is an entry's uuid")
  const client = requireClient()
  const prepared = []
  for (const file of list) prepared.push(await prepareUpload(file, { keepFormat }))
  // One name per file in the plan, which answers by name.
  const names = new Set()
  for (const p of prepared) {
    let name = p.name
    for (let n = 2; names.has(name); n++) name = p.name.replace(/(\.[^.]+)$/, `-${n}$1`)
    names.add(name)
    p.name = name
    p.sha256 = await sha256Hex(p.bytes)
  }
  const body = {
    ...(entity != null ? { [ASSETS.entity]: entity } : {}),
    [ASSETS.files]: prepared.map((p) => ({ [ASSETS.path]: p.name, [ASSETS.sha256]: p.sha256, [ASSETS.size]: p.bytes.length, [ASSETS.contentType]: p.type })),
  }
  const plan = await send(client, 'POST', ASSETS.route, { body, signal })
  const slots = plan?.[ASSETS.uploads] ?? []
  const uploaded = []
  for (const [i, p] of prepared.entries()) {
    const slot = slots.find((s) => s?.[ASSETS.path] === p.name) ?? slots[i]
    if (!slot) throw new UniwebError({ title: 'No Upload Slot', detail: `the engine gave no place to upload ${p.name}`, kind: 'unavailable' })
    if (!slot[ASSETS.present]) await sendBytes(client, slot, p.bytes, signal)
    uploaded.push({
      url: slot[ASSETS.serveUrl],
      assetId: slot[ASSETS.id] ?? p.sha256,
      assetExt: slot[ASSETS.ext] ?? p.ext,
      name: p.name,
      type: p.type,
      size: p.bytes.length,
      prepared: p.prepared,
      ...(p.note ? { note: p.note } : {}),
    })
  }
  return uploaded
}

/**
 * Send one file's bytes where its slot says. An address on the page's own origin rides the session
 * and the CSRF header, as every write does; another origin is one the engine signed, which takes
 * exactly the slot's headers and no credentials.
 */
async function sendBytes(client, slot, bytes, signal) {
  const fetchFn = client.fetchFn ?? globalThis.fetch
  const page = globalThis.location?.href ?? 'http://localhost/'
  const base = new URL(client.base, page)
  const target = new URL(slot[ASSETS.url], base)
  const own = target.origin === base.origin
  const headers = { ...(slot[ASSETS.headers] || {}) }
  if (own) headers[CSRF_HEADER] = '1'
  let res
  try {
    res = await fetchFn(target.href, {
      method: slot[ASSETS.method] || 'PUT',
      headers,
      body: bytes,
      credentials: own ? (isCrossOrigin(client.base) ? 'include' : 'same-origin') : 'omit',
      signal,
    })
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw UniwebError.unreachable(cause)
  }
  if (!res.ok) {
    let answer = null
    try {
      answer = await res.json()
    } catch {}
    throw UniwebError.fromAnswer(res.status, answer)
  }
}

async function sha256Hex(bytes) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
