/**
 * Tools for the site's agent that find, read, add, change and remove entries of a type the
 * foundation names. Each does a whole job in one call, as the member, and answers in a few lines
 * that say what it did, or what to correct. No React.
 */
import { uploadAttached } from './attached.js'
import { ENTRIES, OP, PAGE_SIZE, PARAM, READ } from './engine.js'
import { requireClient, send } from './client.js'
import { readDefinition } from './definitions.js'
import { draftSchema, itemsOfDraft } from './drafts.js'
import { createEntity, deleteEntity, entriesHolding, listEntities, localeOf, readEntity, textFields } from './entries.js'
import { briefWords, entryText, fieldsLines, textContext } from './entry-text.js'
import { planChanges } from './changes.js'
import { writeItems } from './items.js'
import { readLanguages } from './languages.js'
import { mayDo } from './may.js'
import { isObject } from './shape.js'
import { typeName } from './types.js'
import { isUuid, uuidv7 } from './uuid.js'
import { UniwebError } from './errors.js'

/** How many entries a find answers with at a time: a page of the engine's list. */
const SHOWN = PAGE_SIZE

const ENTRY = { type: 'string', description: "The entry's handle, or its uuid" }

const FIND_INPUT = {
  type: 'object',
  properties: {
    words: { type: 'string', description: 'Words each entry found holds in its brief, case ignored and accents as written. Leave out for the newest entries' },
    mine: { type: 'boolean', description: "Only the member's own entries, not those shared with them" },
    offset: { type: 'integer', minimum: 0, description: 'How many to pass over, for the entries after an answer that says more follow' },
  },
  additionalProperties: false,
}

const ENTRY_INPUT = { type: 'object', properties: { entry: ENTRY }, required: ['entry'], additionalProperties: false }

/**
 * Tools for the site's agent that work on the entries of one type, each made from its declaration
 * in `src/tools/`, which names it and says what it is for:
 *
 * ```js
 * import findTasks from '../../tools/find_tasks.js'
 * import readTask from '../../tools/read_task.js'
 * import addTask from '../../tools/add_task.js'
 * import changeTask from '../../tools/change_task.js'
 * import removeTask from '../../tools/remove_task.js'
 *
 * const tasks = entryTools('@/task', { confirm: true })
 * const agent = useAgent({
 *   instructions: 'You help a member plan their tasks…',
 *   tools: {
 *     find_tasks: tasks.find(findTasks),
 *     read_task: tasks.read(readTask),
 *     add_task: tasks.add(addTask),
 *     change_task: tasks.change(changeTask),
 *     remove_task: tasks.remove(removeTask),
 *   },
 * })
 * ```
 *
 * Each is the declaration with the `input_schema` and `run` the job takes:
 *
 * | tool | input | does |
 * |---|---|---|
 * | `find` | `words`, `mine`, `offset` | lists the entries the member may read, each by its handle and its brief, 50 at a time: the newest first, or with `words` those whose brief holds each of them |
 * | `read` | `entry` | answers the entry as `entryText` sets it out, each list item with its id |
 * | `add` | a draft of the entry, as `draftSchema` describes it | makes the entry, its rich text read from Markdown |
 * | `change` | `entry`, and `changes` | sets fields, and adds, removes and moves items, all in one write or none |
 * | `remove` | `entry` | removes the entry, and its items with it |
 *
 * With `words`, the engine finds the entries: it looks for the longest word, as written with its
 * case ignored, in each field of the brief that holds one string or text value, and `find` keeps
 * those whose brief holds every other word too. With `mine` as well, the member's own entries are
 * listed whole and looked through for each word.
 *
 * A tool names an entry by its handle in the conversation (`handles.js`). A draft or a change the
 * type refuses is answered with each problem, where it is, and nothing is written. A write is
 * guarded by the items as the member or the agent was last shown them, so one made over someone
 * else's change is answered with what to read again. The engine checks every write, and refuses
 * what the member may not do. A file field may name a file the member attached in the conversation,
 * which is uploaded just before the write: for the entry it changes, and as the member's own for an
 * entry not made yet, as a form's files are.
 *
 * `confirm` holds each write for the member, through the conversation's `confirm`: the tool's turn
 * shows `held` until they confirm or cancel it. What it holds says what the write would do:
 * `{ action: 'add', schema, items }`, `{ action: 'change', schema, entry, brief, ops }` or `{
 * action: 'remove', schema, entry, brief }`, `entry` the entry's uuid, `items` as `createEntity`
 * takes them and `ops` as `writeItems` takes them, a file the member attached standing in a field
 * as their turn shows it, until it is uploaded.
 *
 * @param {string} schema - the type, `@/x` for the foundation's own
 * @param {object} [options]
 * @param {boolean} [options.confirm] - hold each write for the member to confirm
 * @returns {{ find: Maker, read: Maker, add: Maker, change: Maker, remove: Maker }} each takes the
 *   tool's declaration and, for a write, `{ confirm }` of its own, and for `add`, the `unit` the
 *   entry lands in (`createEntity`)
 */
