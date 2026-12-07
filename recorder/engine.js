/**
 * The recorder's side of an engine: who it signs in as, and each call a scenario makes.
 */
import { CSRF_HEADER, UNSAFE } from '../src/engine.js'
import { uuidv7 } from '../src/uuid.js'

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

const JSON_HEADERS = { accept: 'application/json', 'content-type': 'application/json', [CSRF_HEADER]: '1' }

/**
 * Where the engine's mail is read: a URL answering the messages sent to an address as
 * `{ messages: [{ to, subject, text }] }`, with `{to}` standing for the address. A local engine
 * keeps the mail it would send for this. Nothing here prints a message: it holds codes and links.
 *
 * @param {string|undefined} template
 */
export function mailboxOf(template) {
  if (!template) return null
  const read = async (to) => {
    const res = await fetch(template.replace('{to}', encodeURIComponent(to)), { headers: { accept: 'application/json' } })
    return ((await res.json()).messages ?? []).map((m) => `${m.subject ?? ''}\n${m.text ?? ''}`)
  }
  return {
    /** What has been sent to an address so far, to tell a new message from them. */
    seen: async (to) => new Set(await read(to)),
    /** The first capture of `pattern` in a message to `to` not among `seen`, waiting a little for it. */
    async mailed(to, pattern, { seen = new Set() } = {}) {
      for (let i = 0; i < 20; i++) {
        const fresh = (await read(to)).find((message) => !seen.has(message) && pattern.test(message))
        if (fresh) return fresh.match(pattern)[1]
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
      throw new Error(`no new mail to ${to} matching ${pattern}`)
    },
  }
}

/** The code an engine mails for a sign-in or a confirmation: its digits, on a line of their own. */
export const MAILED_CODE = /code:\s*(\d{6,10})\b/

/**
 * Sign a jar in: by a URL whose answer sets the session (a local engine's own sign-in for its
 * demo people); by a sign-in body posted to the engine's `/auth/login`; or by a code the engine
 * mails to an address, read from the mailbox.
 */
export async function signIn(jar, { url, login, code, base, mailbox }) {
  if (url) await jar.send(url)
  else if (login) await jar.send(`${base}/auth/login`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(login) })
  else if (code) {
    if (!mailbox) throw new Error(`signing in ${code} by a code needs --mailbox`)
    const seen = await mailbox.seen(code)
    const ask = () => jar.send(`${base}/auth/email-code/request`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ email: code }) })
    let asked = await ask()
    let answer = await asked.json()
    if (asked.status === 429 && answer.retry_after_seconds != null) {
      if (answer.retry_after_seconds > 90) {
        throw new Error(`the engine mails ${code} no code for ${Math.ceil(answer.retry_after_seconds / 60)} min; sign the account in another way`)
      }
      await new Promise((resolve) => setTimeout(resolve, (answer.retry_after_seconds + 1) * 1000))
      asked = await ask()
      answer = await asked.json()
    }
    if (!asked.ok) throw new Error(`asking a code for ${code}: ${asked.status} ${answer.reason ?? answer.title ?? ''}`)
    const sent = await mailbox.mailed(code, MAILED_CODE, { seen })
    await jar.send(`${base}/auth/email-code/confirm`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ challenge_token: answer.challenge_token, code: sent }) })
    // The engine mails an address no second code until this has passed; a scenario may ask one.
    await new Promise((resolve) => setTimeout(resolve, ((answer.resend_after_seconds ?? 0) + 1) * 1000))
  }
  if (!jar.holds()) throw new Error('signing in set no cookie')
}

/**
 * What a scenario is handed: `call` makes one request and records it, and returns the answer
 * as received, so a later step can use what an earlier one was given.
 *
 * @param {{ base: string, jars: Record<string, ReturnType<typeof cookieJar>> }} engine
 */
export function scenarioContext({ base, jars, mailbox = null, scope = null, addresses = {}, logins = {}, factor = null, owner = null }) {
  const steps = []
  const notes = []
  /**
   * What the engine's administrator sets before a scenario asks, on the Solution Owner Console's
   * routes, such as the solution agent's settings. It is no step, since a site's code never asks it:
   * a scenario says on its tape what it set. A refusal stops the scenario, since its answers would
   * be about an engine set otherwise.
   */
  async function asOwner(method, path, body) {
    if (!owner) throw new Error('setting the engine needs --owner')
    const headers = { accept: 'application/json' }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (UNSAFE.has(method)) headers[CSRF_HEADER] = '1'
    const res = await owner.jar.send(new URL(owner.base + path), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    const raw = await res.text()
    let answer = null
    try {
      answer = raw ? JSON.parse(raw) : null
    } catch {
      answer = raw
    }
    if (!res.ok) throw new Error(`the owner's ${method} ${path}: ${res.status} ${answer?.reason ?? answer?.title ?? ''}`)
    return answer
  }
  /** A visitor the scenario signs up or in itself: a jar of their own, made when first used. */
  const persona = (name) => (jars[name] ??= cookieJar())
  /**
   * One request, recorded. `path` is a route of the engine's, under the base. A file's bytes go as
   * `bytes`, to `url`, an address the engine gave, with the `headers` it named: the tape keeps the
   * address, how many bytes, and the headers' names. `bytes` sent to a route, such as a request too
   * large to keep, is kept as its length and its type. An answer that is no text, such as a file
   * read back from its address, is kept as its bytes in base64.
   */
  async function call(label, method, path, { query, body, bytes, text, url: given, headers: named, as = 'member', csrf = true } = {}) {
    const url = given ? new URL(given, base) : new URL(base + path)
    for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v))
    const headers = { accept: 'application/json', ...(named || {}) }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (csrf && UNSAFE.has(method)) headers[CSRF_HEADER] = '1'
    const accountsGiven = as === 'member' || as === 'second'
    const jar = as === 'anonymous' ? null : accountsGiven ? jars[as] : persona(as)
    if (accountsGiven && !jar) throw new Error(`no ${as} account to call as`)
    // A file sent as it is, such as an import's: `text` is kept on the tape, being test data; `bytes`, its length only.
    const init = { method, headers, body: text ?? bytes ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: 'manual' }
    const res = await (jar ? jar.send(url, init) : fetch(url, init))
    const binary = !/json|text|event-stream/i.test(res.headers.get('content-type') ?? 'application/json')
    const raw = binary ? '' : await res.text()
    const base64 = binary ? Buffer.from(await res.arrayBuffer()).toString('base64') : undefined
    let parsed
    if (raw) {
      try {
        parsed = JSON.parse(raw)
      } catch {
        parsed = raw
      }
    }
    const answerHeaders = Object.fromEntries(res.headers.entries())
    answerHeaders['set-cookie'] = res.headers.getSetCookie?.() ?? []
    steps.push({
      label,
      request: {
        method,
        ...(given
          ? { url: url.href, bytes: bytes?.length, headers: Object.keys(named || {}), body }
          : { path, query, body, text, bytes: bytes?.length, type: text === undefined && bytes === undefined ? undefined : headers['content-type'] }),
        as: as === 'member' ? undefined : as,
        csrf: csrf ? undefined : false,
      },
      response: { status: res.status, headers: answerHeaders, body: parsed, base64 },
    })
    return { status: res.status, body: parsed, base64, headers: res.headers }
  }
  /** An address no account holds yet, new each recording; a tape names it `<tag>@example.com`. */
  const address = (tag) => `sdk-${tag}-${uuidv7().slice(-8)}@example.com`
  return { call, owner: asOwner, note: (text) => notes.push(text), uuid: uuidv7, steps, notes, mailbox, scope, addresses, address, logins, base, factor }
}
