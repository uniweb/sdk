/**
 * The site's one client, and the request every operation makes through it. No React.
 *
 * The client holds the site's state for the whole visit: the session and who is listening to it,
 * the reads in flight, the cache keys written for the current viewer, each type's definition, each
 * item's token, and the entries deleted. It lives in `uniweb.api`, the slot `@uniweb/core` declares on the site's singleton,
 * so every copy of the SDK on the page finds the same one, and a host that renders several sites
 * in one process has one for each. Every operation is a function of its own module, so a
 * foundation bundles only the operations it uses.
 */
import { getUniweb, resolveService } from '@uniweb/core'
import { CSRF_HEADER, UNSAFE } from './engine.js'
import { UniwebError } from './errors.js'
import { composeUrl, isCrossOrigin, readBody } from './http.js'

/**
 * The site service the engine is reached through, its address the host's to give. Declared beside
 * the call that resolves it: a foundation's build claims `backend` from that call, reading a name
 * held in a constant only where the module that calls declares it (`derive-supports.js`,
 * `@uniweb/build`).
 */
const SERVICE = 'backend'

export const ANONYMOUS = Object.freeze({ status: 'anonymous', viewer: null, error: null })
export const LOADING = Object.freeze({ status: 'loading', viewer: null, error: null })

/**
 * The base every request is made against: the engine's route space, as the host gives it for the
 * site's `backend` service, else as the site names it itself. `null` for a site with no engine,
 * the ordinary case.
 *
 * @param {object|null} website
 * @returns {string|null}
 */
export function engineBase(website) {
  return website ? resolveService(website, SERVICE).url || null : null
}

/** The site's state, shared by every copy of the SDK on the page. */
class Client {
  constructor(uniweb) {
    this.uniweb = uniweb
    /** A `fetch` to use instead of the global one: a test's, or a tool's with a cookie jar. */
    this.fetchFn = null
    this.session = engineBase(uniweb.activeWebsite) ? LOADING : ANONYMOUS
    this.probing = null
    this.listeners = new Set()
    this.inflight = new Map()
    /** The cache keys written for the current viewer, each with what it holds. */
    this.keys = new Map()
    /** Each type's definition as the engine answered it, by its full name and language. */
    this.definitions = new Map()
    /** Each item's token and how it was last read (`ledger.js`), made when first needed. */
    this.ledger = null
    /** The entries deleted during the visit, which read as `absent` from then on. */
    this.gone = new Set()
    /** The code a confirmation of who the viewer is waits on, kept out of the page. */
    this.elevationChallenge = null
    /** The code a sign-in by email waits on, kept out of the page. */
    this.signInChallenge = null
    /** The second factor a sign-in waits on, kept out of the page. */
    this.factorChallenge = null
    /** A provider's answer the page came back with, read once for every component that asks. */
    this.providerAnswers = { signIn: undefined, elevation: undefined }
    /** The viewer's conversations with the site's agent, by the name each page gives one (`conversation.js`), made when first needed. */
    this.conversations = null
  }

  /** The site, read at use, so the editor's rebuild of it needs nothing here. */
  get website() {
    return this.uniweb.activeWebsite ?? null
  }

  get base() {
    return engineBase(this.website)
  }
}

/**
 * The site's client, made the first time one is needed. `null` with no runtime, which every
 * operation reads as a site with no engine.
 *
 * @returns {Client|null}
 */
export function getClient() {
  const uniweb = getUniweb()
  if (!uniweb) return null
  uniweb.api ??= new Client(uniweb)
  return uniweb.api
}

/**
 * The client a read asks through, or `null` where it would ask nothing: a site with no engine, or
 * a viewer known to be signed out, since a site's engine reads nothing to a visitor.
 */
export function readingClient() {
  const client = getClient()
  return client && client.base !== null && client.session.status !== 'anonymous' ? client : null
}

/** Tell the site's tracking what only the client sees, a sign-in or a sign-up, where it counts that event. */
export function report(client, event, name) {
  const tracking = client.uniweb?.tracking
  if (tracking?.arms?.(event)) tracking.track(event, { name })
}

/** The site's client, or the error an operation throws on a page with no runtime. */
export function requireClient() {
  const client = getClient()
  if (!client) throw UniwebError.disabled()
  return client
}

/** Replace the session and wake whoever listens. The same snapshot again changes nothing. */
export function setSession(client, next) {
  const current = client.session
  const viewer = next.viewer ?? null
  const error = next.error ?? null
  if (current.status === next.status && current.viewer === viewer && current.error === error) return current
  client.session = Object.freeze({ status: next.status, viewer, error })
  for (const listener of client.listeners) listener()
  return client.session
}

/** Listen to the session; the answer stops listening. */
export function subscribe(client, listener) {
  client.listeners.add(listener)
  return () => client.listeners.delete(listener)
}