export function entryTools(schema, { confirm = false } = {}) {
  if (typeof schema !== 'string' || !schema) throw UniwebError.invalid('No Type', 'entryTools needs a schema, the type whose entries its tools work on')
  const kit = { schema, confirm: confirm === true }
  const writes = (options) => ({ ...kit, ...(isObject(options) && typeof options.confirm === 'boolean' ? { confirm: options.confirm } : {}) })
  return {
    find: (declaration) => made(declaration, FIND_INPUT, (input, context) => find(kit, input, context)),
    read: (declaration) => made(declaration, ENTRY_INPUT, (input, context) => read(kit, input, context)),
    add: (declaration, options) => {
      const unit = isObject(options) ? options.unit : undefined
      return made(declaration, async () => draftSchema(await definitionFor(schema)), (input, context) => add({ ...writes(options), unit }, input, context))
    },
    change: (declaration, options) => made(declaration, async () => changeSchema(await definitionFor(schema)), (input, context) => change(writes(options), input, context)),
    remove: (declaration, options) => made(declaration, ENTRY_INPUT, (input, context) => remove(writes(options), input, context)),
  }
}

/**
 * @typedef {(declaration: { description: string, label?: string }, options?: { confirm?: boolean, unit?: string }) =>
 *   { description: string, input_schema: object|(() => Promise<object>), run: Function }} Maker
 */

function made(declaration, inputSchema, run) {
  if (!isObject(declaration)) throw UniwebError.invalid('Tool', "an entry tool is made from the tool's declaration, as src/tools/ holds it: { description }")
  return { ...declaration, input_schema: inputSchema, run }
}

/** The type's definition, or a refusal for a type the engine doesn't have. */
async function definitionFor(schema, signal) {
  const definition = await readDefinition({ schema, signal })
  if (definition.status === 'ready') return definition
  throw new UniwebError({ status: 404, title: 'No Type', detail: `the engine has no type ${typeName(schema, 'entryTools')} this viewer may read` })
}

async function find({ schema }, { words, mine, offset = 0 } = {}, { signal, handles } = {}) {
  const terms = termsOf(words)
  const scope = mine ? 'mine' : undefined
  let definition
  let rows
  let more
  let head
  if (!terms.length) {
    let listed
    ;[listed, definition] = await Promise.all([listEntities({ schema, scope, offset, signal }), definitionFor(schema, signal)])
    rows = listed.entities
    more = listed.hasMore
    if (!rows.length) head = offset ? `No entries after the first ${offset}.` : 'No entries.'
    else if (offset || more) head = `Entries ${offset + 1} to ${offset + rows.length}, newest first.`
    else head = `${counted(rows.length)}, newest first.`
  } else {
    let held
    if (mine) {
      let listed
      ;[listed, definition] = await Promise.all([listEntities({ schema, scope, all: true, signal }), definitionFor(schema, signal)])
      held = listed.entities
    } else {
      definition = await definitionFor(schema, signal)
      held = await entriesHolding({ brief: searchable(definition), word: longestOf(words), signal })
    }
    const found = held.filter((row) => {
      const text = fold(textOf(row?.brief))
      return terms.every((term) => text.includes(term))
    })
    rows = found.slice(offset, offset + SHOWN)
    more = found.length > offset + rows.length
    const asked = JSON.stringify(words.trim())
    const order = mine ? ', newest first' : ''
    const holding = `${counted(found.length)} ${found.length === 1 ? 'holds' : 'hold'} ${asked}`
    if (!found.length) head = `No entry holds ${asked}.`
    else if (!rows.length) head = `${holding}, none after the first ${offset}.`
    else if (rows.length === found.length) head = `${holding}${order}.`
    else head = `${holding}; these are ${offset + 1} to ${offset + rows.length}${order}.`
  }
  const ctx = await textContext(definition, { handles, listed: true })
  const brief = definition.sections.find((section) => section.brief) ?? null
  const lines = [`# ${head}`]
  for (const row of rows) {
    const uuid = row?.uuid
    const readOnly = mayDo(row, 'edit') === 'no' ? ', which the member may read, not change' : ''
    lines.push(`- # ${uuid ? ctx.name(uuid) : 'an entry'}${readOnly}`)
    const fields = brief ?? { fields: Object.keys(isObject(row?.brief) ? row.brief : {}).map((key) => ({ key, kind: 'string' })) }
    lines.push(...fieldsLines(fields, isObject(row?.brief) ? row.brief : {}, 2, ctx))
  }
  if (more) lines.push(`# More follow: find again with offset ${offset + rows.length}.`)
  return lines.join('\n')
}

