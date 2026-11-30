/**
 * Running the site's integrations from its pages: which a member may run, a vendor's file imported
 * (previewed first, then applied), entries exported to a file, and an entry sent now; and the
 * addresses an integration mails, as their holders answer them. No React.
 *
 * Which integrations a site has, and how each is set up, is its owner's, in the Solution Owner
 * Console. Most run on their own, when something happens, and no page runs those. The ones a person
 * runs by hand, a file's import or export and an entry's send, are offered to every signed-in member
 * once the owner switches them on, unless one names the role it needs (`mayDo(integration,
 * 'run')`). Each run acts as the member, so an import adds only entries of a type they may add, and
 * an export or a send reads only what they may read. Which button a page shows is the page's to
 * decide: `readMayCreate` says whether the member may add entries of an import's type.
 */
import { INTEGRATIONS, MAPPINGS, RECIPIENTS } from './engine.js'
import { readingClient, receiveFile, requireClient, send } from './client.js'
import { invalidate } from './cache.js'
import { UniwebError } from './errors.js'
import { typeName } from './types.js'

const uuidOf = (integration) => (typeof integration === 'object' && integration !== null ? integration.uuid : integration)

/** A mapping's card, as `readMapping` answers it: it names its `package`, as no integration does. */
const isMapping = (target) => typeof target === 'object' && target !== null && typeof target[MAPPINGS.name] === 'string'

/**
 * A mapping the site's foundation installs, found by its name: `@/x` for the foundation's own, as
 * the file in its `src/mappings/` is named. Its card, `{ uuid, name, model, direction, shape, package
 * }`, answers whoever may run it, which is whoever may create every type it writes, though the
 * integrations no page lists it in. Import through it with `previewImport({ mapping, file })`.
 *
 * @param {{ name: string, signal?: AbortSignal }} options
 * @returns {Promise<{ status: 'ready'|'absent', mapping: object|null }>}
 */
export async function readMapping({ name, signal } = {}) {
  if (!name) throw UniwebError.invalid('No Mapping', "readMapping needs the mapping's name, such as '@/course-import'")
  const full = typeName(name, 'readMapping')
  const client = readingClient()
  if (!client) return { status: 'absent', mapping: null }
  try {
    return { status: 'ready', mapping: await send(client, 'GET', MAPPINGS.find, { query: { [MAPPINGS.name]: full }, signal }) }
  } catch (error) {
    if (error.kind === 'absent' || error.kind === 'auth') return { status: 'absent', mapping: null }
    throw error
  }
}

/**
 * The integrations the member may run, each as the engine lists it: `{ uuid, name, direction,
 * model, shape, needs_target, max_bytes, media_type, extension, can_run, can_run_if_elevated }`,
 * `direction` being `import`, `export` or `send`, and `requires_role` where one names the role it
 * needs. Draw a button for each; an empty list offers none.
 *
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'absent', integrations: object[] }>}
 */
export async function listIntegrations({ signal } = {}) {
  const client = readingClient()
  if (!client) return { status: 'absent', integrations: [] }
  try {
    const body = await send(client, 'GET', INTEGRATIONS.list, { signal })
    return { status: 'ready', integrations: Array.isArray(body?.[INTEGRATIONS.rows]) ? body[INTEGRATIONS.rows] : [] }
  } catch (error) {
    if (error.kind === 'auth') return { status: 'absent', integrations: [] }
    throw error
  }
}