/** What scopes a cache key to the current viewer. */
export function viewerKey(client) {
  return client.session.viewer?.account?.uuid ?? 'anonymous'
}

/** Drop what was read for the current viewer: their reads, definitions, tokens and conversations leave memory. */
export function forgetViewer(client) {
  const store = client.website?.dataStore
  for (const key of client.keys.keys()) {
    store?.delete(key)
    client.inflight.delete(key)
  }
  client.keys.clear()
  client.definitions.clear()
  client.ledger = null
  for (const conversation of client.conversations?.values() ?? []) conversation.stop()
  client.conversations = null
  client.elevationChallenge = null
  client.signInChallenge = null
  client.factorChallenge = null
}

/**
 * One request to the site's engine, and the only place a URL is made.
 *
 * It sends `Accept: application/json`, a JSON body when one is given, and the CSRF header on a
 * write; credentials go with it only to another origin. An answer that isn't a success becomes a
 * `UniwebError`, and a `401` means the session ended, unless the caller says it is an answer about
 * credentials offered (`onUnauthorized: 'ignore'`).
 *
 * @param {Client} client
 * @param {string} method
 * @param {string} path - a route of the engine's (`/entities`)
 * @param {object} [options]
 * @param {object} [options.query]
 * @param {*} [options.body]
 * @param {AbortSignal} [options.signal]
 * @param {'session-lost'|'ignore'} [options.onUnauthorized]
 * @returns {Promise<*>} the answer's body
 * @throws {UniwebError}
 */
export async function send(client, method, path, { onUnauthorized = 'session-lost', ...options } = {}) {
  const res = await exchange(client, method, path, options)
  if (res.ok) return readBody(res)
  throw await refusal(client, res, onUnauthorized)
}

/**
 * One request whose answer is a file, such as an export: the file, its media type and the name the
 * engine gives it.
 *
 * @returns {Promise<{ file: Blob, type: string, name: string|null }>}
 */
export async function receiveFile(client, method, path, { onUnauthorized = 'session-lost', ...options } = {}) {
  const res = await exchange(client, method, path, options)
  if (!res.ok) throw await refusal(client, res, onUnauthorized)
  const type = res.headers.get('content-type') || 'application/octet-stream'
  return { file: await res.blob(), type, name: fileNameOf(res.headers.get('content-disposition')) }
}

/**
 * One request whose answer streams, such as the agent's reply: the answer with its body unread, for
 * the caller to read as it comes. A refusal is a `UniwebError`, as `send` makes it.
 *
 * @param {Client} client
 * @param {string} method
 * @param {string} path
 * @param {{ body?: *, signal?: AbortSignal, accept: string, onUnauthorized?: 'session-lost'|'ignore' }} options -
 *   `accept`: the media type the stream comes as
 * @returns {Promise<Response>}
 * @throws {UniwebError}
 */
export async function receiveStream(client, method, path, { onUnauthorized = 'session-lost', ...options }) {
  const res = await exchange(client, method, path, options)
  if (!res.ok) throw await refusal(client, res, onUnauthorized)
  return res
}

/**
 * The request itself: JSON for a body, or a file sent as it is with its media type. It accepts JSON
 * unless the caller names what it accepts.
 */
async function exchange(client, method, path, { query, body, file, type, signal, accept = 'application/json' } = {}) {
  const base = client.base
  if (base === null) throw UniwebError.disabled()
  const fetchFn = client.fetchFn ?? globalThis.fetch
  const init = {
    method,
    signal,
    credentials: isCrossOrigin(base) ? 'include' : 'same-origin',
    headers: { accept },
  }
  if (UNSAFE.has(method)) init.headers[CSRF_HEADER] = '1'
  if (file !== undefined) {
    init.headers['content-type'] = type || 'application/octet-stream'
    init.body = file
  } else if (body !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  try {
    return await fetchFn(composeUrl(base, path, query), init)
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw UniwebError.unreachable(cause)
  }
}

/** A refused answer as a `UniwebError`; a session the engine no longer knows is ended here too. */
async function refusal(client, res, onUnauthorized) {
  const answer = await readBody(res)
  if (res.status === 401 && onUnauthorized === 'session-lost' && client.session.status === 'authenticated') {
    forgetViewer(client)
    setSession(client, ANONYMOUS)
  }
  return UniwebError.fromAnswer(res.status, answer)
}

/** The file name a `Content-Disposition` gives, `filename*` first. */
function fileNameOf(header) {
  if (!header) return null
  const extended = /filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(header)
  if (extended) {
    try {
      return decodeURIComponent(extended[1].trim())
    } catch {
      return extended[1].trim()
    }
  }
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(header)
  return plain ? (plain[1] ?? plain[2]).trim() : null
}

