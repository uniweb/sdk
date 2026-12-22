/**
 * A type's definition: its sections, their fields and the rules the engine applies to every
 * write. No React.
 *
 * A definition is read once per viewer and language and kept by the client, so naming a section
 * on a write, or labelling an item with its section on a read, asks nothing more.
 */
import { DEFINITION, ENTRIES, ITEM, PARAM } from './engine.js'
import { getClient, send } from './client.js'
import { readLanguages } from './languages.js'
import { withTypeName } from './types.js'
import { UniwebError } from './errors.js'

/**
 * The definition as the engine answers it, in the page's language: a label the type translates
 * comes back in it, and one it doesn't as the type writes it. A read that fails is not kept.
 *
 * @param {object} client
 * @param {string} schema - in full
 * @param {AbortSignal} [signal]
 * @returns {Promise<object>}
 */
export function definitionOf(client, schema, signal) {
  const [language] = readLanguages(client.website)
  const key = `${schema}\n${language ?? ''}`
  const held = client.definitions.get(key)
  if (held) return held
  const read = send(client, 'GET', ENTRIES.definition(schema), {
    query: language ? { [PARAM.locale]: language } : undefined,
    signal,
  })
  client.definitions.set(key, read)
  read.catch(() => {
    if (client.definitions.get(key) === read) client.definitions.delete(key)
  })
  return read
}

/**
 * A type's definition, as a form reads it.
 *
 * ```js
 * const { status, sections } = await readDefinition({ schema: '@/course' })
 * const brief = sections.find((section) => section.brief)
 * // brief.fields: [{ key: 'title', kind: 'string', required: true, localized: true, … }, …]
 * ```
 *
 * Each section is `{ id, name, path, kind, brief, parent, rules, fields }`, with what the type
 * declares of it beside them, such as `append_only`: `path` is the name a write takes
 * (`messages/parts` for a nested section), `kind` is `single` or `multi`, and `rules` are the
 * rules the engine applies to every write of it. Each field is its declaration, `key`, `kind`,
 * `required` and `multi` among it, with `enum` where a rule of its section allows only some
 * values, each as the type writes it: a value, or `{ value, label }` where the type labels its
 * choices. Labels and descriptions are in the page's language where the type translates them.
 *
 * @param {object} options
 * @param {string} options.schema - the type, `@/x` for the foundation's own
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{ status: 'ready'|'absent', model: object|null, sections: object[] }>}
 *   `absent` for a type the engine doesn't have, a viewer who isn't signed in, or a site with no
 *   engine
 * @throws {UniwebError} for any other failure
 */
export async function readDefinition(options) {
  const { schema, signal } = withTypeName(options, 'readDefinition')
  if (!schema) throw UniwebError.invalid('No Type', 'readDefinition needs a schema, the type whose definition to read')
  const client = getClient()
  if (!client || client.base === null) return { status: 'absent', model: null, sections: [] }
  try {
    return { status: 'ready', ...formOf(await definitionOf(client, schema, signal)) }
  } catch (error) {
    if (error.kind === 'absent' || error.kind === 'auth') return { status: 'absent', model: null, sections: [] }
    throw error
  }
}

/** What a section's `one_of` rule allows a field, by the field's key: its values, or its choices with their labels. */
function allowedChoices(rules) {
  const allowed = new Map()
  for (const rule of rules) {
    if (rule?.kind !== DEFINITION.oneOf || typeof rule.field !== 'string') continue
    const list = rule[DEFINITION.choices] ?? rule[DEFINITION.values]
    if (Array.isArray(list)) allowed.set(rule.field, list)
  }
  return allowed
}

/**
 * One entry of a field's `enum`, written bare or with a label, as `{ value, label }`.
 *
 * @param {*} entry
 * @returns {{ value: *, label: string }}
 */
export function choiceOf(entry) {
  const labelled = entry !== null && typeof entry === 'object' && 'value' in entry
  const value = labelled ? entry.value : entry
  return { value, label: String((labelled ? entry.label : null) ?? value) }
}

