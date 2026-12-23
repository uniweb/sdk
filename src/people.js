/** A person, as a page names one: typed by someone, or a row that carries their account. No React. */
import { isUuid } from './uuid.js'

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
