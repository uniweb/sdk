/**
 * The panel's words, as a foundation gives them in `words`, and which of them each state of the
 * conversation shows. The panel brings no words of its own: every key is optional, and none has a
 * default. Where a foundation gives none, the panel shows a symbol or nothing.
 */
import { readLanguages } from '../languages.js'

/** The site's language, for the numbers and dates the panel shows. */
export function languageOf() {
  return readLanguages()[0]
}

/**
 * A word with its values: in a string, each `{name}` replaced by its value, a number written in the
 * site's language; a function is given the values. `undefined` where the foundation gave none.
 *
 * @param {object} [words]
 * @param {string} key
 * @param {object} [values]
 * @returns {*}
 */
export function wordOf(words, key, values) {
  const word = words?.[key]
  if (typeof word === 'function') return word(values ?? {})
  if (typeof word !== 'string' || !word) return undefined
  return values ? fill(word, values) : word
}

/** A string word's `{name}`s, each replaced by its value. A name with no value stays as written. */
function fill(word, values) {
  const language = languageOf()
  return word.replace(/\{(\w+)\}/g, (whole, name) => {
    const value = values[name]
    if (value === undefined || value === null) return whole
    return typeof value === 'number' ? numberIn(value, language) : String(value)
  })
}

function numberIn(value, language) {
  try {
    return value.toLocaleString(language)
  } catch {
    return String(value)
  }
}

/**
 * Why the last message failed, as the key of the word that says so and the values it shows.
 *
 * @param {Error} error - `actionError`
 * @returns {{ key: string, values?: object }}
 */
export function failureOf(error) {
  switch (error?.kind) {
    case 'spent': {
      const { limit, used, allowance, period } = error.extensions ?? {}
      return { key: limit === 'site' ? 'spentSite' : 'spentMember', values: { used, allowance, period } }
    }
    case 'forbidden':
      return { key: 'notAdmitted' }
    case 'too-large':
      return { key: 'tooLarge' }
    case 'rate-limited':
      return { key: 'busy' }
    case 'unavailable':
      return { key: 'unavailable' }
    case 'auth':
      return { key: 'signedOut' }
    case 'invalid':
      if (error.extensions?.file) return { key: 'unreadable', values: { file: error.extensions.file } }
  }
  return { key: 'failed' }
}

/**
 * Why the conversation isn't saved, as the key of the word that says so, or `null` while it is: one
 * that went on elsewhere, one saved no more, or a save that failed and is tried with the next reply.
 *
 * @param {{ saveError: Error|null, saveStopped: boolean }} agent
 * @returns {string|null}
 */
export function saveNoteOf({ saveError, saveStopped }) {
  if (saveStopped) return saveError?.kind === 'conflict' ? 'savedElsewhere' : 'notSaved'
  return saveError ? 'notSavedYet' : null
}

/** The word for each state of a tool's turn. */
export const TOOL_STATE = Object.freeze({
  writing: 'toolWriting',
  asked: 'toolAsked',
  working: 'toolWorking',
  held: 'toolHeld',
  done: 'toolDone',
  error: 'toolError',
  stopped: 'toolStopped',
  skipped: 'toolSkipped',
})

/** The word for each way a reply ends other than by answering. */
export const NOTE = Object.freeze({
  'cut-off': 'cutOff',
  interrupted: 'interrupted',
  rounds: 'rounds',
  stopped: 'stopped',
  declined: 'declined',
})

/**
 * When a conversation last went on, in the site's language: today's by its time, an earlier one by
 * its day, and its year where it isn't this one's.
 *
 * @param {string} [updated]
 * @param {Date} [now]
 * @returns {string}
 */
export function whenOf(updated, now = new Date()) {
  const at = updated ? new Date(updated) : null
  if (!at || Number.isNaN(at.getTime())) return ''
  const language = languageOf()
  const options =
    at.toDateString() === now.toDateString()
      ? { hour: 'numeric', minute: '2-digit' }
      : at.getFullYear() === now.getFullYear()
        ? { month: 'short', day: 'numeric' }
        : { year: 'numeric', month: 'short', day: 'numeric' }
  try {
    return new Intl.DateTimeFormat(language, options).format(at)
  } catch {
    return new Intl.DateTimeFormat(undefined, options).format(at)
  }
}
