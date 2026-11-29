/**
 * The units the viewer is placed in: their organization's home and the units under it, such as a
 * course or a department, where an entry they make may land. No React.
 */
import { UNITS } from './engine.js'
import { readingClient, send } from './client.js'

/**
 * The units the viewer is placed in, the home first. Each is as the engine lists it: `{ unit,
 * id, handle, depth, primary }`, `unit` the uuid a create takes (`createEntity`'s `unit`), and
 * `id` what an entry's `unit_id` holds.
 *
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'absent', units: object[] }>}
 */
export async function listUnits({ signal } = {}) {
  const client = readingClient()
  if (!client) return { status: 'absent', units: [] }
  try {
    const body = await send(client, 'GET', UNITS.mine, { signal })
    return { status: 'ready', units: Array.isArray(body?.[UNITS.rows]) ? body[UNITS.rows] : [] }
  } catch (error) {
    if (error.kind === 'auth') return { status: 'absent', units: [] }
    throw error
  }
}
