/**
 * What a tool's input breaks of its `input_schema`, checked before the tool runs, as words the
 * agent can correct it by. No React.
 *
 * The agent writes a tool's input as JSON, and nothing checks it against the schema before it
 * reaches the page, so the conversation checks it first: a tool's `run` is given an input that
 * fits. These are the JSON Schema keywords an input is described with: `type`, `enum`, `const`,
 * `properties`, `required`, `additionalProperties`, `patternProperties`, `minProperties`,
 * `maxProperties`, `items`, `prefixItems`, `minItems`, `maxItems`, `uniqueItems`, `minLength`,
 * `maxLength`, `pattern`, `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`,
 * `multipleOf`, `allOf`, `anyOf`, `oneOf`, `not`, `if` with `then` and `else`, and `$ref` within the
 * schema (`#/$defs/…`). A keyword not among them, such as `format`, describes and refuses nothing.
 */

/** The problems told at most, so a badly wrong input is answered in a few lines. */
const MOST = 12

/** How deep a schema is followed, so one that refers to itself ends. */
const DEEPEST = 64

/**
 * The problems of an input, each a line naming where it is: `modules[2].title: is required`.
 *
 * @param {*} value - the input, as the agent wrote it
 * @param {object|boolean} schema - the tool's `input_schema`
 * @returns {string[]} none where the input fits
 */
export function inputProblems(value, schema) {
  const found = []
  check(value, schema, '', { root: schema, found, depth: 0 })
  if (found.length <= MOST) return found
  return [...found.slice(0, MOST), `and ${found.length - MOST} more`]
}

function check(value, schema, path, at) {
  if (schema === true || schema == null) return
  if (schema === false) return report(at, path, 'is not allowed here')
  if (typeof schema !== 'object' || Array.isArray(schema) || at.depth > DEEPEST) return
  const deeper = { ...at, depth: at.depth + 1 }

  if (typeof schema.$ref === 'string') {
    const target = resolve(at.root, schema.$ref)
    if (target !== undefined) check(value, target, path, deeper)
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    // A value of another type is that one problem: what else the schema asks of it would only repeat it.
    if (!types.some((type) => isType(value, type))) return report(at, path, `is ${typeOf(value)}, where ${types.map(article).join(' or ')} is expected`)
  }
  if ('const' in schema && !same(value, schema.const)) report(at, path, `must be ${JSON.stringify(schema.const)}`)
  if (Array.isArray(schema.enum) && !schema.enum.some((choice) => same(value, choice))) {
    report(at, path, `must be one of ${schema.enum.map((choice) => JSON.stringify(choice)).join(', ')}`)
  }

  if (typeof value === 'string') checkText(value, schema, path, at)
  else if (typeof value === 'number') checkNumber(value, schema, path, at)
  else if (Array.isArray(value)) checkList(value, schema, path, deeper)
  else if (isObject(value)) checkObject(value, schema, path, deeper)

  if (Array.isArray(schema.allOf)) for (const part of schema.allOf) check(value, part, path, deeper)
  if (Array.isArray(schema.anyOf) && !schema.anyOf.some((part) => fits(value, part, deeper))) {
    report(at, path, `fits none of the ${schema.anyOf.length} forms it may take`)
  }
  if (Array.isArray(schema.oneOf)) {
    const fitting = schema.oneOf.filter((part) => fits(value, part, deeper)).length
    if (fitting !== 1) report(at, path, fitting ? `fits ${fitting} of the forms it may take, where it must fit one` : `fits none of the ${schema.oneOf.length} forms it may take`)
  }
  if (schema.not !== undefined && fits(value, schema.not, deeper)) report(at, path, 'is a form it must not take')
  // A condition: a value that fits `if` is checked against `then`, and one that doesn't against `else`.
  if (schema.if !== undefined) {
    const branch = fits(value, schema.if, deeper) ? schema.then : schema.else
    if (branch !== undefined) check(value, branch, path, deeper)
  }
}

function checkText(value, schema, path, at) {
  const length = [...value].length
  if (Number.isInteger(schema.minLength) && length < schema.minLength) report(at, path, `is ${length} characters long, fewer than ${schema.minLength}`)
  if (Number.isInteger(schema.maxLength) && length > schema.maxLength) report(at, path, `is ${length} characters long, more than ${schema.maxLength}`)
  if (typeof schema.pattern === 'string' && !matches(schema.pattern, value)) report(at, path, `does not match the pattern ${schema.pattern}`)
}