const counted = (n) => (n === 1 ? '1 entry' : `${n} entries`)

async function read({ schema }, { entry }, { signal, handles } = {}) {
  const uuid = entryOf(entry, handles)
  const [{ status, entity }, definition] = await Promise.all([readEntity({ schema, uuid, signal }), definitionFor(schema, signal)])
  if (status !== 'ready') throw new Error(`There is no entry ${entry} the member may read.`)
  return entryText(entity, definition, { handles })
}

async function add({ schema, confirm, unit }, draft, context = {}) {
  const { signal, handles, files } = context
  const definition = await definitionFor(schema, signal)
  const { items, problems } = await itemsOfDraft(definition, draft, { handles, files })
  if (problems.length) throw new Error(notDone('Not added', problems, 'add it again'))
  if (!(await allowed(confirm, { action: 'add', schema, items }, context))) return 'Not added: the member cancelled it.'
  const uuid = uuidv7()
  // The files of an entry not made yet are the member's own, as a form's are.
  const row = await createEntity({ schema, uuid, unit, items: await uploadAttached(items, { signal }), signal })
  const brief = wordsOf(row?.brief, definition)
  return `Added ${nameOf(row?.uuid ?? uuid, handles)}${brief ? `: ${brief}` : ''}.`
}

async function change({ schema, confirm }, { entry, changes }, context = {}) {
  const { signal, handles, files } = context
  const uuid = entryOf(entry, handles)
  const client = requireClient()
  // The entry as it is, to plan from. This read guards nothing: each item's write is guarded by the
  // item as the member or the agent was last shown it.
  const [held, definition] = await Promise.all([
    send(client, 'GET', ENTRIES.one(uuid), { query: { [PARAM.type]: typeName(schema, 'entryTools'), [PARAM.locale]: localeOf(client, undefined, 'entryTools') }, signal }).catch((error) => {
      if (error.kind === 'absent' || error.kind === 'forbidden' || error.kind === 'auth') return null
      throw error
    }),
    definitionFor(schema, signal),
  ])
  if (!held) throw new Error(`There is no entry ${entry} the member may read.`)
  if (held[READ.canEdit] === false) throw new Error(`The member may read ${entry}, not change it.`)
  const language = readLanguages(client.website)[0] ?? null
  const { ops, problems } = await planChanges(definition, held, changes, { language, handles, files })
  if (problems.length) throw new Error(notDone('Not changed', problems, 'send the changes again'))
  const brief = wordsOf(held[READ.hydrated]?.[READ.entity]?.brief, definition)
  if (!(await allowed(confirm, { action: 'change', schema, entry: uuid, brief, ops }, context))) return 'Not changed: the member cancelled it.'
  const written = await uploadAttached(ops, { entity: uuid, signal })
  let answer
  try {
    answer = await writeItems({ schema, uuid, ops: written.length === 1 ? written[0] : written, signal })
  } catch (error) {
    if (error.kind === 'conflict') {
      throw new Error(`Not changed: item ${error.extensions?.[OP.item]} changed since the entry was read. Read it again, and make the changes on what it holds now.`)
    }
    throw error
  }
  return `Changed ${nameOf(uuid, handles)}: ${doneOf(ops, answer)}.`
}

async function remove({ schema, confirm }, { entry }, context = {}) {
  const { signal, handles } = context
  const uuid = entryOf(entry, handles)
  const [{ status, entity }, definition] = await Promise.all([readEntity({ schema, uuid, signal }), definitionFor(schema, signal)])
  if (status !== 'ready') throw new Error(`There is no entry ${entry} the member may read.`)
  if (mayDo(entity, 'delete') === 'no') throw new Error(`The member may not remove ${entry}.`)
  const brief = wordsOf(entity?.[READ.hydrated]?.[READ.entity]?.brief, definition)
  if (!(await allowed(confirm, { action: 'remove', schema, entry: uuid, brief }, context))) return 'Not removed: the member cancelled it.'
  await deleteEntity({ uuid, schema, signal })
  return `Removed ${nameOf(uuid, handles)}${brief ? `: ${brief}` : ''}.`
}

