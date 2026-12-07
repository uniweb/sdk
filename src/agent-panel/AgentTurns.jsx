/** The conversation with the site's agent, as `useAgent` answers it, drawn turn by turn. */
import { Fragment, useLayoutEffect, useRef } from 'react'
import { Prose, cn } from '@uniweb/kit'
import { Alert, Check, Cross, Hand, Info, Minus, Paperclip, Spinner, Square, Thinking } from './symbols.jsx'
import { NOTE, TOOL_STATE, wordOf } from './words.js'

/** A tool's states while it is on its way: the agent writing its input, then the page running it. */
const ON_ITS_WAY = new Set(['writing', 'asked', 'working'])

/** The symbol for each state of a tool's turn. */
const STATE_SYMBOL = {
  writing: Spinner,
  asked: Spinner,
  working: Spinner,
  held: Hand,
  done: Check,
  error: Alert,
  stopped: Square,
  skipped: Minus,
}

/** How near its end, in pixels, a conversation scrolled up still counts as at its end. */
const NEAR = 24

const PRIMARY = 'inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50'
const SECONDARY = 'inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-semibold text-heading hover:bg-muted disabled:opacity-50'

/**
 * The conversation: the member's words and the names of their files; the agent's words, as rich text
 * where the page asks `useAgent` for `richText`, while they stream; its thinking, folded, where the
 * page asks for it; each tool's line, with its state as a symbol; Confirm and Cancel for the work a
 * tool holds; and why a reply ended early. It scrolls itself, following its end as it grows unless
 * the member has scrolled up to read, so it is given a height: at most 28rem unless `className`
 * says otherwise.
 *
 * ```jsx
 * <AgentTurns agent={agent} words={words} renderTool={(turn, line) => line} />
 * ```
 *
 * @param {object} props
 * @param {object} props.agent - what `useAgent` answers
 * @param {object} [props.words] - the panel's words (`AgentPanel`)
 * @param {(turn: object, line: import('react').ReactNode) => import('react').ReactNode} [props.renderTool] -
 *   a tool's line, given the line the panel draws, to add to it or draw it otherwise, by the tool's
 *   `name`. Return `line` to keep it.
 * @param {(turn: object) => import('react').ReactNode} [props.renderHeld] - what the work a tool
 *   holds would do (`turn.held`, as the tool gave it), shown above Confirm and Cancel
 * @param {string} [props.className]
 */
export function AgentTurns({ agent, words, renderTool, renderHeld, className }) {
  const { turns, working } = agent
  const list = useRef(null)
  const following = useRef(true)

  useLayoutEffect(() => {
    const box = list.current
    if (box && following.current) box.scrollTop = box.scrollHeight
  }, [turns, working])

  const onScroll = () => {
    const box = list.current
    if (box) following.current = box.scrollHeight - box.scrollTop - box.clientHeight <= NEAR
  }

  // Something on the page shows the agent at work, unless it is the member's turn: a tool holds work.
  const last = turns.at(-1)
  const moving = last
    ? ((last.kind === 'agent' || last.kind === 'thinking') && last.streaming) || (last.kind === 'tool' && (ON_ITS_WAY.has(last.status) || last.status === 'held'))
    : false

  return (
    <ul
      ref={list}
      onScroll={onScroll}
      aria-label={wordOf(words, 'conversation')}
      aria-busy={working || undefined}
      className={cn('flex max-h-[28rem] flex-col gap-2.5 overflow-y-auto', className)}
    >
      {turns.map((turn, i) => (
        <Turn key={i} turn={turn} agent={agent} words={words} renderTool={renderTool} renderHeld={renderHeld} />
      ))}
      {working && !moving && (
        <li role='status' className='flex items-center gap-2 text-sm text-subtle'>
          <Spinner />
          {wordOf(words, 'working')}
        </li>
      )}
    </ul>
  )
}

