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
 * if (types['@acme/course'] === 'now') return <NewCourse />
 * ```
 *
 * @param {{ schemas: string[] } | null} options
 * @returns {{ status: string, types: object, error: Error|null, refresh: () => void }}
 */
export function useMayCreate(options) {
  let names = []
  let refused = null
  try {
    names = [...new Set((options?.schemas ?? []).map((name) => typeName(name, 'useMayCreate')))].filter(Boolean).sort()
  } catch (error) {
    refused = error
  }
  const read = useRead({
    keyOf: (client) => (names.length && !refused ? cacheKey(client, CAPABILITIES.route, { models: names.join(',') }) : null),
    run: () => readMayCreate({ schemas: names }),
    spec: { may: true },
  })
  return stateOf(read, refused, Boolean(options?.schemas?.length), { types: {} })
}
