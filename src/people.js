/** A person, as a page names one: typed by someone, or a row that carries their account. No React. */
import { ACCOUNT } from './engine.js'
import { inLanguage } from './languages.js'
import { isUuid } from './uuid.js'

/**
 * A person's name, as a page shows it: the one they gave themselves, else their handle. Never their
 * `username`, which is what they sign in by and no name.
 *
 * ```js
 * nameOf(viewer)              // the member signed in
 * nameOf(entry.owner)         // whoever an entry belongs to
 * nameOf(holder) || t.gone    // someone who holds an entry, or a former member
 * ```
 *
 * @param {object|null} person - an account, the viewer, or a row about someone, which names them under
 *   `account`, such as a holder's
 * @returns {string} empty for nobody, and for an account that is gone
 */
export function nameOf(person) {
  // A row about someone whose account is gone says `account: null`, and what else it holds is its own.
  const account = typeof person?.account === 'object' ? person.account : person
  const names = [inLanguage(account?.[ACCOUNT.card]?.[ACCOUNT.displayName]), account?.[ACCOUNT.displayName], account?.[ACCOUNT.handle]]
  for (const name of names) if (typeof name === 'string' && name.trim()) return name.trim()
  return ''
}

/**
 * What someone typed to name a person: an address, or a handle, with or without the `@` people
 * write before one.
 *
 * @param {string} text
 * @returns {{ email: string } | { handle: string } | null} `null` for no text
 */
export function typedPerson(text) {
  const typed = String(text ?? '')
    .trim()
    .replace(/^@/, '')
  if (!typed) return null
  return typed.includes('@') ? { email: typed } : { handle: typed }
}

/**
 * An account's uuid, from the uuid, from an account, or from a row about one, such as someone who
 * holds an entry; `null` for a person whose account it doesn't say, or whose account is gone.
 *
 * @param {string|object|null} person
 * @returns {string|null}
 */
export function accountUuidOf(person) {
  const uuid = typeof person === 'string' ? person.trim() : person?.account !== undefined ? person.account?.uuid : person?.uuid
  return isUuid(uuid) ? uuid : null
}
