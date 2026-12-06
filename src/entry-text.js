/**
 * An entry as short text for the agent to read, set out as a draft of it is written, so what the
 * agent reads of an entry is what it writes of one. No React.
 */
import { ITEM, OP, READ, REFERENCE, REFERENCE_BRIEF } from './engine.js'
import { isRich } from './entity-form.js'
import { inLanguage, isLanguageMap, readLanguages } from './languages.js'
import { markdownWriter } from './markdown.js'
import { holdsRichText, isObject, shapeOf } from './shape.js'

/**
 * An entry as YAML, as short as it is whole: each section and field the type declares that holds
 * something, in the type's order, a rich text as Markdown, a reference by its handle with what its
 * target's brief says beside it, and each list item with its id in a comment, the id a change of it
 * names. The entry is named by its handle in a comment above. A secret is never shown.
 *
 * ```js
 * run: async ({ task }, { handles }) => {
 *   const uuid = handles.uuid(task)
 *   const [{ status, entity }, definition] = await Promise.all([readEntity({ schema: '@/task', uuid }), readDefinition({ schema: '@/task' })])
 *   if (status !== 'ready') throw new Error(`There is no task ${task} the member may read.`)
 *   return entryText(entity, definition, { handles })
 * }
 * ```
 *
 * ```yaml
 * # 1b2a40c3, an entry of @acme/task
 * brief:
 *   title: Bake
 * steps:
 *   - # item 10
 *     title: Plan
 *     current: true
 *     note:
 *       text: Sketch first
 *   - # item 11
 *     title: Build
 * ```
 *
 * @param {object} entity - `readEntity`'s `entity`
 * @param {{ sections: object[] }} definition - `readDefinition`'s answer for its type
 * @param {object} [options]
 * @param {import('./handles.js').Handles} [options.handles] - the conversation's: an entry or an item
 *   is named by its handle, else by its uuid
 * @param {string[]} [options.languages] - for an entry read in every language, the languages a
 *   translated field is shown in, first preferred: the page's, then the site's others
 * @returns {Promise<string>}
 */
export async function entryText(entity, definition, { handles = null, languages = readLanguages() } = {}) {
  const hydrated = entity?.[READ.hydrated]
  const ctx = await textContext(definition, { handles, languages })
  for (const item of hydrated?.[READ.items] ?? []) {
    const key = groupOf(item?.[ITEM.section], item?.[ITEM.parent])
    if (!ctx.groups.has(key)) ctx.groups.set(key, [])
    ctx.groups.get(key).push(item)
  }
  for (const items of ctx.groups.values()) items.sort((a, b) => (a?.[ITEM.order] ?? 0) - (b?.[ITEM.order] ?? 0))
  const uuid = hydrated?.[READ.entity]?.uuid
  const type = entity?.[READ.typeName]
  const lines = [`# ${uuid ? `${ctx.name(uuid)}, an entry` : 'An entry'}${type ? ` of ${type}` : ''}`]
  if (entity?.[READ.canEdit] === false) lines.push('# The member may read it, not change it.')
  for (const [key, { section }] of ctx.shape.top) lines.push(...sectionLines(key, section, null, 0, ctx))
  return lines.join('\n')
}

/**
 * What writing an entry's fields as text keeps: the type's shape, the Markdown writer where the type
 * holds a rich text, and how an entry is named. `listed` is for the briefs of a list, where a
 * reference that comes without its brief says nothing of whether its entry is there.
 */
export async function textContext(definition, { handles = null, languages = readLanguages(), listed = false } = {}) {
  return {
    shape: shapeOf(definition),
    write: holdsRichText(definition) ? await markdownWriter() : null,
    name: (uuid) => (handles ? handles.of(uuid) : uuid),
    languages,
    groups: new Map(),
    listed,
  }
}

/** The fields an item's data holds, each as its section declares it, in its order: a brief's, in a list. */
export function fieldsLines(section, data, indent, ctx) {
  const out = []
  for (const field of section?.fields ?? []) out.push(...fieldLines(field.key, field, data?.[field.key], indent, ctx))
  return out
}

function groupOf(section, parent) {
  return `${section}:${parent ?? ''}`
}

function sectionLines(key, section, parent, indent, ctx) {
  const head = `${' '.repeat(indent)}${keyText(key)}:`
  if (section.kind === 'binder') {
    const inner = []
    for (const [name, target] of ctx.shape.keysOf(section)) if (target.section) inner.push(...sectionLines(name, target.section, parent, indent + 2, ctx))
    return inner.length ? [head, ...inner] : []
  }
  const items = ctx.groups.get(groupOf(section.id, parent)) ?? []
  if (!items.length) return []
  if (section.kind !== 'multi') {
    const body = itemLines(section, items[0], indent + 2, ctx)
    return body.length ? [head, ...body] : []
  }
  const out = [head]
  for (const item of items) out.push(`${' '.repeat(indent + 2)}- # item ${item[ITEM.id]}`, ...itemLines(section, item, indent + 4, ctx))
  return out
}

