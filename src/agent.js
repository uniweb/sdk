/**
 * The site's agent as its owner offers it to the viewer: whether they may work with it, which of
 * the foundation's tools it may use, its model, and the viewer's credits for the month. No React.
 */
import { AGENT } from './engine.js'
import { readingClient, send } from './client.js'
import { cacheKey, load } from './cache.js'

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
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: 'ready'|'forbidden'|'none'|'absent', agent: object|null }>}
 */
export async function readAgent({ signal } = {}) {
  const client = readingClient()
  if (!client) return { status: 'absent', agent: null }
  return askAgent(client, signal)
}

/** The viewer's read of the agent, through the site's cache, where `useAgent` keeps it. */
export function readAgentFor(client) {
  return load(client, agentKey(client), () => askAgent(client), AGENT_SPEC)
}

/** The key the viewer's read of the agent is kept under. */
export function agentKey(client) {
  return cacheKey(client, AGENT.door)
}

async function askAgent(client, signal) {
  let answer
  try {
    answer = await send(client, 'GET', AGENT.door, { signal })
  } catch (error) {
    if (error.kind === 'auth') return { status: 'absent', agent: null }
    throw error
  }
  const agent = answer && typeof answer === 'object' ? answer : {}
  if (agent[AGENT.available] !== true) return { status: 'none', agent }
  if (agent[AGENT.canUse] !== true) return { status: 'forbidden', agent }
  return { status: 'ready', agent }
}