/**
 * A definition as a form reads it (`readDefinition`).
 *
 * @param {object} body - the definition as the engine answers it
 * @returns {{ model: object|null, sections: object[] }}
 */
export function formOf(body) {
  const rows = Array.isArray(body?.[DEFINITION.sections]) ? body[DEFINITION.sections] : []
  const paths = pathsOf(rows)
  const sections = rows.map((row) => {
    const declared = row?.[DEFINITION.constraints]?.[DEFINITION.rules]
    const rules = Array.isArray(declared) ? declared : []
    const allowed = allowedChoices(rules)
    const fields = (Array.isArray(row?.[DEFINITION.fields]) ? row[DEFINITION.fields] : []).map((field) => {
      const declaration = field?.[DEFINITION.fieldType]?.[DEFINITION.declaration] ?? {}
      const out = {
        ...declaration,
        key: field?.key ?? declaration.key,
        kind: declaration.kind ?? field?.[DEFINITION.fieldType]?.kind,
        required: field?.required === true || declaration.required === true,
        multi: field?.multi === true || declaration.multi === true,
      }
      if (allowed.has(out.key)) out.enum = allowed.get(out.key)
      return out
    })
    const other = row?.[DEFINITION.declared]
    return {
      ...(other && typeof other === 'object' ? other : {}),
      id: row[DEFINITION.id],
      name: row[DEFINITION.name],
      path: paths.get(row[DEFINITION.id]),
      kind: row[DEFINITION.kind],
      brief: row[DEFINITION.brief] === true,
      parent: row[DEFINITION.parent] ?? null,
      rules,
      fields,
    }
  })
  return { model: body?.[DEFINITION.type] ?? null, sections }
}

/** Each section's path, by its id: its name after its parents', `messages/parts`. */
function pathsOf(rows) {
  const byId = new Map(rows.map((row) => [row[DEFINITION.id], row]))
  const paths = new Map()
  for (const row of rows) {
    const names = []
    const seen = new Set()
    for (let at = row; at && !seen.has(at[DEFINITION.id]); at = byId.get(at[DEFINITION.parent])) {
      seen.add(at[DEFINITION.id])
      names.unshift(at[DEFINITION.name])
    }
    paths.set(row[DEFINITION.id], names.join('/'))
  }
  return paths
}

/**
 * The id the items route takes for a section named by its name or its path. A name two sections
 * share is refused, to be named by its path.
 *
 * @param {object} client
 * @param {string} schema - in full
 * @param {string|number} section
 * @param {AbortSignal} [signal]
 * @returns {Promise<number>}
 */
export async function sectionId(client, schema, section, signal) {
  if (typeof section === 'number') return section
  const rows = (await definitionOf(client, schema, signal))?.[DEFINITION.sections] ?? []
  const paths = pathsOf(rows)
  const wanted = String(section)
  const found = rows.filter((row) => paths.get(row[DEFINITION.id]) === wanted || row[DEFINITION.name] === wanted)
  const exact = found.filter((row) => paths.get(row[DEFINITION.id]) === wanted)
  const chosen = exact.length === 1 ? exact : found
  if (chosen.length === 1) return chosen[0][DEFINITION.id]
  throw UniwebError.invalid(
    'Unknown Section',
    chosen.length ? `${schema} has several sections named '${wanted}': name it by its path, parent/child` : `${schema} has no section '${wanted}'`,
  )
}

/**
 * Label each item with its section's path, the name a write takes, from the type's definition.
 *
 * @param {object[]} items - a read's items, labelled in place
 * @param {object|null} definition - as the engine answers it
 */
export function labelItems(items, definition) {
  const rows = definition?.[DEFINITION.sections]
  if (!Array.isArray(items) || !Array.isArray(rows)) return
  const paths = pathsOf(rows)
  for (const item of items) {
    const path = paths.get(item?.[ITEM.section])
    if (path) item.section = path
  }
}
