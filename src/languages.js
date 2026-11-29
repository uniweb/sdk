/**
 * An entry's translated fields, and the languages a read asks for. No React.
 *
 * A field a type declares `localized` holds a value for each language, `{ en: 'Bread', fr: 'Pain'
 * }`, and a read in the page's language answers one of them. A rich text is a document per
 * language (`{ en: { type: 'doc', … } }`), and a document is a value, never a map of languages.
 */
import { getUniweb } from '@uniweb/core'
import { LANGUAGE_META } from './engine.js'
import { UniwebError } from './errors.js'

const TAG = /^[A-Za-z]{2,8}(?:[-_][A-Za-z0-9]{1,8})*$/

/** Whether a value is a translated field's value for each language, rather than one value. */
export function isLanguageMap(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && value.type !== 'doc'
}

/**
 * The languages a read asks for, first preferred: the page's, then the site's default, then every
 * other language the site has. The engine answers each translated field in the first of them it
 * holds, so a field not yet translated into the page's language is shown in another rather than
 * left out.
 *
 * @param {object|null} [website]
 * @returns {string[]}
 */
export function readLanguages(website = getUniweb()?.activeWebsite ?? null) {
  const tags = [website?.getActiveLocale?.(), website?.getDefaultLocale?.()]
  for (const locale of website?.getLocales?.() ?? []) tags.push(locale?.code ?? locale)
  return tags.filter((tag, i) => typeof tag === 'string' && tag && tags.indexOf(tag) === i)
}

/** Each tag, then its base language where it has a region: `['fr-CA']` reads `fr-CA`, then `fr`. */
function chainOf(languages) {
  const chain = []
  for (const tag of Array.isArray(languages) ? languages : [languages]) {
    if (typeof tag !== 'string' || !tag) continue
    for (const each of [tag, tag.split(/[-_]/)[0]]) if (!chain.includes(each)) chain.push(each)
  }
  return chain
}

/**
 * The languages a translated field holds a value in. Its own metadata, `@`, is no language.
 *
 * @param {*} value
 * @returns {string[]}
 */
export function languagesOf(value) {
  if (!isLanguageMap(value)) return []
  return Object.keys(value).filter((tag) => tag !== LANGUAGE_META && value[tag] != null)
}

/**
 * A translated field's value in the first of `languages` it holds, a regional tag reaching its
 * base language. One value, for every language, is answered as it is.
 *
 * @param {*} value
 * @param {string|string[]} [languages] - default: the page's, then the site's others
 * @returns {*} the value, or `undefined` when it holds none of them
 */
export function inLanguage(value, languages = readLanguages()) {
  if (!isLanguageMap(value)) return value
  for (const tag of chainOf(languages)) if (value[tag] != null) return value[tag]
  return undefined
}

/**
 * A translated field's value with one language set, or removed when `next` is `null` or
 * `undefined`. The other languages are kept.
 *
 * A field holding one value for every language takes a language only once you say which language
 * that value is written in (`plain`), since nothing else knows it.
 *
 * @param {*} value - the field as read in every language
 * @param {string} language
 * @param {*} next
 * @param {{ plain?: string }} [options]
 * @returns {*}
 * @throws {UniwebError} `invalid`, for a tag that isn't a language, or a plain value whose language isn't named
 */
export function withLanguage(value, language, next, { plain } = {}) {
  checkLanguage(language, 'withLanguage')
  const removing = next == null
  if (isLanguageMap(value)) {
    const out = { ...value }
    if (removing) delete out[language]
    else out[language] = next
    return out
  }
  if (value == null || value === '') return removing ? value : { [language]: next }
  if (plain == null) {
    throw UniwebError.invalid(
      'Plain Value',
      `withLanguage: the value is one value for every language, and only you know which language it is written in: withLanguage(value, '${language}', next, { plain: '<its language>' })`,
    )
  }
  checkLanguage(plain, 'withLanguage')
  if (plain === language) return removing ? undefined : next
  return removing ? { [plain]: value } : { [plain]: value, [language]: next }
}

/**
 * An item's data for a write in one language: each translated field `data` names is set in
 * `language`, keeping the item's other languages; every field `data` leaves out is kept as the item
 * holds it; and every other field is `data`'s.
 *
 * A translated field `data` gives the value the item already holds, in another language or as one
 * value for every language, is kept as it is: a page shows a field in another language where the
 * item lacks its own, and a page that writes back what it was shown would otherwise make that
 * value the translation.
 *
 * @param {object} current - the item's data, read in every language
 * @param {object} data - the fields to write, each translated one in `language`
 * @param {{ language: string, plain?: string, localized: Set<string> }} how
 * @returns {object}
 */
export function mergeInLanguage(current, data, { language, plain, localized }) {
  const out = { ...current, ...data }
  for (const key of localized) {
    if (!Object.hasOwn(data, key)) continue
    const next = data[key]
    const held = current?.[key]
    if (isLanguageMap(next)) continue
    if (next != null && holds(held, next) && !(isLanguageMap(held) && held[language] != null)) {
      out[key] = held
      continue
    }
    const merged = withLanguage(held, language, next, { plain })
    if (merged === undefined) delete out[key]
    else out[key] = merged
  }
  return out
}

/** Whether a field already holds a value: as one value for every language, or in any language. */
function holds(field, value) {
  const same = (a) => a === value || (a !== null && typeof a === 'object' && JSON.stringify(a) === JSON.stringify(value))
  return isLanguageMap(field) ? languagesOf(field).some((tag) => same(field[tag])) : same(field)
}

/** Refuse a tag that isn't a language. */
export function checkLanguage(tag, caller) {
  if (typeof tag !== 'string' || !TAG.test(tag)) {
    throw UniwebError.invalid('Not A Language', `${caller}: ${JSON.stringify(tag)} is not a language, a tag such as 'en' or 'fr-CA'`)
  }
}
