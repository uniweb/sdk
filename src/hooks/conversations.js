/** The member's saved conversations with the site's agent, in a component. */
import { CONVERSATION, ENTRIES } from '../engine.js'
import { cacheKey } from '../cache.js'
import { agentName } from '../agent.js'
import { readLanguages } from '../languages.js'
import { listConversations, removeConversation, renameConversation } from '../saved-conversations.js'
import { useWork } from './action.js'
import { stateOf, useMorePages, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * The member's saved conversations with the site's agent (`listConversations`), latest first: a
 * list a page shows beside the conversation, to reopen one with `useAgent`'s `resume(id)`. It is
 * read again as conversations are saved, renamed and removed, so one the member is having comes to
 * the top as it goes.
 *
 * ```jsx
 * const agent = useAgent({ save: true })
 * const { conversations, rename, remove } = useConversations()
 * return conversations.map(({ id, title }) => (
 *   <li key={id} aria-current={agent.saved?.id === id} onClick={() => agent.resume(id)}>{title}</li>
 * ))
 * ```
 *
 * - **`conversations`**: each `{ id, title, updated }`, the newest page of them. `more()` reads the
 *   next page onto it while `next` isn't `null`.
 * - **`rename(id, title)`** and **`remove(id)`**: a conversation open on the page shows its new
 *   title, or stops saving once removed. `working` is true while one is out, and `actionError` holds
 *   the last refusal.
 *
 * `status` is the read's: `ready`, `absent` on a site with no engine or with no one signed in,
 * `loading` and `error`.
 *
 * @param {{ agent?: string, limit?: number }} [options] - `agent`, the one of the foundation's agents
 *   whose conversations are listed, `default` unless named, as `useAgent` names it; `limit`, the rows
 *   a page holds, 50 unless named
 */
export function useConversations({ agent, limit } = {}) {
  const read = useRead({
    keyOf: (client) => cacheKey(client, ENTRIES.all, { schema: CONVERSATION.type, scope: 'mine', limit, agent: agentName(agent) ?? undefined, languages: readLanguages(client.website).join(',') }),
    run: () => listConversations({ agent, limit }),
    spec: { schema: CONVERSATION.type, list: true },
  })
  const listed = stateOf(read, null, true, { conversations: NONE, next: null })
  const pages = useMorePages({
    first: listed.status === 'ready' ? listed.conversations : null,
    next: listed.next,
    page: async (offset) => {
      const got = await listConversations({ agent, limit, offset })
      return { rows: got.conversations, next: got.next }
    },
  })
  const work = useWork()
  return {
    status: listed.status,
    error: listed.error,
    conversations: pages.rows ?? NONE,
    next: pages.next,
    more: pages.more,
    loadingMore: pages.loadingMore,
    moreError: pages.moreError,
    rename: (id, title) => work.act(() => renameConversation(id, title)),
    remove: (id) => work.act(() => removeConversation(id)),
    working: work.working,
    actionError: work.actionError,
    refresh: read.refresh,
  }
}