function Turn({ turn, agent, words, renderTool, renderHeld }) {
  switch (turn.kind) {
    case 'member':
      return (
        <li className='ml-8 rounded-xl bg-muted px-3.5 py-2.5 text-sm text-body'>
          {turn.text && <p className='whitespace-pre-wrap break-words'>{turn.text}</p>}
          {turn.files?.length > 0 && (
            <p className={cn('flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-subtle', turn.text && 'mt-1')}>
              <Paperclip className='size-3.5' />
              {wordOf(words, 'attached')}
              {turn.files.map((file, i) => (
                <Fragment key={i}>
                  {(i > 0 || wordOf(words, 'attached')) && ' '}
                  <span className='break-all'>{file.name}</span>
                </Fragment>
              ))}
            </p>
          )}
        </li>
      )
    case 'agent':
      return (
        <li className='mr-8 rounded-xl border border-border px-3.5 py-2.5 text-sm text-body'>
          <Said turn={turn} />
        </li>
      )
    case 'thinking':
      return (
        <li className='text-xs text-subtle'>
          <details>
            <summary className='inline-flex cursor-pointer select-none items-center gap-1.5 hover:text-heading'>
              <Thinking className='size-3.5' />
              {wordOf(words, 'thinking')}
              {turn.streaming && <Spinner className='size-3' />}
            </summary>
            <p className='mt-1 whitespace-pre-wrap break-words border-l-2 border-border pl-3'>{turn.text}</p>
          </details>
        </li>
      )
    case 'tool':
      return <ToolTurn turn={turn} agent={agent} words={words} renderTool={renderTool} renderHeld={renderHeld} />
    case 'note':
      return (
        <li className='flex items-center gap-1.5 text-xs text-subtle'>
          <Info className='size-3.5' />
          {wordOf(words, NOTE[turn.note])}
        </li>
      )
  }
  return null
}

/**
 * The agent's words: as rich text where the turn holds it, drawn by kit's `Prose`, and as they are
 * until the Markdown reader has loaded.
 */
function Said({ turn }) {
  if (turn.richText?.content?.length) return <Prose content={turn.richText} size='sm' className='[&>:first-child]:mt-0 [&>:last-child]:mb-0' />
  return <p className='whitespace-pre-wrap break-words'>{turn.text}</p>
}

function ToolTurn({ turn, agent, words, renderTool, renderHeld }) {
  const line = <ToolLine turn={turn} words={words} />
  const held = turn.status === 'held'
  return (
    <li className={cn('text-xs text-subtle', held && 'rounded-xl border border-border px-3.5 py-2.5 text-sm')}>
      <div className='flex flex-wrap items-center gap-x-1.5 gap-y-1'>{renderTool ? renderTool(turn, line) : line}</div>
      {held && (
        <>
          {renderHeld && <div className='mt-2 text-body'>{renderHeld(turn)}</div>}
          <div className='mt-2 flex flex-wrap gap-2'>
            <button type='button' onClick={() => agent.confirm(turn.id)} className={PRIMARY}>
              <Check className='size-3.5' />
              {wordOf(words, 'confirm')}
            </button>
            <button type='button' onClick={() => agent.cancel(turn.id)} className={SECONDARY}>
              <Cross className='size-3.5' />
              {wordOf(words, 'cancel')}
            </button>
          </div>
        </>
      )}
    </li>
  )
}

/**
 * A tool's line: its state as a symbol, then its own word (`words.tools[name]`) and its state's. A
 * tool's word that is a function of `{ status, written }` says the whole line.
 */
function ToolLine({ turn, words }) {
  const Drawn = STATE_SYMBOL[turn.status] ?? Info
  const own = words?.tools?.[turn.name]
  const values = { status: turn.status, written: turn.written }
  if (typeof own === 'function') {
    return (
      <>
        <Drawn className={cn('size-3.5', turn.status === 'error' && 'text-error')} />
        <span>{own(values)}</span>
      </>
    )
  }
  const state = wordOf(words, TOOL_STATE[turn.status], values)
  const named = typeof own === 'string' && own ? own : null
  return (
    <>
      <Drawn className={cn('size-3.5', turn.status === 'error' && 'text-error')} />
      {named && <span className='font-medium text-body'>{named}</span>}
      {named && state && ' '}
      {state && <span>{state}</span>}
    </>
  )
}
