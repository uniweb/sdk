/**
 * `@uniweb/sdk/tools` — what a foundation's agent tools are written with. No React.
 *
 * The agent reads and writes text: Markdown for rich text, JSON for what it sends a tool, and short
 * names for entries. These turn an entry into text the agent reads, and what the agent writes into
 * what is stored, with the readers a project's build uses, so what the agent writes is stored as a
 * file's text would be. The Markdown reader and writer load the first time one is used, so a page
 * that never runs a tool carries neither.
 *
 * - `entryTools(schema)`: tools that find, read, add, change and remove entries of a type, each a
 *   whole job in one call, as the member.
 * - `richTextOf(markdown)` and `markdownOf(doc)`: Markdown and stored rich text, each from the other.
 * - `entryText(entity, definition)`: an entry as short text for the agent to read.
 * - `draftSchema(definition)` and `itemsOfDraft(definition, draft)`: a draft of an entry of a type,
 *   described for a tool's `input_schema`, then checked against the type and made into the items of
 *   a new entry.
 * - `uploadAttached(items)`: the files the member attached that a draft's items name, uploaded, and
 *   the address each is served from in its place.
 * - `Handles`: what a tool's `run` is given as `handles`, short names for entries in a conversation.
 * - `pictureTool`: a whole tool, `run` included, that draws a picture on the owner's key for pictures,
 *   uploads it as the member and answers its address. A foundation offers it with a file in
 *   `src/tools/`: `export { pictureTool as default } from '@uniweb/sdk/tools'`.
 *
 * The agent's own words are Markdown too: with `richText: true`, a conversation's agent turns hold
 * them as rich text by the same reader, which kit's `<Prose>` draws as it draws every rich text,
 * HTML in them staying the text it is.
 */
export { richTextOf, markdownOf } from './markdown.js'
export { entryText } from './entry-text.js'
export { draftSchema, itemsOfDraft } from './drafts.js'
export { Handles } from './handles.js'
export { entryTools } from './entry-tools.js'
export { uploadAttached } from './attached.js'
export { pictureTool } from './pictures.js'
