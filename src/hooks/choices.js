/** A field's choices, in a component. */
import { SECTION_ITEMS } from '../engine.js'
import { cacheKey } from '../cache.js'
import { listChoices } from '../choices.js'
import { readLanguages } from '../languages.js'
import { typeName } from '../types.js'
import { stateOf, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * The choices a field offers (`listChoices`), read again whenever what is asked changes, such as
 * what the member types to search them.
 *
 * ```jsx
 * const { items } = useChoices({ schema: '@/cv', field: 'country', q: typed, searchIn: 'name' })
 * // a dependent list: the provinces of the country chosen above, none until one is
 * const provinces = useChoices(country ? { schema: '@/cv', field: 'province', parent: country } : null)
 * ```
 *
 * @param {{ schema: string, field: string, section?: string, parent?: string, q?: string, searchIn?: string, entity?: string, limit?: number } | null} options
 * @returns {{ status: string, items: object[], next: string|null, hasMore: boolean, error: Error|null, refresh: () => void }}
 */
export function useChoices(options) {
  let schema = null
  let refused = null
  try {
    schema = typeName(options?.schema, 'useChoices')
  } catch (error) {
    refused = error
  }
  const { field, section, parent, q, searchIn, entity, limit } = options ?? {}
  const read = useRead({
    keyOf: (client) =>
      schema && field && !refused
        ? cacheKey(client, SECTION_ITEMS.route(`${schema}#${field}`), { section, parent, q, searchIn, entity, limit, languages: readLanguages(client.website).join(',') })
        : null,
    run: () => listChoices({ schema, field, section, parent, q, searchIn, entity, limit }),
    spec: { schema, choices: true },
  })
  return stateOf(read, refused, Boolean(options?.schema && field), { items: NONE, next: null, hasMore: false })
}
