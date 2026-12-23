/**
 * A visitor's request: an entry of one of the foundation's types that a visitor with no account
 * sends, made once they confirm it from the link the engine mails them. No React.
 *
 * The type decides what a visitor fills: the fields its data schema marks `visitor_fills`, and a
 * type that marks none takes no requests. The site's host protects the address a request goes to,
 * so each send carries the proof of work kit's forms send (`@uniweb/kit/proof`), solved from the
 * host's challenge. A site whose host protects no forms names no address for them, and takes none.
 * The entry the confirmation makes is the system's, for the site's staff to read.
 */
import { proofError, resolveServiceAddress, sendWithProof } from '@uniweb/kit/proof'
import { CSRF_HEADER, VISITOR } from './engine.js'
import { requireClient } from './client.js'
import { readBody } from './http.js'
import { keepLinkPage } from './mailed-link.js'
import { typeName } from './types.js'
import { UniwebError } from './errors.js'

/** The host's addresses for a visitor's request, or `null` where it protects no forms. */
function requestsOf(client) {
  const website = client.website
  const endpoint = resolveServiceAddress(website, VISITOR.service, VISITOR.endpoint)
  if (!endpoint) return null
  return {
    endpoint,
    challenge: resolveServiceAddress(website, VISITOR.service, VISITOR.challenge),
    confirm: resolveServiceAddress(website, VISITOR.service, VISITOR.confirm),
  }
}

function noRequests() {
  return new UniwebError({ title: 'No Requests', detail: "this site's host takes no visitor requests: it protects no forms", kind: 'disabled' })
}

/** One post to an address the host gave, with a proof where the host asks one. */
async function post(client, url, body, challenge, signal) {
  const init = {
    method: 'POST',
    signal,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json', [CSRF_HEADER]: '1' },
    body: JSON.stringify(body),
  }
  let res
  try {
    res = await sendWithProof(url, init, { challenge, fetchFn: client.fetchFn ?? globalThis.fetch })
  } catch (cause) {
    if (signal?.aborted) throw cause
    throw UniwebError.unreachable(cause)
  }
  const answer = await readBody(res)
  if (res.ok) return answer
  // The host's own refusal of a proof, named in a header; the engine's, in its answer.
  const code = proofError(res)
  if (code) {
    const kind = res.status === 429 ? 'rate-limited' : res.status >= 500 ? 'unavailable' : 'forbidden'
    throw new UniwebError({ status: res.status, title: 'Proof Refused', detail: `the host refused the request's proof of work: ${code}`, kind, reason: code })
  }
  throw UniwebError.fromAnswer(res.status, answer)
}

/**
 * Send a visitor's request. The engine mails the address a link to confirm it, and answers the same
 * whatever the address, so it says nothing about who has written before.
 *
 * ```js
 * await sendVisitorRequest({ schema: '@/enquiry', data: { brief: { name, message } }, email })
 * ```
 *
 * @param {{ schema: string, data: object, email: string, signal?: AbortSignal }} options - `data` by
 *   section, each its fields: only those the type opens to visitors
 * @returns {Promise<{ expiresAt: string|null, resendAfterSeconds: number|null }>} when the link
 *   expires, and how long before the address may send again
 * @throws {UniwebError} `invalid` with `reason: 'visitor_request_invalid'` and `extensions.section`
 *   and `extensions.field` for a field the type keeps for its staff; `absent` with `reason:
 *   'visitor_request_closed'` for a type that takes none; `rate-limited` with `reason:
 *   'visitor_request_throttled'` and `extensions.retry_after_seconds` for an address that sent one
 *   just now; `disabled` where the site's host takes no requests
 */
export async function sendVisitorRequest({ schema, data, email, signal } = {}) {
  const type = typeName(schema, 'sendVisitorRequest')
  if (!type) throw UniwebError.invalid('No Type', 'sendVisitorRequest needs the schema of the entry a visitor sends')
  if (!data || typeof data !== 'object') throw UniwebError.invalid('No Data', 'sendVisitorRequest needs the data, by section')
  if (typeof email !== 'string' || !email.trim()) throw UniwebError.invalid('No Address', 'sendVisitorRequest needs the address to mail the confirmation to')
  const client = requireClient()
  const host = requestsOf(client)
  if (!host) throw noRequests()
  const answer = await post(client, host.endpoint, { [VISITOR.type]: type, [VISITOR.data]: data, [VISITOR.email]: email.trim() }, host.challenge, signal)
  keepLinkPage('request')
  const wait = answer?.[VISITOR.resendAfter]
  return { expiresAt: answer?.[VISITOR.expiresAt] ?? null, resendAfterSeconds: typeof wait === 'number' ? wait : null }
}

/**
 * Confirm a visitor's request with the token of the link the engine mailed (`readMailedLink`,
 * step `request`), which makes the entry. Call it when the person confirms, never as the page
 * loads: a link a mail scanner fetches confirms nothing.
 *
 * @param {string} token
 * @returns {Promise<{ confirmed: true }>}
 * @throws {UniwebError} `invalid` with `reason: 'visitor_request_link_invalid'` for a link used or
 *   expired; `disabled` where the site's host takes no requests
 */
export async function confirmVisitorRequest(token, { signal } = {}) {
  if (typeof token !== 'string' || !token.trim()) throw UniwebError.invalid('No Token', "confirmVisitorRequest needs the link's token")
  const client = requireClient()
  const host = requestsOf(client)
  if (!host?.confirm) throw noRequests()
  return post(client, host.confirm, { [VISITOR.token]: token.trim() }, null, signal)
}
