/** The box a member writes to the site's agent in. */
import { useState } from 'react'
import { cn } from '@uniweb/kit'
import { Cross, Paperclip, Send, Square } from './symbols.jsx'
import { wordOf } from './words.js'

const PRIMARY = 'inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50'
const SECONDARY = 'inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-semibold text-heading hover:bg-muted disabled:opacity-50'

/**
 * Whether a message the engine refused comes back to the box: one too large to send, to send with
 * less, and one with a file the agent can't read, to send without it.
 */
function comesBack(error) {
  return error?.kind === 'too-large' || (error?.kind === 'invalid' && Boolean(error.extensions?.file))
}

/**
 * The box: the member's words, the files they attach with a way to take one back, Send, and Stop
 * while the agent works. ⌘-Enter or Ctrl-Enter sends. The member may write while the agent answers,
 * and sends once it is done, or while a tool holds work for them to confirm, when their message is
 * their answer: the work held is cancelled, and the message goes after. A message refused for its
 * size, or for a file the agent can't read, comes back to the box, with its files but that one.
 *
 * ```jsx
 * <AgentInput agent={agent} words={words} />
 * ```
 *
 * @param {object} props
 * @param {object} props.agent - what `useAgent` answers
 * @param {object} [props.words] - the panel's words (`AgentPanel`)
 * @param {string} [props.className]
 */
export function AgentInput({ agent, words, className }) {
  const [text, setText] = useState('')
  const [files, setFiles] = useState([])
  const held = agent.turns.some((turn) => turn.kind === 'tool' && turn.status === 'held')
  const takes = !agent.working || held
  const ready = takes && Boolean(text.trim() || files.length)

  const send = (event) => {
    event?.preventDefault()
    if (!ready) return
    const said = text.trim()
    const picked = files
    setText('')
    setFiles([])
    agent.send(said, { files: picked }).catch((error) => {
      if (!comesBack(error)) return
      setText((now) => now || said)
      setFiles((now) => (now.length ? now : picked.filter((file) => file.name !== error.extensions?.file)))
    })
  }

  const attach = (event) => {
    const picked = [...(event.target.files ?? [])]
    event.target.value = ''
    setFiles((now) => [...now, ...picked])
  }

  return (
    <form onSubmit={send} className={cn('flex flex-col gap-2', className)}>
      {files.length > 0 && (
        <ul className='flex flex-wrap gap-1.5'>
          {files.map((file, i) => (
            <li key={i} className='inline-flex max-w-full items-center gap-1 rounded-full bg-muted py-1 pl-2.5 pr-1.5 text-xs text-body'>
              <span className='truncate'>{file.name}</span>
              <button
                type='button'
                aria-label={wordOf(words, 'removeFile', { file: file.name })}
                onClick={() => setFiles((now) => now.filter((_, j) => j !== i))}
                className='rounded-full p-0.5 text-subtle hover:text-heading'
              >
                <Cross className='size-3' />
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => event.key === 'Enter' && (event.metaKey || event.ctrlKey) && send(event)}
        rows={3}
        placeholder={wordOf(words, 'placeholder')}
        className='w-full resize-y rounded-xl border border-border bg-transparent px-3.5 py-2.5 text-sm text-body placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-ring'
      />
      <div className='flex flex-wrap items-center gap-2'>
        {/* The label is the hidden input's positioned box: `sr-only` places it absolutely, and with no
            positioned box around it, it takes the page's, so in a page that scrolls an inner box a long
            conversation would push it below the window and stretch the page. */}
        <label className={cn(SECONDARY, 'relative cursor-pointer focus-within:ring-2 focus-within:ring-ring')}>
          <Paperclip className='size-3.5' />
          {wordOf(words, 'attach')}
          <input type='file' multiple className='sr-only' onChange={attach} />
        </label>
        {wordOf(words, 'filesNote') && <span className='text-xs text-subtle'>{wordOf(words, 'filesNote')}</span>}
        <span className='ml-auto flex items-center gap-2'>
          {agent.working && (
            <button type='button' onClick={agent.stop} className={SECONDARY}>
              <Square className='size-3.5' />
              {wordOf(words, 'stop')}
            </button>
          )}
          {takes && (
            <button type='submit' disabled={!ready} className={PRIMARY}>
              <Send className='size-3.5' />
              {wordOf(words, 'send')}
            </button>
          )}
        </span>
      </div>
    </form>
  )
}
