/**
 * What the viewer may do: create an entry of a type, and edit, delete, share or make a draft of
 * one. A hint to draw a control by, never a guard: the action's own answer decides. No React.
 */
import { CAN, CAPABILITIES, INTEGRATIONS } from './engine.js'
import { readingClient, send } from './client.js'
import { typeName } from './types.js'
import { UniwebError } from './errors.js'

/**
 * What the viewer may do to an entry they read, from what its row or its read says, or whether
 * they may run an integration (`run`, from a row of `listIntegrations`, which may name the role it
 * needs).
 *
 * `draft` asks whether they may make the entry a draft, or no longer one (`setEntityDraft`).
 *
 * @param {object} entry - a row of `listEntities`, `readEntity`'s entity, or with `run` an integration
 * @param {'edit'|'delete'|'share'|'draft'|'run'} [verb]
 * @returns {'now'|'once-elevated'|'no'|null} `once-elevated` once they confirm who they are
 *   (`useElevation`), and `null` where the entry says nothing
 */
export function mayDo(entry, verb = 'edit') {
  if (verb === 'run') {
    const now = entry?.[INTEGRATIONS.canRun]
    if (typeof now !== 'boolean') return null
    if (now) return 'now'
    return entry?.[INTEGRATIONS.canRunIfElevated] === true ? 'once-elevated' : 'no'
  }
  const asked = verb === 'draft' ? CAN.draft : verb
  if (!CAN.verbs.has(asked)) throw UniwebError.invalid('Verb', `mayDo asks about edit, delete, share, draft or run; got ${JSON.stringify(verb)}`)
  const can = entry?.[CAN.field]
  if (!can || typeof can !== 'object') return null
  if (can[asked] === true) return 'now'
  return can[CAN.ifElevated]?.[asked] === true ? 'once-elevated' : 'no'
}

/**
 * Whether the viewer may create an entry of each type named: `now`, `once-elevated` once they
 * confirm who they are, `no`, or `null` for a type the engine doesn't have. Each answer is under
 * the name it was asked by, `types['@/course']`, whatever scope the foundation's build gives its own
 * types: a template scaffolded under its maker's scope, or a foundation registered under another
 * organization, reads the same key.
 *
 * @param {{ schemas: string[], signal?: AbortSignal }} options - the types, `@/x` for the foundation's own
 * @returns {Promise<{ status: 'ready'|'absent', types: Record<string, 'now'|'once-elevated'|'no'|null> }>}
 */
export async function readMayCreate({ schemas, signal } = {}) {
  const asked = [...new Set((Array.isArray(schemas) ? schemas : []).filter((name) => typeof name === 'string' && name))]
  if (!asked.length) throw UniwebError.invalid('No Types', 'readMayCreate needs the types to ask about')
  const named = asked.map((given) => ({ given, full: typeName(given, 'readMayCreate') }))
  const client = readingClient()
  const none = { status: 'absent', types: Object.fromEntries(asked.map((name) => [name, null])) }
  if (!client) return none
  let answer
  try {
    const models = [...new Set(named.map(({ full }) => full))]
    answer = await send(client, 'GET', CAPABILITIES.route, { query: { [CAPABILITIES.models]: models.join(',') }, signal })
  } catch (error) {
    if (error.kind === 'auth') return none
    throw error
  }
  const types = answer?.[CAPABILITIES.types] ?? {}
  return { status: 'ready', types: Object.fromEntries(named.map(({ given, full }) => [given, mayOf(types[full])])) }
}

/** The engine's answer for one type, in this module's words. */
function mayOf(type) {
  if (!type || typeof type !== 'object') return null
  if (type[CAPABILITIES.create] === true) return 'now'
  return type[CAPABILITIES.ifElevated] === true ? 'once-elevated' : 'no'
}
