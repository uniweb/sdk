/**
 * A day or a moment, as a page names one, made the moment the engine compares. No React.
 *
 * A page works in days: the one a member picked, the first of the year, ninety days ago. The engine
 * works in moments. A day is the reader's: it starts and ends at midnight where they are.
 */
import { UniwebError } from './errors.js'

/** A day, as `<input type="date">` gives one. */
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/
/** A moment as ISO text, and one that says its zone. */
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const ZONED = /(?:Z|[+-]\d{2}:?\d{2})$/i

/**
 * What a value names: a `day`, as its year, month and date, a `moment`, or `null` for none (`null`,
 * or the empty text of a date field nobody filled).
 */
function named(value, name) {
  if (value == null || value === '') return null
  if (value instanceof Date && !Number.isNaN(value.getTime())) return { day: [value.getFullYear(), value.getMonth(), value.getDate()] }
  const text = typeof value === 'string' ? value.trim() : ''
  const parts = DAY.exec(text)
  if (parts) {
    const [year, month, date] = [Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])]
    const at = new Date(year, month, date)
    // A date its month doesn't have would be read as one of the next month's.
    if (at.getFullYear() === year && at.getMonth() === month && at.getDate() === date) return { day: [year, month, date] }
  } else if (MOMENT.test(text) && !Number.isNaN(Date.parse(text))) {
    return { moment: ZONED.test(text) ? text : new Date(text).toISOString() }
  }
  throw UniwebError.invalid('No Such Day', `${name} is a day, '2027-06-30' or a Date, or a moment as ISO text; got ${JSON.stringify(value)}`)
}

/**
 * The moment a value stands for: the one `ofDay` gives for a day, a moment as it is, and nothing
 * for none.
 */
function momentOf(value, name, ofDay) {
  const it = named(value, name)
  if (!it) return undefined
  return it.moment ?? ofDay(...it.day).toISOString()
}

/**
 * When a day starts. A moment is itself.
 *
 * @param {string|Date|null|undefined} value - a day, `'2027-06-30'` or a `Date`, for the day it falls
 *   on; or a moment, as ISO text
 * @param {string} name - what the value was given as, for the refusal
 * @returns {string|undefined} ISO text; `undefined` for no value
 * @throws {UniwebError} `invalid` for a day that doesn't exist, or a value that is no day
 */
export const startOf = (value, name) => momentOf(value, name, (y, m, d) => new Date(y, m, d))

/** When a day is over: the next day's start. A moment is itself. */
export const endOf = (value, name) => momentOf(value, name, (y, m, d) => new Date(y, m, d + 1))

/** A day's last second, which still falls on it. A moment is itself. */
export const lastSecondOf = (value, name) => momentOf(value, name, (y, m, d) => new Date(y, m, d, 23, 59, 59))
