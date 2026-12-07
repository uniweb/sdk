/**
 * Markdown and stored rich text, each made from the other with the readers a project's build uses,
 * each loaded the first time it is needed, so a page that never needs one carries none. No React.
 */
import { UniwebError } from './errors.js'

let reading = null
let read = null
let writing = null

/**
 * The Markdown reader, loaded once: a function from Markdown to a stored rich text, kept to the
 * stored vocabulary. A load that failed is tried again.
 *
 * @returns {Promise<(markdown: string) => object>}
 */
export function markdownReader() {
  reading ??= Promise.all([import('@uniweb/content-reader'), import('@uniweb/content-reader/vocabulary')])
    .then(([{ markdownToProseMirror }, { cleanToVocabulary }]) => {
      read = (markdown) => cleanToVocabulary(markdownToProseMirror(markdown)).document
      return read
    })
    .catch((error) => {
      reading = null
      throw error
    })
  return reading
}

/**
 * The Markdown reader if it has loaded (`markdownReader`), else `null`: for what is shown as it
 * comes, such as the agent's words.
 *
 * @returns {((markdown: string) => object)|null}
 */
export function loadedMarkdownReader() {
  return read
}

/**
 * The Markdown writer, loaded once: a function from a stored rich text to Markdown. A load that
 * failed is tried again.
 *
 * @returns {Promise<(doc: object) => string>}
 */
export function markdownWriter() {
  writing ??= import('@uniweb/content-writer')
    .then(({ proseMirrorToMarkdown }) => proseMirrorToMarkdown)
    .catch((error) => {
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
  return (await markdownReader())(markdown)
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
  return (await markdownWriter())(doc)
}

function typeOf(value) {
  return value === null ? 'null' : Array.isArray(value) ? 'a list' : typeof value
}
