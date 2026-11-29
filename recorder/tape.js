/**
 * A tape: what a scenario asked an engine, and what the engine answered, step by step.
 *
 * A tape is the evidence for each engine fact the SDK relies on, and what its tests replay. It
 * keeps every request as sent and every answer as received, with two changes:
 *
 * - **Stand-ins for what changes between recordings**, so that recording again shows only what
 *   the engine changed: each uuid, each instant (kept in order), each row id, wherever it is,
 *   a request's path among them, each page's cursor, and the engine's own origin.
 * - **No secret.** No request header is kept, a cookie only by its name, and a password, a code
 *   or a token by a placeholder.
 */

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
const INSTANT = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g

/**
 * A key whose integer value is one of the engine's own row ids: `id`, `…_id`, `…_by`, and a move's
 * `position: { after }`, the item it lands after.
 */
const ROW_ID = /^(?:id|after|.+_id|.+_by)$/
const isRowId = (key, value) => key != null && ROW_ID.test(key) && Number.isInteger(value) && value >= 0
/** A key whose value is a page's cursor: opaque, and made from what changes between recordings. */
const CURSOR = /^(?:next_cursor|cursor)$/
/** A row id as a segment of a request's path: `/notifications/1796/read`. */
const PATH_ROW_ID = /(?<=\/)(\d+)(?=\/|$)/g
/** A row id the engine names in prose, after the noun it identifies: `entity 1796`, `section 55`. */
const ROW_ID_IN_PROSE = /\b(entity|section|item|model|unit|account|owner|team) (\d+)(?![\w-])/g

/** What a request to a sign-in route may carry that no tape keeps. */
const REQUEST_SECRETS = new Set(['password', 'new_password', 'current_password', 'code', 'token', 'challenge_token', 'two_factor_code'])
/** What an answer may carry that no tape keeps. */
const ANSWER_SECRETS = new Set(['token', 'access_token', 'refresh_token', 'csrf_token', 'secret', 'challenge_token'])
const KEPT_HEADERS = ['content-type', 'cache-control', 'location']
const REDACTED = '<redacted>'

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function redact(value, secrets) {
  if (Array.isArray(value)) return value.map((v) => redact(v, secrets))
  if (!isMap(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, secrets.has(k) && v != null ? REDACTED : redact(v, secrets)]),
  )
}

function keptHeaders(headers) {
  const out = {}
  for (const name of KEPT_HEADERS) if (headers[name] != null) out[name] = headers[name]
  if (headers['set-cookie']?.length) out['set-cookie'] = headers['set-cookie'].map((line) => line.split('=')[0].trim())
  return out
}

/** Every string and every row id in `value`, in the order a reader meets them. */
function visit(value, onString, onRowId, key = null, onCursor = () => {}) {
  if (typeof value === 'string') {
    if (key !== null && CURSOR.test(key)) return onCursor(value)
    if (key === 'path') for (const [, n] of value.matchAll(PATH_ROW_ID)) onRowId(Number(n))
    return onString(value)
  }
  if (typeof value === 'number') {
    if (isRowId(key, value)) onRowId(value)
    return
  }
  if (Array.isArray(value)) return value.forEach((v) => visit(v, onString, onRowId, key, onCursor))
  if (isMap(value)) for (const [k, v] of Object.entries(value)) visit(v, onString, onRowId, k, onCursor)
}

function rewrite(value, onString, onRowId, key = null, onCursor = (v) => v) {
  if (typeof value === 'string') {
    if (key !== null && CURSOR.test(key)) return onCursor(value)
    const out = onString(value)
    return key === 'path' ? out.replace(PATH_ROW_ID, (n) => String(onRowId(Number(n)))) : out
  }
  if (typeof value === 'number') {
    return isRowId(key, value) ? onRowId(value) : value
  }
  if (Array.isArray(value)) return value.map((v) => rewrite(v, onString, onRowId, key, onCursor))
  if (isMap(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v, onString, onRowId, k, onCursor)]))
  }
  return value
}