/**
 * Import a vendor's file through an integration, or through a mapping the site's foundation installs
 * (`readMapping`): a preview of what applying it would do, entry by entry, which writes nothing.
 * Show it, let the person choose, then `applyImport`. A new preview replaces the person's last one
 * for that integration.
 *
 * The run answers as the engine sends it: `{ uuid, status: 'previewed', changeset: { model, counts,
 * entities } }`, each entry with its `key`, its `action` (`new`, `changed`, `unchanged`, `invalid`,
 * `refused`, or `missing` for one a previous file brought and this one lacks) and its `entity`. A
 * mapping of several linked types answers its `parts` too, as the engine sends them.
 *
 * @param {{ integration?: object|string, mapping?: object|string, file: Blob|string, entity?: string, signal?: AbortSignal }} options -
 *   `integration`: one `listIntegrations` lists, or its uuid; `mapping`: one `readMapping` found, or
 *   its uuid; `entity`: the entry a document's import writes into
 * @returns {Promise<object>} the run
 * @throws {UniwebError} `invalid` for a file the mapping can't read, or an integration that doesn't
 *   import; `absent` for one the member may not run
 */
export async function previewImport({ integration, mapping, file, entity, signal } = {}) {
  const through = mapping ?? integration
  const uuid = uuidOf(through)
  if (!uuid) throw UniwebError.invalid('No Integration', 'previewImport needs an integration or a mapping, or its uuid')
  if (file === undefined || file === null) throw UniwebError.invalid('No File', 'previewImport needs the file to import')
  const type = (typeof file === 'object' && file.type) || (typeof through === 'object' && through?.[INTEGRATIONS.mediaType]) || undefined
  const client = requireClient()
  const route = mapping != null || isMapping(integration) ? MAPPINGS.imports(uuid) : INTEGRATIONS.imports(uuid)
  return send(client, 'POST', route, { query: { [INTEGRATIONS.target]: entity || undefined }, file, type, signal })
}

/**
 * An import's run, to the member who made it: `absent` for anyone else, and once it has expired.
 *
 * @param {{ run: object|string, signal?: AbortSignal }} options
 * @returns {Promise<{ status: 'ready'|'absent', run: object|null }>}
 */
export async function readImport({ run, signal } = {}) {
  const uuid = uuidOf(run)
  if (!uuid) throw UniwebError.invalid('No Run', 'readImport needs a run, or its uuid')
  const client = readingClient()
  if (!client) return { status: 'absent', run: null }
  try {
    return { status: 'ready', run: await send(client, 'GET', INTEGRATIONS.run(uuid), { signal }) }
  } catch (error) {
    if (error.kind === 'absent' || error.kind === 'auth') return { status: 'absent', run: null }
    throw error
  }
}

/**
 * Apply a previewed import. Nothing absent from the file is removed on its own: `withdraw` names
 * the entries the preview called `missing` to take out of every listing (never deleted), and
 * `delete` the missing items to delete. Every kept read of the type's entries is read again.
 *
 * @param {{ run: object|string, withdraw?: string[], delete?: string[] }} options
 * @returns {Promise<object>} the run, `status: 'applied'`, its `outcome` each entry's `key`, `entity`
 *   and `result` (`created`, `updated`, `withdrawn`, …)
 */
export async function applyImport(options = {}) {
  const uuid = uuidOf(options.run)
  if (!uuid) throw UniwebError.invalid('No Run', 'applyImport needs a run, or its uuid')
  const body = {}
  if (options.withdraw?.length) body[INTEGRATIONS.withdraw] = [...options.withdraw]
  if (options.delete?.length) body[INTEGRATIONS.delete] = [...options.delete]
  const client = requireClient()
  const applied = await send(client, 'POST', INTEGRATIONS.apply(uuid), { body: Object.keys(body).length ? body : undefined })
  const model = applied?.[INTEGRATIONS.changeset]?.[INTEGRATIONS.model] ?? options.run?.[INTEGRATIONS.changeset]?.[INTEGRATIONS.model]
  invalidate(client, (spec) => (model ? spec.schema === model : spec.list === true || spec.uuid != null))
  return applied
}

/**
 * Export entries to a file through an integration: the file, its media type, and the name the
 * engine gives it, for the person to save.
 *
 * ```js
 * const { file, name } = await exportFile({ integration, entities: picked })
 * const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name })
 * link.click()
 * ```
 *
 * @param {{ integration: object|string, entity?: string, entities?: string[], signal?: AbortSignal }} options -
 *   `entity` for a document's integration, `entities` for a list's
 * @returns {Promise<{ file: Blob, type: string, name: string|null }>}
 */
