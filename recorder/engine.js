/**
 * The recorder's side of an engine: who it signs in as, and each call a scenario makes.
 */
import { randomBytes } from 'node:crypto'

/** Methods that change state, which a cookie-authenticated engine takes only with its CSRF header. */
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const CSRF_HEADER = 'x-uniweb-csrf'

/** A `fetch` that keeps the cookies an engine sets, as a browser does for its own origin. */
export function cookieJar() {
  const jar = new Map()
  async function send(url, init = {}) {
    const headers = { ...(init.headers || {}) }
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    const res = await fetch(url, { ...init, headers, redirect: 'manual' })
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(';')
      const eq = pair.indexOf('=')
      if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim())
    }
    return res
  }
  return { send, holds: () => jar.size > 0 }
}

/**
 * Sign a jar in: by a URL whose answer sets the session (a local engine's own sign-in for its
 * demo people), or by a sign-in body posted to the engine's `/auth/login`.
 */
export async function signIn(jar, { url, login, base }) {
  if (url) await jar.send(url)
  else if (login) {
    await jar.send(`${base}/auth/login`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', [CSRF_HEADER]: '1' },
      body: JSON.stringify(login),
    })
  }
  if (!jar.holds()) throw new Error('signing in set no cookie')
}

/** A UUIDv7, as a caller mints an entry's or an item's own uuid. */
export function uuidv7() {
  const bytes = randomBytes(16)
  const ms = BigInt(Date.now())
  for (let i = 0; i < 6; i++) bytes[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn)
  bytes[6] = (bytes[6] & 0x0f) | 0x70
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * What a scenario is handed: `call` makes one request and records it, and returns the answer
 * as received, so a later step can use what an earlier one was given.
 *
 * @param {{ base: string, jars: Record<string, ReturnType<typeof cookieJar>> }} engine
 */
export function scenarioContext({ base, jars }) {
  const steps = []
  const notes = []
  async function call(label, method, path, { query, body, as = 'member', csrf = true } = {}) {
    const url = new URL(base + path)
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v))
    const headers = { accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (csrf && UNSAFE.has(method)) headers[CSRF_HEADER] = '1'
    const jar = as === 'anonymous' ? null : jars[as]
    if (as !== 'anonymous' && !jar) throw new Error(`no ${as} account to call as`)
    const init = { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' }
    const res = await (jar ? jar.send(url, init) : fetch(url, init))
    const text = await res.text()
    let parsed
    if (text) {
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = text
      }
    }
    const answerHeaders = Object.fromEntries(res.headers.entries())
    answerHeaders['set-cookie'] = res.headers.getSetCookie?.() ?? []
    steps.push({
      label,
      request: { method, path, query, body, as: as === 'member' ? undefined : as, csrf: csrf ? undefined : false },
      response: { status: res.status, headers: answerHeaders, body: parsed },
    })
    return { status: res.status, body: parsed }
  }
  return { call, note: (text) => notes.push(text), uuid: uuidv7, steps, notes }
}