function itemLines(section, item, indent, ctx) {
  const data = isObject(item?.[OP.data]) ? item[OP.data] : {}
  const out = []
  for (const [key, target] of ctx.shape.keysOf(section)) {
    if (target.field) out.push(...fieldLines(key, target.field, data[key], indent, ctx))
    else out.push(...sectionLines(key, target.section, item[ITEM.id], indent, ctx))
  }
  return out
}

function fieldLines(key, field, value, indent, ctx) {
  if (field.kind === 'secret') return []
  if (isLanguageMap(value) && field.localized) value = inLanguage(value, ctx.languages)
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return []
  const head = `${' '.repeat(indent)}${keyText(key)}:`
  if (!field.multi || !Array.isArray(value)) return valueLines(field, value, head, indent + 2, ctx)
  const out = [head]
  for (const each of value) out.push(...valueLines(field, each, `${' '.repeat(indent + 2)}-`, indent + 4, ctx))
  return out
}

/** A value after its key or its list's dash, on that line or in a block under it. */
function valueLines(field, value, head, indent, ctx) {
  if (isRich(field) && isObject(value) && ctx.write) return textLines(head, ctx.write(value), indent, true)
  const target = REFERENCE[field.kind]
  if (target) {
    const uuid = isObject(value) ? value[target] : value
    if (typeof uuid !== 'string') return [`${head} ${JSON.stringify(value)}`]
    const brief = isObject(value) ? briefWords(value[REFERENCE_BRIEF], ctx.languages) : null
    // A handle is quoted, since one may read as a number. A reference an entry's read serves with no
    // brief is one whose entry is no longer there.
    const words = brief ?? (ctx.listed ? null : 'no longer there')
    return [`${head} ${JSON.stringify(ctx.name(uuid))}${words ? ` # ${words}` : ''}`]
  }
  if (typeof value === 'string') return textLines(head, value, indent, false)
  if (typeof value === 'number' || typeof value === 'boolean') return [`${head} ${value}`]
  return [`${head} ${JSON.stringify(value)}`]
}

/** Text on its line where it is one line, else a literal block under it; Markdown always a block. */
function textLines(head, text, indent, markdown) {
  const normal = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  if (!markdown && !normal.includes('\n')) return [`${head} ${scalar(normal)}`]
  const lines = normal.split('\n').map((line) => (line.trim() ? line : ''))
  const first = lines.find(Boolean) ?? ''
  // A block takes its indentation from its first line, and holds no control character.
  if (!first || /^\s/.test(first) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(normal)) return [`${head} ${JSON.stringify(normal)}`]
  const pad = ' '.repeat(indent)
  return [`${head} |-`, ...lines.map((line) => (line ? pad + line : ''))]
}

const RESERVED = /^(?:true|false|null|yes|no|on|off|y|n)$/i

/** A string as it is where nothing would read it as something else, else quoted. */
function scalar(text) {
  const plain = /^[\p{L}/]/u.test(text) && !RESERVED.test(text) && !/:\s|\s#|:$|\s$/.test(text) && !/[\x00-\x1f\x7f\u0085\u2028\u2029\ufeff]/.test(text)
  return plain ? text : JSON.stringify(text)
}

function keyText(key) {
  return /^[A-Za-z_][\w-]*$/.test(key) && !RESERVED.test(key) ? key : JSON.stringify(key)
}

/** The kinds of field whose value a brief's words may be. */
const WORDS = new Set(['string', 'text'])

/**
 * What a brief says first, on one line: a reference's, or an entry's. With its type's brief
 * fields, the first of its text fields, in the order the type declares them, that holds any; with
 * none, the first text the brief holds, in the order the engine sends it.
 */
export function briefWords(brief, languages = readLanguages(), fields = null) {
  if (!isObject(brief)) return null
  const values = Array.isArray(fields) ? fields.filter((field) => WORDS.has(field?.kind)).map((field) => brief[field.key]) : Object.values(brief)
  for (const value of values) {
    const shown = isLanguageMap(value) ? inLanguage(value, languages) : value
    if (typeof shown === 'string' && shown.trim()) {
      const line = shown.replace(/\s+/g, ' ').trim()
      return line.length > 80 ? `${line.slice(0, 79)}…` : line
    }
  }
  return null
}