export async function exportFile({ integration, entity, entities, signal } = {}) {
  const uuid = uuidOf(integration)
  if (!uuid) throw UniwebError.invalid('No Integration', 'exportFile needs an integration, or its uuid')
  if (!entity && !entities?.length) throw UniwebError.invalid('No Entries', 'exportFile needs an entity, or entities')
  const body = entity ? { [INTEGRATIONS.entity]: entity } : { [INTEGRATIONS.entities]: [...entities] }
  const client = requireClient()
  return receiveFile(client, 'POST', INTEGRATIONS.exports(uuid), { body, signal })
}

/**
 * Send one entry now through an integration that sends by hand, `direction: 'send'`: an email to
 * each address the integration mails that may receive it, or a message to the system it posts to.
 * Where it goes is the integration's, set by the site's owner, never the page's. The engine queues
 * the messages and retries them.
 *
 * @param {{ integration: object|string, entity: string }} options - `integration`: one
 *   `listIntegrations` lists, or its uuid; `entity`: the entry, by its uuid, of the integration's type
 * @returns {Promise<{ queued: number }>} the messages queued
 * @throws {UniwebError} `rule` while no address the integration mails has accepted its mail;
 *   `invalid` for an entry of another type, or an integration that doesn't send by hand
 */
export async function sendEntry({ integration, entity } = {}) {
  const uuid = uuidOf(integration)
  if (!uuid) throw UniwebError.invalid('No Integration', 'sendEntry needs an integration, or its uuid')
  if (!entity) throw UniwebError.invalid('No Entry', 'sendEntry needs the entry, its uuid')
  const client = requireClient()
  const answer = await send(client, 'POST', INTEGRATIONS.send(uuid), { body: { [INTEGRATIONS.entity]: entity } })
  return { queued: Number(answer?.[INTEGRATIONS.queued] ?? 0) }
}

/**
 * The addresses the signed-in member controls that an integration asks to mail, each as the engine
 * lists it: `{ id, integration, integration_name, address, state }`. An integration that emails an
 * address other than its owner's asks it first: its holder claims the offer mailed to it
 * (`claimOffer`), then accepts the integration's mail, or unsubscribes.
 *
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'absent', recipients: object[] }>}
 */
export async function listRecipients({ signal } = {}) {
  const client = readingClient()
  if (!client) return { status: 'absent', recipients: [] }
  try {
    const body = await send(client, 'GET', RECIPIENTS.list, { signal })
    return { status: 'ready', recipients: Array.isArray(body?.[RECIPIENTS.rows]) ? body[RECIPIENTS.rows] : [] }
  } catch (error) {
    if (error.kind === 'auth') return { status: 'absent', recipients: [] }
    throw error
  }
}

async function answerRecipient(id, state, name) {
  if (id === undefined || id === null || id === '') throw UniwebError.invalid('No Address', `${name} needs the address's id, from listRecipients`)
  const client = requireClient()
  const answer = await send(client, 'PATCH', RECIPIENTS.answer(id), { body: { [RECIPIENTS.state]: state } })
  invalidate(client, (spec) => spec.recipients === true)
  return answer
}

/**
 * Accept an integration's mail at an address the member controls.
 *
 * @param {number|string} id - the row's id, from `listRecipients`
 * @returns {Promise<object>} the row, `state: 'active'`
 */
export function acceptRecipient(id) {
  return answerRecipient(id, RECIPIENTS.active, 'acceptRecipient')
}

/**
 * Stop an integration's mail to an address the member controls. Accepting again starts it again.
 *
 * @param {number|string} id - the row's id, from `listRecipients`
 * @returns {Promise<object>} the row, `state: 'unsubscribed'`
 */
export function unsubscribeRecipient(id) {
  return answerRecipient(id, RECIPIENTS.unsubscribed, 'unsubscribeRecipient')
}