function checkNumber(value, schema, path, at) {
  if (typeof schema.minimum === 'number' && value < schema.minimum) report(at, path, `is ${value}, below the minimum ${schema.minimum}`)
  if (typeof schema.maximum === 'number' && value > schema.maximum) report(at, path, `is ${value}, above the maximum ${schema.maximum}`)
  if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) report(at, path, `is ${value}, where it must be above ${schema.exclusiveMinimum}`)
  if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) report(at, path, `is ${value}, where it must be below ${schema.exclusiveMaximum}`)
  if (typeof schema.multipleOf === 'number' && schema.multipleOf > 0 && !isMultiple(value, schema.multipleOf)) report(at, path, `is ${value}, not a multiple of ${schema.multipleOf}`)
}

function checkList(value, schema, path, at) {
  if (Number.isInteger(schema.minItems) && value.length < schema.minItems) report(at, path, `has ${value.length} items, fewer than ${schema.minItems}`)
  if (Number.isInteger(schema.maxItems) && value.length > schema.maxItems) report(at, path, `has ${value.length} items, more than ${schema.maxItems}`)
  if (schema.uniqueItems === true) {
    const seen = []
    value.forEach((item, index) => {
      if (seen.some((other) => same(other, item))) report(at, `${path}[${index}]`, 'repeats an earlier item, where each must differ')
      else seen.push(item)
    })
  }
  const leading = Array.isArray(schema.prefixItems) ? schema.prefixItems : Array.isArray(schema.items) ? schema.items : []
  leading.forEach((part, index) => {
    if (index < value.length) check(value[index], part, `${path}[${index}]`, at)
  })
  const rest = Array.isArray(schema.items) ? schema.additionalItems : schema.items
  if (rest !== undefined) for (let index = leading.length; index < value.length; index++) check(value[index], rest, `${path}[${index}]`, at)
}

function checkObject(value, schema, path, at) {
  const keys = Object.keys(value)
  if (Number.isInteger(schema.minProperties) && keys.length < schema.minProperties) report(at, path, `has ${keys.length} keys, fewer than ${schema.minProperties}`)
  if (Number.isInteger(schema.maxProperties) && keys.length > schema.maxProperties) report(at, path, `has ${keys.length} keys, more than ${schema.maxProperties}`)
  if (Array.isArray(schema.required)) {
    for (const key of schema.required) if (!Object.hasOwn(value, key) || value[key] === undefined) report(at, join(path, key), 'is required')
  }
  const properties = isObject(schema.properties) ? schema.properties : {}
  const patterns = isObject(schema.patternProperties) ? Object.entries(schema.patternProperties) : []
  for (const key of keys) {
    const where = join(path, key)
    let described = false
    if (Object.hasOwn(properties, key)) {
      described = true
      check(value[key], properties[key], where, at)
    }
    for (const [pattern, part] of patterns) {
      if (!matches(pattern, key)) continue
      described = true
      check(value[key], part, where, at)
    }
    if (described || schema.additionalProperties === undefined) continue
    if (schema.additionalProperties === false) {
      const known = Object.keys(properties)
      report(at, where, known.length ? `is not a key it takes; it takes ${known.join(', ')}` : 'is not a key it takes')
    } else check(value[key], schema.additionalProperties, where, at)
  }
}

/** Whether a value fits a schema, its problems unreported. */
function fits(value, schema, at) {
  const found = []
  check(value, schema, '', { ...at, found })
  return found.length === 0
}

function report(at, path, problem) {
  const where = !path ? 'the input' : path.startsWith('[') ? `the input${path}` : path
  at.found.push(`${where}: ${problem}`)
}

/** A schema the `$ref` names, within the schema: `#`, `#/$defs/x`, `#/definitions/x` or any pointer. */
function resolve(root, ref) {
  if (!ref.startsWith('#')) return undefined
  let target = root
  for (const raw of ref.slice(1).split('/').filter(Boolean)) {
    const key = decodeURIComponent(raw).replace(/~1/g, '/').replace(/~0/g, '~')
    if (target == null || typeof target !== 'object' || !Object.hasOwn(target, key)) return undefined
    target = target[key]
  }
  return target
}

function isType(value, type) {
  switch (type) {
    case 'string':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'integer':
      return Number.isInteger(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'array':
      return Array.isArray(value)
    case 'object':
      return isObject(value)
    case 'null':
      return value === null
    default:
      return true
  }
}

function typeOf(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'an array'
  if (Number.isInteger(value)) return 'an integer'
  return article(typeof value)
}

function article(type) {
  return type === 'null' ? 'null' : /^[aeiou]/.test(type) ? `an ${type}` : `a ${type}`
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function join(path, key) {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? (path ? `${path}.${key}` : key) : `${path}[${JSON.stringify(key)}]`
}

function matches(pattern, text) {
  try {
    return new RegExp(pattern, 'u').test(text)
  } catch {
    return true
  }
}

function isMultiple(value, step) {
  const quotient = value / step
  return Math.abs(quotient - Math.round(quotient)) < 1e-9
}

/** Equal as JSON values are: by value, an object's keys in any order. */
function same(a, b) {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]))
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]))
  }
  return false
}
