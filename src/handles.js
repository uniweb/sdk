/**
 * Short names for entries in one conversation with the site's agent, so the agent names an entry
 * in a few characters and never copies a uuid. No React.
 */
import { isUuid } from './uuid.js'

/** How long a handle is first: 8 hex digits, from the uuid's end, which is random in every version. */
const LENGTHS = [8, 12]

/**
 * The handles a conversation has given out: each entry's, and the entry each names.
 *
 * ```js
 * run: async ({ course }, { handles }) => {
 *   const uuid = handles.uuid(course)            // the entry the agent named, or null
 *   …
 *   return `Added the lesson to ${handles.of(uuid)}.`
 * }
 * ```
 */
export class Handles {
  constructor() {
    this.uuids = new Map()
    this.names = new Map()
  }

  /**
   * An entry's handle in this conversation, the same each time it is asked: the uuid's last 8 hex
   * digits, more where another entry's end the same way.
   *
   * @param {string} uuid
   * @returns {string}
   */
  of(uuid) {
    if (!isUuid(uuid)) return String(uuid)
    const id = uuid.toLowerCase()
    const known = this.names.get(id)
    if (known) return known
    const hex = id.replace(/-/g, '')
    const handle = LENGTHS.map((n) => hex.slice(-n)).find((h) => !this.uuids.has(h)) ?? id
    this.uuids.set(handle, id)
    this.names.set(id, handle)
    return handle
  }

  /**
   * The entry a handle names: one this conversation gave out, or a uuid as it is.
   *
   * @param {string} text - what the agent wrote
   * @returns {string|null} the uuid; `null` for a handle this conversation never gave out
   */
  uuid(text) {
    if (typeof text !== 'string') return null
    const name = text.trim().toLowerCase()
    if (isUuid(name)) return name
    return this.uuids.get(name) ?? null
  }
}