const pad = (n, width) => String(n).padStart(width, '0')

/** The `n`th uuid's stand-in, shaped as a UUIDv7. */
function uuidStandIn(n) {
  return `00000000-0000-7000-8000-${pad(n.toString(16), 12)}`
}

/** The stand-in for an instant, `rank` seconds after the start of 2026, in the original's shape. */
function instantStandIn(original, rank) {
  const at = new Date(Date.UTC(2026, 0, 1) + rank * 1000)
  const date = `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1, 2)}-${pad(at.getUTCDate(), 2)}`
  const time = `${pad(at.getUTCHours(), 2)}:${pad(at.getUTCMinutes(), 2)}:${pad(at.getUTCSeconds(), 2)}`
  const fraction = original.match(/\.(\d+)/)?.[1]
  const zone = original.match(/(Z|[+-]\d{2}:\d{2})$/)[1]
  return `${date}T${time}${fraction ? `.${'0'.repeat(fraction.length)}` : ''}${zone}`
}

/**
 * The tape of one scenario's steps: secrets taken out, then each value that changes between
 * recordings replaced by its stand-in.
 *
 * @param {Array<{ label: string, request: object, response: object }>} steps - as recorded
 * @param {{ origin: string }} engine - the origin the engine answered from
 * @returns {Array<object>}
 */
export function tapeOf(steps, { origin }) {
  const cleaned = steps.map(({ label, request, response }) => {
    const signIn = request.path.startsWith('/auth')
    const req = { method: request.method, path: request.path }
    if (request.query && Object.keys(request.query).length) req.query = redact(request.query, new Set(['token']))
    if (request.body !== undefined) req.body = signIn ? redact(request.body, REQUEST_SECRETS) : request.body
    if (request.as) req.as = request.as
    if (request.csrf === false) req.csrf = false
    const res = { status: response.status, headers: keptHeaders(response.headers) }
    if (response.body !== undefined) res.body = redact(response.body, ANSWER_SECRETS)
    return { label, request: req, response: res }
  })

  const uuids = new Map()
  const instants = new Map()
  const rowIds = new Map()
  const cursors = new Map()
  const onCursor = (c) => {
    if (!cursors.has(c)) cursors.set(c, `cursor-${cursors.size + 1}`)
  }
  const withOrigin = (s) => (origin ? s.split(origin).join('{origin}') : s)
  visit(
    cleaned,
    (s) => {
      for (const u of withOrigin(s).match(UUID) || []) {
        const lower = u.toLowerCase()
        if (!uuids.has(lower)) uuids.set(lower, uuidStandIn(uuids.size + 1))
      }
      for (const i of s.match(INSTANT) || []) instants.set(i, null)
      for (const [, , n] of s.matchAll(ROW_ID_IN_PROSE)) {
        if (!rowIds.has(Number(n))) rowIds.set(Number(n), rowIds.size + 1)
      }
    },
    (n) => {
      if (!rowIds.has(n)) rowIds.set(n, rowIds.size + 1)
    },
    null,
    onCursor,
  )
  // Instants keep their order: the earliest gets the first stand-in.
  ;[...instants.keys()]
    .sort((a, b) => Date.parse(a) - Date.parse(b) || (a < b ? -1 : a > b ? 1 : 0))
    .forEach((original, rank) => instants.set(original, instantStandIn(original, rank)))

  return rewrite(
    cleaned,
    (s) =>
      withOrigin(s)
        .replace(UUID, (u) => uuids.get(u.toLowerCase()))
        .replace(INSTANT, (i) => instants.get(i))
        .replace(ROW_ID_IN_PROSE, (all, noun, n) => (rowIds.has(Number(n)) ? `${noun} ${rowIds.get(Number(n))}` : all)),
    (n) => rowIds.get(n),
    null,
    (c) => cursors.get(c),
  )
}
