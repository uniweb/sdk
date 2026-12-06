/**
 * `@uniweb/sdk/tools` — what a foundation's agent tools are written with. No React.
 *
 * The agent reads and writes Markdown, and an entry's rich text is stored as a document in the
 * stored rich-text vocabulary (`@uniweb/content-reader/vocabulary`). These turn one into the other
 * with the readers a project's build uses, so what the agent writes is stored as a file's text
 * would be. The Markdown reader and writer load the first time one is used, so a page that never
 * runs a tool carries neither.
 *
 * ```js
 * import { richTextOf } from '@uniweb/sdk/tools'
 *
 * run: async ({ title, body }) => {
 *   await writeItems({ schema: '@/note', uuid, ops: { kind: 'update', item, data: { title, body: await richTextOf(body) } } })
 *   return 'Saved.'
 * }
 * ```
 *
 * The agent's own words are Markdown too: `richTextOf(text)` makes them rich text, which kit's
 * `<Prose>` draws as it draws every rich text, HTML in them staying the text it is.
 */
import { UniwebError } from './errors.js'

let reading = null
let writing = null

/** The Markdown reader and the vocabulary's cleaner, loaded once; a load that failed is tried again. */
function reader() {
  reading ??= Promise.all([import('@uniweb/content-reader'), import('@uniweb/content-reader/vocabulary')]).catch((error) => {
    reading = null
    throw error
  })
  return reading
}

/** The Markdown writer, loaded once; a load that failed is tried again. */
function writer() {
  writing ??= import('@uniweb/content-writer').catch((error) => {
    writing = null
    throw error
  })
  return writing
}

/**
 * Markdown as stored rich text: read as a project's files are, and kept to the stored vocabulary.
 * HTML in it is not markup: it stays the text it is, shown as written, but for `<br>`, a line break.
 *
 * @param {string} markdown
 * @returns {Promise<object>} the document, `{ type: 'doc', content }`
 * @throws {UniwebError} `invalid` for a value that isn't text
 */
export async function richTextOf(markdown) {
  if (typeof markdown !== 'string') throw UniwebError.invalid('Not Markdown', `richTextOf takes Markdown, as text; got ${typeOf(markdown)}`)
  const [{ markdownToProseMirror }, { cleanToVocabulary }] = await reader()
  return cleanToVocabulary(markdownToProseMirror(markdown)).document
}

/**
 * Stored rich text as Markdown, for the agent to read, as a project's files would hold it.
 *
 * @param {object|null} doc - a stored rich text; `null` is an empty one
 * @returns {Promise<string>} `''` for an empty text
 */
export async function markdownOf(doc) {
  if (doc == null) return ''
  if (typeof doc !== 'object' || Array.isArray(doc)) throw UniwebError.invalid('Not Rich Text', `markdownOf takes a stored rich text, { type: 'doc', content }; got ${typeOf(doc)}`)
  const { proseMirrorToMarkdown } = await writer()
  return proseMirrorToMarkdown(doc)
}

function typeOf(value) {
  return value === null ? 'null' : Array.isArray(value) ? 'a list' : typeof value
}
