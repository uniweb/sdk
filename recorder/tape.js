/**
 * A tape: what a scenario asked an engine, and what the engine answered, step by step.
 *
 * A tape is the evidence for each engine fact the SDK relies on, and what its tests replay. It
 * keeps every request as sent and every answer as received, with two changes:
 *
 * - **Stand-ins for what changes between recordings**, so that recording again shows only what
 *   the engine changed: each uuid, each instant (kept in order), each row id, wherever it is,
 *   a request's path among them, each page's cursor, a file's hash, an address a scenario made
 *   for one recording, and each origin: the engine's own, and any other an answer names. A row id's stand-in is its kind's: an account and an
 *   entry with the same id get two.
 * - **No secret.** No request header is kept, a cookie only by its name, and a password, a code
 *   or a token by a placeholder.
 */

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
/** A file's hash, which is its id among an engine's files. */
const SHA256 = /\b[0-9a-f]{64}\b/g
/** A file's hash in base64, as an object store's checksum names it. */
const SHA256_BASE64 = /(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{43}=(?![A-Za-z0-9+/=])/g
/** An origin, in an address the engine gave, such as where it serves a file. */
const ORIGIN = /\bhttps?:\/\/[a-z0-9.-]+(?::\d+)?/gi
/** An address a scenario made for one recording (`address`), and the names an engine makes from it. */
const MADE_ADDRESS = /\bsdk-([a-z]+)-[0-9a-f]{8}(@example\.com)?\b/g
const INSTANT = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g
/** A deployment's setting the engine names in prose, such as what an address must be one of: no tape's concern. */
const SETTING_IN_PROSE = /\b[A-Z][A-Z0-9]+_[A-Z0-9_]{2,}\b/g

/**
 * A key whose integer value is one of the engine's own row ids: `id`, `…_id`, `…_by`, a move's
 * `position: { after }`, the item it lands after, and a page's cursor when it is a number, `next`
 * and the `after` that passes it back.
 */
const ROW_ID = /^(?:id|after|next|.+_id|.+_by)$/
const isRowId = (key, value) => key != null && ROW_ID.test(key) && Number.isInteger(value) && value >= 0
/** A key whose value is an address carrying a one-time token as its last segment, such as a checkout's. */
const TOKEN_ADDRESS = /^(?:checkout_url)$/
/** A key whose value is a page's cursor: opaque, and made from what changes between recordings. */
const CURSOR = /^(?:next_cursor|cursor|next)$/
/** The parameter that passes a `next` back. Elsewhere `after` is any value, such as a changed field's, so it is a cursor only where an answer gave it. */
const PASSED_BACK = 'after'
const isCursor = (key, value, on) => key !== null && (CURSOR.test(key) || (key === PASSED_BACK && on.isCursor(value)))
/** A key whose value holds a cursor for each question an answer pages, under the question's own key. */
const CURSORS = 'cursors'
/** A row id the engine names in prose, after the noun it identifies: `entity 1796`, `section 55`. */
const ROW_ID_IN_PROSE = /\b(entity|section|item|model|unit|account|owner|team|invitation|offering|subscription) (\d+)(?![\w-])/g

/** What a request to a sign-in route may carry that no tape keeps. */
const REQUEST_SECRETS = new Set(['password', 'new_password', 'current_password', 'code', 'token', 'challenge_token', 'two_factor_code'])
/** What a request's body may carry outside the sign-in routes that no tape keeps. */
const ANYWHERE_SECRETS = new Set(['password', 'new_password', 'current_password', 'token', 'challenge_token', 'two_factor_code'])
/** What an answer may carry that no tape keeps. */
const ANSWER_SECRETS = new Set(['token', 'access_token', 'refresh_token', 'csrf_token', 'secret', 'challenge_token', 'client_secret', 'publishable_key', 'otpauth_uri', 'otpauth_url'])
/** An address on another origin signed for an object store, its bucket the first segment of its path. */
const SIGNED_IN_A_BUCKET = /(\{origin-\d+\})\/[^/?#\s"]+(\/[^\s"]*[?&]X-Amz-)/g
const KEPT_HEADERS = ['content-type', 'cache-control', 'location', 'content-disposition', 'x-uniweb-error']
const REDACTED = '<redacted>'

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function redact(value, secrets) {
  if (Array.isArray(value)) return value.map((v) => redact(v, secrets))
  if (!isMap(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, secrets.has(k) && v != null ? REDACTED : redact(v, secrets)]),
  )
}

/** Each address carrying a one-time token, with the token taken out. */
function tokenAddresses(value) {
  if (Array.isArray(value)) return value.map(tokenAddresses)
  if (!isMap(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, TOKEN_ADDRESS.test(k) && typeof v === 'string' ? v.replace(/\/[^/?#]+(?=[?#]|$)/, `/${REDACTED}`) : tokenAddresses(v)]),
  )
}

/** A query parameter of an address the engine signed, such as a presigned upload's: its signing. */
const SIGNING = /signature|credential|token|security|key|date|expires/i

/**
 * An answer's signed addresses, their signing taken out: it is the bearer's alone, and new each
 * recording, as a request's is (`tapeOf`).
 */
function signedAddresses(value) {
  if (Array.isArray(value)) return value.map(signedAddresses)
  if (isMap(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, signedAddresses(v)]))
  if (typeof value !== 'string' || !/^https?:\/\/[^?#\s]+\?/i.test(value)) return value
  const url = new URL(value)
  let signed = false
  for (const key of [...url.searchParams.keys()]) {
    if (SIGNING.test(key)) {
      url.searchParams.set(key, REDACTED)
      signed = true
    }
  }
  return signed ? url.href : value
}

function keptHeaders(headers, origin) {
  const out = {}
  for (const name of KEPT_HEADERS) if (headers[name] != null) out[name] = headers[name]
  // A cookie by its name only; a name made for one flow, as a sign-in's, ends in its own hex.
  if (headers['set-cookie']?.length) out['set-cookie'] = headers['set-cookie'].map((line) => line.split('=')[0].trim().replace(/[0-9a-f]{12,}$/, '{flow}'))
  if (out.location) out.location = elsewhere(out.location, origin)
  return out
}

/**
 * A redirect to another origin, such as a sign-in provider's, with each value in its query
 * redacted: a flow's state, a challenge, a client's id. Its keys stay, and a redirect back to the
 * engine's own origin stays whole, since what it carries is the engine's answer.
 */
function elsewhere(location, origin) {
  let url
  try {
    url = new URL(location, origin)
  } catch {
    return location
  }
  if (!origin || url.origin === new URL(origin).origin) return location
  for (const key of [...url.searchParams.keys()]) url.searchParams.set(key, REDACTED)
  return url.href
}

/** Account ids, under whatever key: an owner, a granter, an actor, a recipient. */
const ACCOUNT_KEY = /^(?:owner_id|account_id|actor_account_id|recipient_account_id|.+_by)$/

/**
 * The kind of row an id names, so that two kinds of row whose ids are the same number get their own
 * stand-ins: by its key (`owner_id`, `item_id`), and a bare `id` by what holds it.
 */
function familyOf(key, holder) {
  // A page's cursor, as a number: the `next` an answer gives and the `after` a request passes back,
  // which names a type or a limit beside it, as a move's `position: { after }` never does.
  if (key === 'next' || (key === 'after' && holder && ('model' in holder || 'limit' in holder))) return 'page'
  if (ACCOUNT_KEY.test(key)) return 'account'
  if (key === 'after' || key === 'item_id' || key === 'parent_item_id') return 'item'
  if (key === 'section_id' || key === 'parent_section_id') return 'section'
  if (key === 'referent_id') return holder?.referent_kind ?? 'referent'
  if (key !== 'id') return key.replace(/_id$/, '')
  if (holder) {
    if ('section_id' in holder && 'data' in holder) return 'item'
    if ('recipient_account_id' in holder) return 'notification'
    if ('is_brief' in holder || 'parent_section_id' in holder) return 'section'
    if ('depth' in holder && 'handle' in holder) return 'unit'
    if ('brief' in holder || 'model_name' in holder) return 'entity'
    if ('version' in holder && 'name' in holder) return 'model'
    if ('charge_kind' in holder && 'price' in holder) return 'offering'
    if ('invited_by' in holder || 'invited_by_account_id' in holder) return 'invitation'
    if ('offered_by' in holder) return 'offer'
    if ('cancel_at_period_end' in holder) return 'subscription'
  }
  return 'row'
}

/** The kind of row a path's id names, by the segment before it: `/notifications/7/read`, `/grants/{entry}/7`. */
function pathFamilyOf(segments, at) {
  const before = segments[at - 1]
  if (before === 'notifications') return 'notification'
  if (before === 'teams') return 'team'
  if (before === 'subscriptions') return 'subscription'
  if (before === 'invitations') return 'invitation'
  if (before === 'offers') return 'offer'
  if (segments[at - 2] === 'grants') return 'account'
  return 'row'
}

/** The kind of row a noun in prose names: `entity 1796`. */
const proseFamilyOf = (noun) => (noun === 'owner' ? 'account' : noun)

/** A path with each row id among its segments replaced by `swap(id, family)`. */
function pathIds(path, swap) {
  const segments = path.split('/')
  return segments.map((segment, at) => (/^\d+$/.test(segment) && at > 0 ? swap(Number(segment), pathFamilyOf(segments, at)) : segment))
}

/** Every string, row id and cursor in `value`, in the order a reader meets them. */
/** A refusal's `key`, the id of the row its `kind` names, as a string of digits. */
const isKeyedId = (key, value, holder) => key === 'key' && typeof holder?.kind === 'string' && /^\d+$/.test(value)

function visit(value, on, key = null, holder = null) {
  if (typeof value === 'string') {
    if (isCursor(key, value, on)) return on.cursor(value)
    if (isKeyedId(key, value, holder)) return on.rowId(Number(value), holder.kind)
    if (key === 'path') pathIds(value, (n, family) => on.rowId(n, family))
    return on.string(value)
  }
  if (typeof value === 'number') {
    if (isRowId(key, value)) on.rowId(value, familyOf(key, holder))
    return
  }
  if (Array.isArray(value)) return value.forEach((v) => visit(v, on, key, holder))
  if (isMap(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (key === CURSORS && typeof v === 'string') on.cursor(v)
      else visit(v, on, k, value)
    }
  }
}

function rewrite(value, on, key = null, holder = null) {
  if (typeof value === 'string') {
    if (isCursor(key, value, on)) return on.cursor(value)
    if (isKeyedId(key, value, holder)) return String(on.rowId(Number(value), holder.kind))
    const out = on.string(value)
    return key === 'path' ? pathIds(out, (n, family) => String(on.rowId(n, family))).join('/') : out
  }
  if (typeof value === 'number') return isRowId(key, value) ? on.rowId(value, familyOf(key, holder)) : value
  if (Array.isArray(value)) return value.map((v) => rewrite(v, on, key, holder))
  if (isMap(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, key === CURSORS && typeof v === 'string' ? on.cursor(v) : rewrite(v, on, k, value)]),
    )
  }
  return value
}

const pad = (n, width) => String(n).padStart(width, '0')

/** The `n`th uuid's stand-in, shaped as a UUIDv7. */
function uuidStandIn(n) {
  return `00000000-0000-7000-8000-${pad(n.toString(16), 12)}`
}

/**
 * The stand-in for an instant, `rank` seconds after the start of 2026, in the original's shape: its
 * zone as written, and a fraction of six digits where it has one, since an engine trims a
 * fraction's trailing zeros and its width says nothing.
 */
function instantStandIn(original, rank) {
  const at = new Date(Date.UTC(2026, 0, 1) + rank * 1000)
  const date = `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1, 2)}-${pad(at.getUTCDate(), 2)}`
  const time = `${pad(at.getUTCHours(), 2)}:${pad(at.getUTCMinutes(), 2)}:${pad(at.getUTCSeconds(), 2)}`
  const fraction = original.match(/\.(\d+)/)?.[1]
  const zone = original.match(/(Z|[+-]\d{2}:\d{2})$/)[1]
  return `${date}T${time}${fraction ? '.000000' : ''}${zone}`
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
    const signIn = request.path?.startsWith('/auth') ?? false
    const req = { method: request.method }
    if (request.path !== undefined) req.path = request.path
    if (request.url !== undefined) {
      // An address the engine gave: a signature or a credential in its query is the bearer's alone,
      // and so are a sign-in flow's state and a provider's code.
      const url = new URL(request.url)
      for (const key of [...url.searchParams.keys()]) {
        if (SIGNING.test(key) || /^state$|^code$/i.test(key)) url.searchParams.set(key, REDACTED)
      }
      req.url = url.href
      if (request.bytes !== undefined) req.bytes = request.bytes
      if (request.headers?.length) req.headers = request.headers
    }
    if (request.query && Object.keys(request.query).length) req.query = redact(request.query, new Set(['token']))
    // A password or a one-time token is secret wherever it is sent; a code only on the sign-in routes,
    // since elsewhere one may be a coupon's.
    if (request.body !== undefined) req.body = redact(request.body, signIn ? REQUEST_SECRETS : ANYWHERE_SECRETS)
    // A file sent as it is, such as an import's: test data, kept with its media type. Bytes sent to
    // a route, such as a request too large to keep, by their length and type.
    if (request.text !== undefined) {
      req.text = request.text
      if (request.type) req.type = request.type
    }
    if (request.url === undefined && request.bytes !== undefined) {
      req.bytes = request.bytes
      if (request.type) req.type = request.type
    }
    if (request.as) req.as = request.as
    if (request.csrf === false) req.csrf = false
    const res = { status: response.status, headers: keptHeaders(response.headers, origin) }
    if (response.body !== undefined) res.body = signedAddresses(tokenAddresses(redact(response.body, ANSWER_SECRETS)))
    // A file read back from its address: its bytes, which are test data.
    if (response.base64) res.base64 = response.base64
    return { label, request: req, response: res }
  })

  const uuids = new Map()
  const instants = new Map()
  const rowIds = new Map()
  const cursors = new Map()
  const idKey = (n, family) => `${family}:${n}`
  const hashes = new Map()
  const origins = new Map()
  // The engine's own origin is `{origin}`; every other one it names is `{origin-2}`, `{origin-3}`. An
  // address signed for an object store names its bucket first in its path: `{bucket}`, as the origin
  // is a stand-in, since a bucket is where a deployment keeps files and no tape's concern.
  const withOrigin = (s) =>
    (origin ? s.split(origin).join('{origin}') : s)
      .replace(ORIGIN, (found) => {
        if (!origins.has(found)) origins.set(found, `{origin-${origins.size + 2}}`)
        return origins.get(found)
      })
      .replace(SIGNED_IN_A_BUCKET, '$1/{bucket}$2')
  const note = (n, family) => {
    if (!rowIds.has(idKey(n, family))) rowIds.set(idKey(n, family), rowIds.size + 1)
  }
  visit(cleaned, {
    string: (s) => {
      for (const h of s.match(SHA256) || []) if (!hashes.has(h)) hashes.set(h, pad((hashes.size + 1).toString(16), 64))
      for (const u of withOrigin(s).match(UUID) || []) {
        const lower = u.toLowerCase()
        if (!uuids.has(lower)) uuids.set(lower, uuidStandIn(uuids.size + 1))
      }
      for (const i of s.match(INSTANT) || []) instants.set(i, null)
      for (const [, noun, n] of s.matchAll(ROW_ID_IN_PROSE)) note(Number(n), proseFamilyOf(noun))
    },
    rowId: note,
    cursor: (c) => {
      if (!cursors.has(c)) cursors.set(c, `cursor-${cursors.size + 1}`)
    },
    isCursor: (c) => cursors.has(c),
  })
  // Instants keep their order: the earliest gets the first stand-in.
  ;[...instants.keys()]
    .sort((a, b) => Date.parse(a) - Date.parse(b) || (a < b ? -1 : a > b ? 1 : 0))
    .forEach((original, rank) => instants.set(original, instantStandIn(original, rank)))

  const standIns = rewrite(cleaned, {
    string: (s) =>
      withOrigin(s)
        .replace(MADE_ADDRESS, (all, tag, domain) => `${tag}${domain ?? ''}`)
        .replace(SHA256, (h) => hashes.get(h) ?? h)
        .replace(SHA256_BASE64, (b) => {
          // A hash the tape holds in hex as well takes the same stand-in, in base64.
          const standIn = hashes.get(Buffer.from(b, 'base64').toString('hex'))
          return standIn ? Buffer.from(standIn, 'hex').toString('base64') : b
        })
        .replace(UUID, (u) => uuids.get(u.toLowerCase()))
        .replace(INSTANT, (i) => instants.get(i))
        .replace(SETTING_IN_PROSE, '{setting}')
        .replace(ROW_ID_IN_PROSE, (all, noun, n) => {
          const key = idKey(Number(n), proseFamilyOf(noun))
          return rowIds.has(key) ? `${noun} ${rowIds.get(key)}` : all
        }),
    rowId: (n, family) => rowIds.get(idKey(n, family)),
    cursor: (c) => cursors.get(c),
    isCursor: (c) => cursors.has(c),
  })
  // A file read back from its address: its bytes, with each uuid a scenario wrote into them stood in
  // as it is everywhere else, which keeps their length.
  for (const { response } of standIns) {
    if (response.base64 === undefined) continue
    const bytes = Buffer.from(response.base64, 'base64')
      .toString('latin1')
      .replace(UUID, (u) => {
        const lower = u.toLowerCase()
        if (!uuids.has(lower)) uuids.set(lower, uuidStandIn(uuids.size + 1))
        return uuids.get(lower)
      })
    response.base64 = Buffer.from(bytes, 'latin1').toString('base64')
  }
  return standIns
}
