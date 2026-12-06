/** The site's agent, in a component: whether the viewer may work with it, and their conversation with it. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AGENT_SPEC, agentKey, readAgent } from '../agent.js'
import { getClient, viewerKey } from '../client.js'
import { openConversation } from '../conversation.js'
import { UniwebError } from '../errors.js'
import { stateOf, useRead } from './read.js'

const IDLE = Object.freeze({ status: 'idle', turns: Object.freeze([]), error: null, credits: null })

/**
 * The site's agent as its owner offers it to the viewer (`readAgent`), and the viewer's conversation
 * with it (`openConversation`), kept for the visit under `name`, so a member who leaves the page and
 * comes back finds it.
 *
 * ```jsx
 * import draftCourse from '../../tools/draft_course.js' // the declaration, in src/tools/
 *
 * const agent = useAgent({
 *   name: 'drafting',
 *   instructions: 'You help an instructor draft a course…',
 *   tools: { draft_course: { ...draftCourse, run: (input) => preview(input) } },
 * })
 * if (agent.status !== 'ready') return null
 * return <Chat turns={agent.turns} working={agent.working} onSend={agent.send} onStop={agent.stop} />
 * ```
 *
 * `status` is the agent's: `ready` for a member the owner admitted, `forbidden` for one not admitted,
 * `none` where the site offers no agent now, `absent` with no one signed in or no engine, `loading`
 * and `error`. `agent` is the engine's answer: `tools`, `model` and `credits`. `credits` is the
 * viewer's month as last counted, after the last call or else as the agent was read. `turns` is the
 * conversation as `openConversation` shows it, `working` whether the agent is answering or a tool
 * runs, and `actionError` why the last message failed. `send(text, { files })` sends the member's
 * words and files; `stop()` stops the reply or the tool running; `retry()` asks again where the last
 * message went unanswered; `reset()` starts a new conversation. `confirm(id)` and `cancel(id)` answer
 * a tool turn whose `status` is `held`, the member confirming what it holds or not. A reply still
 * coming when the component goes away is stopped, since its tools may drive the page.
 *
 * The page's options are taken at the conversation's first message, but for each tool's `run`, which
 * is always the latest render's.
 *
 * @param {object} [options] - `name`, `'agent'` unless given, and as `openConversation` takes them
 * @returns {{ status: string, agent: object|null, error: Error|null, refresh: () => void, credits: object|null,
 *   turns: object[], working: boolean, actionError: Error|null, send: (text?: string, options?: { files?: Iterable<Blob> }) => Promise<void>,
 *   stop: () => void, retry: () => Promise<void>, reset: () => void, confirm: (id: string) => void, cancel: (id: string) => void }}
 */
export function useAgent({ name = 'agent', instructions, tools, maxTokens, effort, showThinking, maxRounds } = {}) {
  const read = useRead({ keyOf: (client) => agentKey(client), run: () => readAgent(), spec: AGENT_SPEC })
  const client = getClient()
  const viewer = client ? viewerKey(client) : null
  // Each tool's `run` is the latest render's, so a conversation kept for the visit runs this page's.
  const latest = useRef(tools)
  latest.current = tools
  const [generation, setGeneration] = useState(0)
  const [opened, setOpened] = useState({ conversation: null, refused: null })

  useEffect(() => {
    if (!client) return undefined
    let conversation
    try {
      conversation = openConversation(name, { instructions, tools: bound(latest), maxTokens, effort, showThinking, maxRounds })
    } catch (refused) {
      setOpened({ conversation: null, refused })
      return undefined
    }
    setOpened({ conversation, refused: null })
    return () => conversation.stop()
    // The other options are taken at the first message; another name, viewer or reset opens another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, viewer, name, generation])

  const { conversation, refused } = opened
  const listen = useCallback((listener) => (conversation ? conversation.subscribe(listener) : () => {}), [conversation])
  const snapshotOf = () => conversation?.state ?? IDLE
  const state = useSyncExternalStore(listen, snapshotOf, () => IDLE)

  const send = useCallback((text, sending) => (conversation ? conversation.send(text, sending) : Promise.reject(refused ?? UniwebError.disabled())), [conversation, refused])
  const stop = useCallback(() => conversation?.stop(), [conversation])
  const retry = useCallback(() => (conversation ? conversation.retry() : Promise.resolve()), [conversation])
  const reset = useCallback(() => {
    conversation?.close()
    setGeneration((n) => n + 1)
  }, [conversation])
  const confirm = useCallback((id) => conversation?.confirm(id), [conversation])
  const cancel = useCallback((id) => conversation?.cancel(id), [conversation])

  const door = stateOf(read, refused, true, { agent: null })
  return {
    ...door,
    credits: state.credits ?? door.agent?.credits ?? null,
    turns: state.turns,
    working: state.status === 'working',
    actionError: state.error,
    send,
    stop,
    retry,
    reset,
    confirm,
    cancel,
  }
}

/** The page's tools, each `run` reaching the latest render's. */
function bound(latest) {
  const tools = latest.current
  if (!tools || typeof tools !== 'object' || Array.isArray(tools)) return tools
  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [
      name,
      tool && typeof tool.run === 'function' ? { ...tool, run: (input, context) => (latest.current?.[name]?.run ?? tool.run)(input, context) } : tool,
    ]),
  )
}
