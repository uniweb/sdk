/**
 * A type's sections as an entry sets them out for the agent, in a draft and in an entry's text: the
 * same shape both ways, so what the agent reads of an entry is what it writes of one. No React.
 *
 * Each section at the top is named by its name. A single section is an object of its fields, a list
 * section a list of such objects, and a binder an object of the sections it holds. An item holds its
 * fields by key and the sections under it by name, and an item of a section whose items nest under
 * each other holds its own under the section's name. A name an item would hold twice is the field's.
 */
import { isRich } from './entity-form.js'

/**
 * @param {{ sections?: object[] }} definition - `readDefinition`'s answer
 * @returns {{ top: Map<string, { section: object }>, keysOf: (section: object) => Map<string, object> }}
 */
export function shapeOf(definition) {
  const sections = Array.isArray(definition?.sections) ? definition.sections : []
  const ids = new Set(sections.map((section) => section.id))
  const under = new Map()
  const top = new Map()
  for (const section of sections) {
    if (section.parent != null && ids.has(section.parent)) {
      if (!under.has(section.parent)) under.set(section.parent, [])
      under.get(section.parent).push(section)
    } else if (!top.has(section.name)) top.set(section.name, { section })
  }
  const keys = new Map()
  /** What an item of a section, or a binder, holds by each name: `{ field }`, `{ section }` or `{ section, self: true }`. */
  function keysOf(section) {
    if (keys.has(section.id)) return keys.get(section.id)
    const out = new Map()
    if (section.kind !== 'binder') for (const field of section.fields ?? []) if (!out.has(field.key)) out.set(field.key, { field })
    for (const child of under.get(section.id) ?? []) if (!out.has(child.name)) out.set(child.name, { section: child })
    if (section.kind === 'multi' && section.allow_self_nesting === true && !out.has(section.name)) out.set(section.name, { section, self: true })
    keys.set(section.id, out)
    return out
  }
  return { top, keysOf }
}

/**
 * Whether the agent writes a field: never a secret, which is set through a route of its own and
 * never read back, and not yet a reference that admits entries of more than one type, which the
 * engine takes with its entry's type.
 */
export function drafted(field) {
  return field.kind !== 'secret' && !(field.kind === 'entity_ref' && !field.model_uuid)
}

/** Whether a type holds a rich text anywhere, so its Markdown reader or writer is needed. */
export function holdsRichText(definition) {
  return (definition?.sections ?? []).some((section) => (section.fields ?? []).some(isRich))
}

/** Where a value sits, as a problem names it: `modules[0].title`, `brief["x-y"]`. */
export function join(path, key) {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? (path ? `${path}.${key}` : key) : `${path}[${JSON.stringify(key)}]`
}

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A value's kind in words: `a string`, `an integer`, `null`. */
export function kindOf(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'a list'
  if (Number.isInteger(value)) return 'an integer'
  if (typeof value === 'object') return 'an object'
  return /^[aeiou]/.test(typeof value) ? `an ${typeof value}` : `a ${typeof value}`
}

/** Equal as JSON values are: by value, an object's keys in any order. */
export function same(a, b) {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]))
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]))
  }
  return false
}
