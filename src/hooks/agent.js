/** The site's agent, in a component: whether the viewer may work with it, and their conversation with it. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AGENT_SPEC, agentKey, readAgent } from '../agent.js'
import { getClient, viewerKey } from '../client.js'
import { openConversation, resumeConversation } from '../conversation.js'
import { UniwebError } from '../errors.js'
import { stateOf, useRead } from './read.js'

const IDLE = Object.freeze({ status: 'idle', turns: Object.freeze([]), error: null, canRetry: false, credits: null, saved: null, saveError: null, saveStopped: false })
const NOT_RESUMING = Object.freeze({ working: false, error: null })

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
 * conversation as `openConversation` shows it, with the agent's words as rich text too where the
 * page asks with `richText: true`; `working` whether the agent is answering or a tool runs;
 * `actionError` why the last message failed; and `canRetry` whether asking again may bring the
 * answer, for a failure a moment may change, after the conversation asked again twice by itself.
 * `send(text, { files })` sends the member's words and files; `stop()` stops the reply or the tool
 * running; `retry()` asks again where the last message went unanswered; `reset()` starts a new
 * conversation. `confirm(id)` and `cancel(id)` answer a tool turn whose `status` is `held`, the
 * member confirming what it holds or not. A reply still coming when the component goes away is
 * stopped, since its tools may drive the page.
 *
 * With `save`, the conversation is kept on the engine as it goes (`openConversation`): `saved` is
 * the conversation as it is kept, `{ id, title }`, once its first exchange is, `saveError` why the
 * last save failed, and `saveStopped` whether it is saved no more, as once it went on elsewhere.
 * `resume(id)` reopens one of the member's saved conversations (`useConversations`) in place of the
 * one open, to go on with it; `working` is true while it is read, `actionError` holds why it
 * couldn't be, and `canRetry` is false while it does.
 *
 * The page's options are taken at the conversation's first message, but for each tool's `run`, which
 * is always the latest render's.
 *
 * A foundation may offer several agents (`src/agents/`), each its owner admits apart: `agent` names
 * the one the page talks to, and none is `default`. The read, every message and the conversations
 * `resume` reopens are that agent's.
 *
 * @param {object} [options] - `name`, `'agent'` unless given, `agent`, and as `openConversation` takes them
 * @returns {{ status: string, agent: object|null, error: Error|null, refresh: () => void, credits: object|null,
 *   turns: object[], working: boolean, actionError: Error|null, canRetry: boolean, send: (text?: string, options?: { files?: Iterable<Blob> }) => Promise<void>,
 *   stop: () => void, retry: () => Promise<void>, reset: () => void, confirm: (id: string) => void, cancel: (id: string) => void,
 *   saved: { id: string, title: string }|null, saveError: Error|null, saveStopped: boolean, resume: (id: string) => Promise<void> }}
 */
export function useAgent({ name = 'agent', agent, instructions, tools, maxTokens, effort, showThinking, richText, maxRounds, save } = {}) {
  const read = useRead({ keyOf: (client) => agentKey(client, agent), run: () => readAgent({ agent }), spec: AGENT_SPEC })
  const client = getClient()
  const viewer = client ? viewerKey(client) : null
  // Each tool's `run` is the latest render's, so a conversation kept for the visit runs this page's.
  const latest = useRef(tools)
  latest.current = tools
  const [generation, setGeneration] = useState(0)
  const [opened, setOpened] = useState({ conversation: null, refused: null })
  const [resuming, setResuming] = useState(NOT_RESUMING)

  useEffect(() => {
    if (!client) return
    try {
      setOpened({ conversation: openConversation(name, { agent, instructions, tools: bound(latest), maxTokens, effort, showThinking, richText, maxRounds, save }), refused: null })
    } catch (refused) {
      setOpened({ conversation: null, refused })
    }
    // The other options are taken at the first message; another name, viewer or reset opens another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, viewer, name, agent, generation])

  const { conversation, refused } = opened
  // A conversation put away, by another or by the component going, is stopped.
  useEffect(() => () => conversation?.stop(), [conversation])
  const listen = useCallback((listener) => (conversation ? conversation.subscribe(listener) : () => {}), [conversation])
  const snapshotOf = () => conversation?.state ?? IDLE
  const state = useSyncExternalStore(listen, snapshotOf, () => IDLE)

  const send = useCallback(
    (text, sending) => {
      setResuming(NOT_RESUMING)
      return conversation ? conversation.send(text, sending) : Promise.reject(refused ?? UniwebError.disabled())
    },
    [conversation, refused],
  )
  const stop = useCallback(() => conversation?.stop(), [conversation])
  const retry = useCallback(() => (conversation ? conversation.retry() : Promise.resolve()), [conversation])
  const reset = useCallback(() => {
    conversation?.close()
    setResuming(NOT_RESUMING)
    setGeneration((n) => n + 1)
  }, [conversation])
  const resume = useCallback(
    async (id) => {
      setResuming({ working: true, error: null })
      try {
        setOpened({ conversation: await resumeConversation(name, id, { agent: agent ?? null, tools: bound(latest), maxTokens, effort, showThinking, richText, maxRounds }), refused: null })
        setResuming(NOT_RESUMING)
      } catch (error) {
        setResuming({ working: false, error })
        throw error
      }
    },
    [name, agent, maxTokens, effort, showThinking, richText, maxRounds],
  )
  const confirm = useCallback((id) => conversation?.confirm(id), [conversation])
  const cancel = useCallback((id) => conversation?.cancel(id), [conversation])

  const door = stateOf(read, refused, true, { agent: null })
  return {
    ...door,
    credits: state.credits ?? door.agent?.credits ?? null,
    turns: state.turns,
    working: state.status === 'working' || resuming.working,
    actionError: resuming.error ?? state.error,
    // A conversation that couldn't be reopened leaves the open one as it was, and asking it again
    // answers nothing the member asked.
    canRetry: !resuming.working && !resuming.error && state.canRetry === true,
    saved: state.saved ?? null,
    saveError: state.saveError ?? null,
    saveStopped: state.saveStopped === true,
    send,
    stop,
    retry,
    reset,
    resume,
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