/** The JSON Schema of a change's input, its translated fields in the page's language. */
function changeSchema(definition) {
  const [language] = readLanguages()
  const translates = definition.sections.some((section) => (section.fields ?? []).some((field) => field.localized))
  return {
    type: 'object',
    properties: {
      entry: ENTRY,
      changes: {
        type: 'array',
        minItems: 1,
        description:
          "What to change, made in order and all together, or none of it is. An item is named by its id, the number the entry's text shows as \"# item 10\", and a section by its name as the text sets it out: read the entry first.",
        items: {
          type: 'object',
          properties: {
            op: {
              enum: ['set', 'add', 'remove', 'move'],
              description: 'set writes fields of an item, or of a section that holds one item; add puts a new item in a list; remove takes an item out, with the items under it; move puts an item elsewhere in its list, or under another item',
            },
            item: { type: 'integer', description: 'The item to set, remove or move, by its id' },
            section: {
              type: 'string',
              description: 'For set, a section that holds one item, such as brief; for add, the list the new item goes in. A section within a group is named after it: group.section',
            },
            under: { type: ['integer', 'null'], description: 'The item the section is under, or the item a moved item goes under; null for the top of the entry' },
            after: { anyOf: [{ enum: ['first', 'last'] }, { type: 'integer' }], description: 'Where the new or moved item goes in its list: first, last, or after the item with this id' },
            fields: {
              type: 'object',
              description: `For set, the fields to write, as the entry's text writes them, and a section the item holds by its name, as an object; a field left out is kept, and null clears it. For add, the new item as a draft of it is written, with the items under it.${language && translates ? ` Translated fields are written in ${language}.` : ''}`,
            },
          },
          required: ['op'],
          additionalProperties: false,
        },
      },
    },
    required: ['entry', 'changes'],
    additionalProperties: false,
  }
}

/** The entry a tool's input names: by its handle, or its uuid. */
function entryOf(entry, handles) {
  const uuid = handles ? handles.uuid(entry) : typeof entry === 'string' && isUuid(entry.trim()) ? entry.trim().toLowerCase() : null
  if (!uuid) throw new Error(`${JSON.stringify(entry)} names no entry this conversation has seen: find it first, or give its uuid.`)
  return uuid
}

const nameOf = (uuid, handles) => (handles ? handles.of(uuid) : uuid)

/** What an entry's brief says first, by the fields its type declares for it. */
const wordsOf = (brief, definition) => briefWords(brief, readLanguages(), definition.sections.find((section) => section.brief)?.fields ?? null)

/** Whether the write goes ahead: at once, or once the member confirms it where the tool holds its writes. */
async function allowed(confirm, held, context) {
  if (!confirm) return true
  if (typeof context?.confirm !== 'function') throw new Error('Not done: this tool waits for the member to confirm what it writes, and nothing here asks them.')
  return (await context.confirm(held)) === true
}

function notDone(what, problems, again) {
  return `${what}. Correct these, then ${again}:\n${problems.map((problem) => `- ${problem}`).join('\n')}`
}

/** What a change did, op by op: each item by its id, a new one's as the engine answered it. */
function doneOf(ops, answer) {
  const results = Array.isArray(answer?.[OP.results]) ? answer[OP.results] : [answer]
  return ops
    .map((op, i) => {
      if (op.kind === 'create') return results[i]?.[OP.item] != null ? `item ${results[i][OP.item]} added` : 'an item added'
      if (op.kind === 'update') return `item ${op.item} set`
      if (op.kind === 'delete') return `item ${op.item} removed`
      return `item ${op.item} moved`
    })
    .join(', ')
}

/** The words of a value, for a find: a rich text's text, and each language's. */
function textOf(value) {
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(textOf).join(' ')
  if (!isObject(value)) return ''
  if (typeof value.type === 'string') return value.type === 'text' ? String(value.text ?? '') : textOf(value.content ?? [])
  return Object.values(value).map(textOf).join(' ')
}

/** Text as a find compares it: case and accents ignored. */
const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const termsOf = (words) => (typeof words === 'string' ? fold(words).split(/\s+/).filter(Boolean) : [])

/** The word the engine looks for: the longest, as written, the first of those as long. */
const longestOf = (words) => words.trim().split(/\s+/).reduce((longest, word) => (word.length > longest.length ? word : longest), '')

/** The type's brief, where the engine can look for words in it; what to do instead where it can't. */
function searchable(definition) {
  const brief = definition.sections.find((section) => section.brief)
  const instead = 'Find without words, a page at a time.'
  if (!brief) throw new Error(`Words can't be looked for in this type: its entries have no brief. ${instead}`)
  if (!brief.uuid) throw new Error(`Words can't be looked for here: the engine names no address for this type's brief. ${instead}`)
  if (!textFields(brief).length) throw new Error(`Words can't be looked for in this type: its brief holds no field of text. ${instead}`)
  return brief
}
