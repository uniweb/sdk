/** A member's conversation with the site's agent, ready-made. */
import { useState } from 'react'
import { cn } from '@uniweb/kit'
import { AgentConversations } from './AgentConversations.jsx'
import { AgentInput } from './AgentInput.jsx'
import { AgentTurns } from './AgentTurns.jsx'
import { Again, Alert, Conversations, Info, Plus } from './symbols.jsx'
import { failureOf, saveNoteOf, wordOf } from './words.js'

/**
 * A member's conversation with the site's agent, drawn from what `useAgent` and `useConversations`
 * answer: the member's saved conversations, folded, and New conversation; the welcome and the
 * suggestions before the first message; the conversation (`AgentTurns`); why the last message failed,
 * with Try again where `agent.canRetry` says asking again may bring the answer; why the conversation
 * isn't saved; and the box (`AgentInput`). It draws nothing until the agent is `ready`.
 *
 * ```jsx
 * import { useAgent, useConversations } from '@uniweb/sdk'
 * import { AgentPanel } from '@uniweb/sdk/agent-panel'
 *
 * const agent = useAgent({ name: 'assistant', save: true, richText: true, instructions, tools })
 * const conversations = useConversations()
 * return <AgentPanel agent={agent} conversations={conversations} words={words} suggestions={starters} />
 * ```
 *
 * It is drawn with Tailwind and kit's theme tokens, so it takes the site's theme: the foundation's
 * stylesheet imports `@uniweb/sdk/agent-panel.css`, which has Tailwind read the panel's files, and
 * kit's `prose-tokens.css` for the agent's words. It brings no words: each is the foundation's, in
 * `words`, and where one isn't given the panel shows a symbol or nothing.
 *
 * @param {object} props
 * @param {object} props.agent - what `useAgent` answers
 * @param {object} [props.conversations] - what `useConversations` answers, where the page saves the
 *   conversation (`useAgent`'s `save`): without it, no saved conversations are listed
 * @param {object} [props.words] - the panel's words, each optional: a string, holding `{name}` for
 *   each value it shows, or a function of those values. Those a screen reader says, such as
 *   `conversation` and `remove`, are strings
 * @param {import('react').ReactNode} [props.welcome] - what the panel shows before the first message
 * @param {string[]} [props.suggestions] - messages the member can send with a click, before the first
 * @param {(turn: object, line: import('react').ReactNode) => import('react').ReactNode} [props.renderTool] -
 *   a tool's line, as `AgentTurns` takes it
 * @param {(turn: object) => import('react').ReactNode} [props.renderHeld] - what a tool's held work
 *   would do, as `AgentTurns` takes it
 * @param {string} [props.className]
 */
export function AgentPanel({ agent, conversations, words, welcome, suggestions, renderTool, renderHeld, className }) {
  const [reopenError, setReopenError] = useState(null)
  if (agent?.status !== 'ready') return null

  const { turns, working, actionError } = agent
  const saved = conversations?.conversations ?? []
  const fresh = turns.length === 0 && !working
  const restart = turns.length > 0 && !working
  const failure = actionError ? (actionError === reopenError ? { key: 'notReopened' } : failureOf(actionError)) : null
  const note = saveNoteOf(agent)

  const reopen = (id) =>
    agent.resume(id).then(
      () => setReopenError(null),
      (error) => setReopenError(error),
    )

  return (
    <div className={cn('flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-body', className)}>
      {(saved.length > 0 || restart) && (
        <div className='flex items-start gap-2'>
          {saved.length > 0 && (
            <details className='min-w-0 flex-1'>
              <summary className='inline-flex cursor-pointer select-none items-center gap-1.5 text-xs font-semibold text-subtle hover:text-heading'>
                <Conversations className='size-3.5' />
                {wordOf(words, 'savedConversations')}
                {wordOf(words, 'savedConversations') && ' '}
                <span>
                  ({saved.length}
                  {conversations.next ? '+' : ''})
                </span>
              </summary>
              <AgentConversations agent={agent} conversations={conversations} words={words} onReopen={reopen} className='mt-2 max-h-52 overflow-y-auto' />
            </details>
          )}
          {restart && (
            <button type='button' onClick={agent.reset} className='ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-subtle hover:text-heading'>
              <Plus className='size-3.5' />
              {wordOf(words, 'newConversation')}
            </button>
          )}
        </div>
      )}
      {fresh ? (
        (welcome || suggestions?.length > 0) && (
          <div className='flex flex-col gap-3'>
            {welcome}
            {suggestions?.length > 0 && (
              <div role='group' aria-label={wordOf(words, 'suggestions')} className='flex flex-wrap gap-2'>
                {suggestions.map((suggestion, i) => (
                  <button
                    key={i}
                    type='button'
                    onClick={() => agent.send(suggestion).catch(() => {})}
                    className='rounded-full border border-border px-3.5 py-1.5 text-sm font-medium text-heading hover:bg-muted'
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      ) : (
        <AgentTurns agent={agent} words={words} renderTool={renderTool} renderHeld={renderHeld} />
      )}
      {failure && (
        <div role='alert' className='flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-error-subtle px-3.5 py-2.5 text-sm text-error'>
          <span className='inline-flex items-center gap-1.5'>
            <Alert />
            {wordOf(words, failure.key, failure.values)}
          </span>
          {agent.canRetry && (
            <>
              {' '}
              <button type='button' onClick={() => agent.retry().catch(() => {})} className='inline-flex items-center gap-1 font-semibold underline'>
                <Again className='size-3.5' />
                {wordOf(words, 'again')}
              </button>
            </>
          )}
        </div>
      )}
      {note && (
        <p className='flex items-center gap-1.5 text-xs text-subtle'>
          <Info className='size-3.5' />
          {wordOf(words, note)}
        </p>
      )}
      <AgentInput agent={agent} words={words} />
    </div>
  )
}
