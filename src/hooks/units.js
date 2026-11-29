/** The units the viewer is placed in, in a component. */
import { UNITS } from '../engine.js'
import { cacheKey } from '../cache.js'
import { listUnits } from '../units.js'
import { stateOf, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * The units the viewer is placed in (`listUnits`): where an entry they make may land.
 *
 * @returns {{ status: string, units: object[], error: Error|null, refreshing: boolean, refresh: () => void }}
 */
export function useUnits() {
  const read = useRead({ keyOf: (client) => cacheKey(client, UNITS.mine), run: () => listUnits(), spec: { units: true } })
  return stateOf(read, null, true, { units: NONE })
}
