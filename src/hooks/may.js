/** Whether the viewer may create an entry of each type, in a component. */
import { CAPABILITIES } from '../engine.js'
import { cacheKey } from '../cache.js'
import { readMayCreate } from '../may.js'
import { typeName } from '../types.js'
import { stateOf, useRead } from './read.js'

/**
 * Whether the viewer may create an entry of each type named (`readMayCreate`): read again when
 * they confirm who they are, or end it.
 *
 * ```jsx
 * const { types } = useMayCreate({ schemas: ['@/course'] })
 * if (types['@/course'] === 'now') return <NewCourse />
 * ```
 *
 * Each answer is under the name it was asked by, whatever scope the foundation is registered under.
 *
 * @param {{ schemas: string[] } | null} options
 * @returns {{ status: string, types: object, error: Error|null, refresh: () => void }}
 */
export function useMayCreate(options) {
  let names = []
  let models = []
  let refused = null
  try {
    names = [...new Set((options?.schemas ?? []).filter((name) => typeof name === 'string' && name))].sort()
    // The full names keep the answer apart from another foundation's on the page, whose `@/x` is
    // another type, since the site's one client keeps the reads of every foundation.
    models = names.map((name) => typeName(name, 'useMayCreate'))
  } catch (error) {
    refused = error
  }
  const read = useRead({
    keyOf: (client) => (names.length && !refused ? cacheKey(client, CAPABILITIES.route, { asked: names.join(','), models: models.join(',') }) : null),
    run: () => readMayCreate({ schemas: names }),
    spec: { may: true },
  })
  return stateOf(read, refused, Boolean(options?.schemas?.length), { types: {} })
}
