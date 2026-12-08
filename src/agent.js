/**
 * The site's agent as its owner offers it to the viewer: whether they may work with it, which of
 * the foundation's tools it may use, its model, and the viewer's credits for the month. No React.
 */
import { AGENT } from './engine.js'
import { readingClient, send } from './client.js'
import { cacheKey, load } from './cache.js'
import { UniwebError } from './errors.js'

/** What a read of the agent is of, so the site's cache keeps it for the viewer. */
export const AGENT_SPEC = Object.freeze({ agent: true })

/**
 * The agent as the site's owner offers it to the viewer:
 * - `ready`: the owner turned it on, and admitted this member;
 * - `forbidden`: it is on, and the owner did not admit this member;
 * - `none`: the site offers no agent now: its owner has not turned it on;
 * - `absent`: no one is signed in, or the site has no engine, and nothing is asked.
 *
 * `agent` is the engine's answer as it gives it, `null` when `absent`: `tools`, the names of the
 * foundation's tools the owner offers, `null` for every one; `abilities`, what the viewer's agent may
 * use besides, such as `pictures`; `model`, the owner's; and `credits`, the
 * viewer's month, `{ period, used, allowance }`, `null` to a member not admitted. The site's own month
 * is the owner's, and not on it.
 *
 * A foundation may offer several agents, each the owner admits apart (`src/agents/`): `agent` names
 * the one read, and none is `default`.
 *
 * @param {{ agent?: string, signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'forbidden'|'none'|'absent', agent: object|null }>}
 */
export async function readAgent({ agent, signal } = {}) {
  const client = readingClient()
  if (!client) return { status: 'absent', agent: null }
  return askAgent(client, agentName(agent), signal)
}

/** The viewer's read of one of the agents, through the site's cache, where `useAgent` keeps it. */
export function readAgentFor(client, agent = null) {
  return load(client, agentKey(client, agent), () => askAgent(client, agentName(agent)), AGENT_SPEC)
}

/** The key the viewer's read of an agent is kept under. */
export function agentKey(client, agent = null) {
  return cacheKey(client, AGENT.door, { [AGENT.agent]: agentName(agent) ?? undefined })
}

/**
 * Which of the foundation's agents is meant, by its name: `null` for `default`, the agent a call that
 * names none is to, which it then doesn't name.
 *
 * @param {string|null|undefined} agent
 * @returns {string|null}
 * @throws {UniwebError} `invalid` for a name that is no agent's
 */
export function agentName(agent) {
  if (agent == null || agent === AGENT.defaultAgent) return null
  if (typeof agent !== 'string' || !AGENT_NAME.test(agent)) {
    throw UniwebError.invalid('Agent', `an agent is named as its file in src/agents/ is, 1 to 128 letters, digits, _ or -; got ${JSON.stringify(agent)}`)
  }
  return agent
}

const AGENT_NAME = /^[A-Za-z0-9_-]{1,128}$/

async function askAgent(client, name, signal) {
  let answer
  try {
    answer = await send(client, 'GET', AGENT.door, { query: name ? { [AGENT.agent]: name } : undefined, signal })
  } catch (error) {
    if (error.kind === 'auth') return { status: 'absent', agent: null }
    throw error
  }
  const agent = answer && typeof answer === 'object' ? answer : {}
  if (agent[AGENT.available] !== true) return { status: 'none', agent }
  if (agent[AGENT.canUse] !== true) return { status: 'forbidden', agent }
  return { status: 'ready', agent }
}
