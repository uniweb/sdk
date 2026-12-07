/**
 * A member's upload: each file prepared under the rule for uploaded media (`./media/prepare.js`),
 * then planned and sent. No React.
 */
import { uniqueName } from './attachments.js'
import { ASSETS, CSRF_HEADER } from './engine.js'
import { requireClient, send } from './client.js'
import { isCrossOrigin } from './http.js'
import { bytesOf } from './media/bytes.js'
import { prepareUpload } from './media/prepare.js'
import { UniwebError } from './errors.js'
import { isUuid } from './uuid.js'

/**
 * Upload files a member picked. Each is prepared first (`@uniweb/sdk/media`'s `prepareUpload`): a
 * picture becomes a WebP when that makes it at least 10% smaller or turns it upright (a JPEG of a JPEG,
 * HEIC or TIFF where the browser's canvas makes no WebP), and anything kept in its own format loses its
 * location and camera data. Then one plan names them all, and each file the engine doesn't hold yet is
 * sent.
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
 *   size: number, prepared: 'converted'|'kept'|'as-is', note?: 'unconverted'|'unreduced', video?: {
 *   codec: string, width: number, height: number, seconds: number, bitsPerSecond: number,
 *   outside: Array<'codec'|'size'|'bitrate'> } }>>} `note` says why a file went up other than as the
 *   rule would make it (`UPLOAD_NOTE`), and `video` holds a video's facts and how it is outside the rule
 * @throws {UniwebError} `forbidden` for an entry the member can't edit, `full` for storage that is
 *   full, and `disabled` on a site with no engine
 */
export async function uploadFiles(files, { entity, keepFormat = false, signal } = {}) {
  const list = [...(files || [])]
  if (!list.length) return []
  if (entity != null && !isUuid(entity)) throw UniwebError.invalid('No Entry', "uploadFiles' entity is an entry's uuid")
  const client = requireClient()
  // One at a time: a folder of photos decoded at once would hold every one of them in memory together.
  const prepared = []
  for (const file of list) prepared.push(await prepareUpload(file, { keepFormat }))
  // One name per file in the plan, which answers by name.
  const names = new Set()
  for (const p of prepared) {
    let name = p.name
    for (let n = 2; names.has(name); n++) name = p.name.replace(/(\.[^.]+)$/, `-${n}$1`)
    names.add(name)
    p.name = name
    p.sha256 = await sha256Hex(await bytesOf(p.file))
  }
  const slots = await planAndSend(client, prepared, entity, signal)
  const uploaded = []
  for (const [i, p] of prepared.entries()) {
    const slot = slots[i]
    uploaded.push({
      url: slot[ASSETS.serveUrl],
      assetId: slot[ASSETS.id] ?? p.sha256,
      assetExt: slot[ASSETS.ext] ?? p.ext,
      name: p.name,
      type: p.type,
      size: p.file.size,
      prepared: p.prepared,
      ...(p.note ? { note: p.note } : {}),
      ...(p.video ? { video: p.video } : {}),
    })
  }
  return uploaded
}

/**
 * Files kept as they are, with no preparation: what the site's agent was sent, kept with its
 * conversation byte for byte. The engine types a file by its name's extension, so each is planned
 * under its name with the extension of the type it was sent as (`namesAsSent`).
 *
 * @param {Array<{ name: string, type: string, bytes: Uint8Array }>} files - each of a type the agent
 *   takes: a JPEG, PNG, GIF or WebP picture, a PDF, or a text
 * @param {{ entity?: string, signal?: AbortSignal }} [options] - `entity`, as `uploadFiles` takes it
 * @returns {Promise<string[]>} the address each is served from, in order
 */
export async function uploadAsSent(files, { entity, signal } = {}) {
  if (!files.length) return []
  const client = requireClient()
  const names = namesAsSent(files)
  const list = []
  for (const [i, { type, bytes }] of files.entries()) list.push({ name: names[i], type, file: new Blob([bytes], { type }), sha256: await sha256Hex(bytes) })
  const slots = await planAndSend(client, list, entity, signal)
  return slots.map((slot) => slot[ASSETS.serveUrl])
}

/**
 * The name each file is planned under: its own with the extension of the type it was sent as, in
 * place of the one it has, such as `notes.txt` for a text named `notes.md` and `photo.jpg` for the
 * JPEG made of `photo.heic`, one no other of them has. A type with no extension of its own keeps the
 * name as it is.
 *
 * @param {Array<{ name: string, type: string }>} files
 * @returns {string[]} in order
 */
export function namesAsSent(files) {
  const taken = new Set()
  return files.map(({ name, type }) => {
    const ext = ASSETS.extension[type]
    const dot = name.lastIndexOf('.')
    const named = uniqueName(ext ? `${dot > 0 ? name.slice(0, dot) : name}.${ext}` : name, taken)
    taken.add(named)
    return named
  })
}

/**
 * One plan for the files, each `{ name, type, file, sha256 }`, and each the engine doesn't hold yet
 * sent where its slot says. Answers each one's slot, in order.
 */
async function planAndSend(client, files, entity, signal) {
  const body = {
    ...(entity != null ? { [ASSETS.entity]: entity } : {}),
    [ASSETS.files]: files.map((f) => ({ [ASSETS.path]: f.name, [ASSETS.sha256]: f.sha256, [ASSETS.size]: f.file.size, [ASSETS.contentType]: f.type })),
  }
  const plan = await send(client, 'POST', ASSETS.route, { body, signal })
  const slots = plan?.[ASSETS.uploads] ?? []
  const found = []
  for (const [i, f] of files.entries()) {
    const slot = slots.find((s) => s?.[ASSETS.path] === f.name) ?? slots[i]
    if (!slot) throw new UniwebError({ title: 'No Upload Slot', detail: `the engine gave no place to upload ${f.name}`, kind: 'unavailable' })
    if (!slot[ASSETS.present]) await sendFile(client, slot, f.file, signal)
    found.push(slot)
  }
  return found
}

/**
 * Send one prepared file where its slot says: the file itself, so a browser sends a video from where it
 * lies rather than from a copy in memory. An address on the page's own origin rides the session and
 * the CSRF header, as every write does; another origin is one the engine signed, which takes exactly
 * the slot's headers and no credentials.
 */
async function sendFile(client, slot, file, signal) {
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
      body: file,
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
