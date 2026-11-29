/** A member's feedback to the people who run the site's engine, who read it in its administration. No React. */
import { FEEDBACK } from './engine.js'
import { requireClient, send } from './client.js'
import { UniwebError } from './errors.js'

/**
 * Send what a member wrote. `kind` is `general`, the default, `idea` or `problem`; `rating` a whole
 * number from 1 to 5; `page` the path it is about, the page the member is on unless named; and
 * `language` the one to answer them in.
 *
 * @param {{ message: string, kind?: 'general'|'idea'|'problem', rating?: number, page?: string, language?: string }} fields
 * @returns {Promise<{ id: number|null }>}
 * @throws {UniwebError} `invalid` for an empty message or a rating out of range, `auth` for a visitor not signed in
 */
export async function sendFeedback({ message, kind, rating, page, language } = {}) {
  if (typeof message !== 'string' || !message.trim()) throw UniwebError.invalid('No Message', 'sendFeedback needs the message the member wrote')
  const client = requireClient()
  const body = { [FEEDBACK.message]: message }
  if (kind != null) body[FEEDBACK.kind] = kind
  if (rating != null) body[FEEDBACK.rating] = rating
  const where = page ?? globalThis.location?.pathname
  if (typeof where === 'string' && where) body[FEEDBACK.page] = where
  if (language != null) body[FEEDBACK.language] = language
  const answer = await send(client, 'POST', FEEDBACK.route, { body })
  return { id: answer?.[FEEDBACK.id] ?? null }
}
