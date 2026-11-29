/**
 * A foundation's own type, `@/x`, named as the engine holds it.
 *
 * A foundation names the types it defines `@/x` wherever it names one, a call to this package
 * among them (`useEntities({ schema: '@/track' })`). The engine holds such a type under the name
 * `register` gave it, `@<scope>/x`, the scope being the one in the foundation's name, which only
 * the foundation's build knows. The build stamps it into the bundle as `__FOUNDATION_SCOPE__`
 * (`@uniweb/build`), and it names the type here with the rule `register` uses (`qualifyRef`):
 *
 *   '@acme'    `@/x` is sent as `@acme/x`: a build, or a working copy that talks to an engine.
 *   null       `@/x` is sent as written: a foundation with no scope yet, as its blueprint goes.
 *   undefined  no Uniweb build set it, so `@/x` is refused rather than guessed.
 *
 * Any other name, a standard `@std/person` or another foundation's `@other/x`, is sent as written.
 *
 * Named in the calling foundation's own copy of this code: the functions and the hooks call it,
 * and the client a site's foundations share takes names in full.
 */
import { qualifyRef } from '@uniweb/schemas/refs'
import { UniwebError } from './errors.js'

/**
 * @param {*} schema - the type a call names
 * @param {string} caller - the function or hook it was given to, for the refusal
 * @returns {*} the type as the engine holds it
 * @throws {UniwebError} `invalid`, for `@/x` where no Uniweb build set the scope
 */
export function typeName(schema, caller) {
  if (typeof schema !== 'string' || !schema.startsWith('@/')) return schema
  if (typeof __FOUNDATION_SCOPE__ === 'undefined') {
    throw UniwebError.invalid(
      'Foundation Scope Unknown',
      `${caller} names ${schema}, a type of the foundation's own, whose scope only a Uniweb build knows: build the foundation with uniweb build or uniweb dev, or name the type in full, @<scope>/${schema.slice(2)}`,
    )
  }
  return qualifyRef(schema, __FOUNDATION_SCOPE__)
}

/**
 * A call's options with their type named in full, and every other option as given.
 *
 * @param {object} [options]
 * @param {string} caller
 * @returns {object}
 */
export function withTypeName(options, caller) {
  const schema = typeName(options?.schema, caller)
  return schema === options?.schema ? (options ?? {}) : { ...options, schema }
}
