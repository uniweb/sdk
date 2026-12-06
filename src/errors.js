/**
 * One error. Every failure is a `UniwebError`, and a page branches on its `kind`, and on its
 * `reason` where the engine names one: never on `detail`, which is prose that changes.
 *
 * What each kind means to a page:
 *
 *   auth          no one is signed in, or the session ended: offer sign-in
 *   absent        nothing here for this viewer: not found and not permitted read the same, on
 *                 purpose. Never say "deleted"
 *   forbidden     the viewer may see it, not do this to it
 *   invalid       the request doesn't fit: a malformed call, or content the type refuses, which
 *                 `reason` and `extensions` then name
 *   conflict      someone changed the item since this viewer read it, and only that:
 *                 `extensions.current_updated_at` holds its current token. Writing again blind
 *                 would overwrite their change
 *   rule          the write breaks a rule of the type or the engine, such as a second item of a
 *                 section that holds one. The same write fails the same way again
 *   step-up       a change to how the viewer signs in, asked long after they signed in: confirm
 *                 who they are again (`elevate`, `useElevation`), then ask again
 *   csrf          a write went without the header the SDK always sends: a defect, never a state
 *   rate-limited  too many requests: try again later
 *   unavailable   the engine couldn't be reached, or failed, or a payment provider's form couldn't
 *                 load
 *   full          the engine's storage is full: a new entry, item or upload is refused, and
 *                 reading, editing and deleting still work
 *   spent         what may be spent this month is spent, such as the agent's credits: `reason`
 *                 names it, and `extensions` say whose month and how much of it
 *   too-large     the request is larger than the engine takes: send less at a time, such as fewer
 *                 or smaller files
 *   disabled      the site has no engine
 *   unknown       none of the above
 */
import { CONFLICT_TOKEN, TITLE } from './engine.js'

const TITLE_KINDS = { [TITLE.csrf]: 'csrf', [TITLE.stepUp]: 'step-up' }

/**
 * The kind of a refusal: its title where the title says more than its status, else its status.
 *
 * @param {number} status
 * @param {string} [title]
 * @param {object} [extensions] - the refusal's other keys
 * @returns {string}
 */
export function kindOf(status, title, extensions) {
  if (title && TITLE_KINDS[title]) return TITLE_KINDS[title]
  if (status === 401) return 'auth'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'absent'
  if (status === 400 || status === 422) return 'invalid'
  if (status === 409) return extensions?.[CONFLICT_TOKEN] != null ? 'conflict' : 'rule'
  if (status === 402) return 'spent'
  if (status === 413) return 'too-large'
  if (status === 429) return 'rate-limited'
  if (status === 507) return 'full'
  if (status === 0 || status >= 500) return 'unavailable'
  return 'unknown'
}

export class UniwebError extends Error {
  /**
   * @param {object} fields
   * @param {number} [fields.status] - the answer's status, 0 when there was none
   * @param {string} [fields.title]
   * @param {string} [fields.detail] - prose, for a person reading a log
   * @param {string|null} [fields.reason] - the engine's name for why, when it gives one
   * @param {object} [fields.extensions] - the other values the refusal carries
   * @param {string} [fields.kind] - read from the status and title when not given
   * @param {*} [fields.cause]
   */
  constructor({ status = 0, title = '', detail = '', reason = null, extensions = {}, kind, cause } = {}) {
    super(detail || title || `request failed (${status})`, cause === undefined ? undefined : { cause })
    this.name = 'UniwebError'
    this.status = status
    this.title = title
    this.detail = detail
    this.reason = reason
    this.extensions = extensions
    this.kind = kind ?? kindOf(status, title, extensions)
  }

  /**
   * The error an engine's refusal stands for. A refusal is problem JSON, `{ status, title,
   * detail, reason?, …extensions }`; an answer that isn't still gives an error its status decides.
   *
   * @param {number} status
   * @param {*} body - the answer as read
   * @returns {UniwebError}
   */
  static fromAnswer(status, body) {
    const problem = body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}
    const { status: _status, title = '', detail = '', reason = null, ...extensions } = problem
    return new UniwebError({ status, title, detail: detail || (typeof body === 'string' ? body : ''), reason, extensions })
  }

  /**
   * A call the SDK refuses before asking anything, such as a read that names no type. Its status
   * is `0`, since nothing was sent.
   */
  static invalid(title, detail) {
    return new UniwebError({ title, detail, kind: 'invalid' })
  }

  /** The site has no engine. */
  static disabled() {
    return new UniwebError({ title: 'No engine', detail: 'this site has no backend service', kind: 'disabled' })
  }

  /** The engine couldn't be reached. */
  static unreachable(cause) {
    return new UniwebError({ title: 'Unreachable', detail: String(cause?.message ?? cause), kind: 'unavailable', cause })
  }
}
