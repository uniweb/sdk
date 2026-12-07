/** The member's saved conversations with the site's agent, to reopen, rename or delete. */
import { useRef, useState } from 'react'
import { cn } from '@uniweb/kit'
import { Alert, ChevronDown, Cross, Pencil, Spinner, Trash } from './symbols.jsx'
import { whenOf, wordOf } from './words.js'

const ACTION = 'shrink-0 rounded-md p-1 text-subtle hover:bg-muted hover:text-heading disabled:opacity-50'

/**
 * The member's saved conversations, as `useConversations` answers them, latest first: the one open
 * marked, each reopened at a click in place of the one open, renamed, or deleted once a second click
 * says so. Deleting the open one starts a new conversation. A date shows in the site's language. It
 * draws nothing while the member has no saved conversation.
 *
 * ```jsx
 * const conversations = useConversations()
 * <AgentConversations agent={agent} conversations={conversations} words={words} />
 * ```
 *
 * @param {object} props
 * @param {object} props.agent - what `useAgent` answers, with `save`
 * @param {object} props.conversations - what `useConversations` answers
 * @param {object} [props.words] - the panel's words (`AgentPanel`)
 * @param {(id: string) => Promise<void>|void} [props.onReopen] - what reopening a conversation does:
 *   `agent.resume(id)` unless given. A failure is `agent.actionError`'s to say
 * @param {string} [props.className]
 */
export function AgentConversations({ agent, conversations, words, onReopen, className }) {
  const [asking, setAsking] = useState(null)
  const [renaming, setRenaming] = useState(null)
  const [problem, setProblem] = useState(null)
  // A rename is settled once, by Enter, Escape or leaving the field, whichever comes first.
  const settled = useRef(null)
  const rows = conversations?.conversations ?? []
  if (!rows.length) return null

  const busy = agent.working || conversations.working
  const open = agent.saved?.id ?? null

  const reopen = (id) => {
    if (id === open) return
    setProblem(null)
    Promise.resolve(onReopen ? onReopen(id) : agent.resume(id)).catch(() => {})
  }

  const remove = (id) => {
    setAsking(null)
    setProblem(null)
    const wasOpen = id === open
    conversations.remove(id).then(
      () => wasOpen && agent.reset(),
      () => setProblem('notRemoved'),
    )
  }

  const startRenaming = (id) => {
    settled.current = null
    setAsking(null)
    setRenaming(id)
  }

  const rename = (id, title, keep) => {
    if (settled.current === id) return
    settled.current = id
    setRenaming(null)
    const named = typeof title === 'string' ? title.trim() : ''
    if (keep || !named || named === rows.find((row) => row.id === id)?.title) return
    setProblem(null)
    conversations.rename(id, named).catch(() => setProblem('notRenamed'))
  }

  return (
    <div className={cn('text-sm', className)}>
      <ul aria-label={wordOf(words, 'savedConversations')} className='flex flex-col gap-0.5'>
        {rows.map(({ id, title, updated }) => {
          const named = title || wordOf(words, 'untitled') || ''
          const current = id === open
          return (
            <li key={id} className='flex items-center gap-1'>
              {renaming === id ? (
                <input
                  autoFocus
                  defaultValue={title ?? ''}
                  aria-label={wordOf(words, 'rename', { title: named })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      rename(id, event.currentTarget.value)
                    } else if (event.key === 'Escape') rename(id, null, true)
                  }}
                  onBlur={(event) => rename(id, event.currentTarget.value)}
                  className='min-w-0 flex-1 rounded-lg border border-border bg-transparent px-2 py-1 text-body focus:outline-none focus:ring-2 focus:ring-ring'
                />
              ) : (
                <button
                  type='button'
                  disabled={busy}
                  aria-current={current ? 'true' : undefined}
                  onClick={() => reopen(id)}
                  className={cn('min-w-0 flex-1 truncate rounded-lg px-2 py-1 text-left hover:bg-muted disabled:opacity-50', current ? 'font-semibold text-heading' : 'text-body')}
                >
                  {named}
                </button>
              )}
              {updated && (
                <>
                  {' '}
                  <time dateTime={updated} className='shrink-0 text-xs text-subtle'>
                    {whenOf(updated)}
                  </time>
                </>
              )}
              {asking === id ? (
                <span className='inline-flex shrink-0 items-center gap-1'>
                  <button type='button' onClick={() => remove(id)} className='inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-error hover:bg-error-subtle'>
                    <Trash className='size-3.5' />
                    {wordOf(words, 'removeOne')}
                  </button>
                  <button type='button' onClick={() => setAsking(null)} className='inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-subtle hover:text-heading'>
                    <Cross className='size-3.5' />
                    {wordOf(words, 'keep')}
                  </button>
                </span>
              ) : (
                <>
                  <button type='button' disabled={busy} aria-label={wordOf(words, 'rename', { title: named })} onClick={() => startRenaming(id)} className={ACTION}>
                    <Pencil className='size-3.5' />
                  </button>
                  <button type='button' disabled={busy} aria-label={wordOf(words, 'remove', { title: named })} onClick={() => setAsking(id)} className={ACTION}>
                    <Trash className='size-3.5' />
                  </button>
                </>
              )}
            </li>
          )
        })}
      </ul>
      {conversations.next && (
        <button
          type='button'
          disabled={conversations.loadingMore}
          onClick={conversations.more}
          className='mt-1 inline-flex items-center gap-1 px-2 text-xs font-semibold text-subtle hover:text-heading disabled:opacity-50'
        >
          {conversations.loadingMore ? <Spinner className='size-3.5' /> : <ChevronDown className='size-3.5' />}
          {wordOf(words, 'more')}
        </button>
      )}
      {problem && (
        <p role='alert' className='mt-1 flex items-center gap-1.5 px-2 text-xs text-error'>
          <Alert className='size-3.5' />
          {wordOf(words, problem)}
        </p>
      )}
    </div>
  )
}
