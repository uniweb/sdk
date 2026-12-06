import { describe, expect, it } from 'vitest'
import { inputProblems } from '../src/input-check.js'
import { Handles } from '../src/handles.js'

const COURSE = {
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 20 },
    level: { enum: ['beginner', 'advanced'] },
    hours: { type: 'number', minimum: 0, exclusiveMaximum: 100, multipleOf: 0.5 },
    modules: { type: 'array', minItems: 1, items: { $ref: '#/$defs/module' } },
  },
  required: ['title', 'modules'],
  additionalProperties: false,
  $defs: {
    module: {
      type: 'object',
      properties: { title: { type: 'string' }, quiz: { type: ['boolean', 'null'] } },
      required: ['title'],
    },
  },
}

describe('a tool input checked against its schema', () => {
  it('fits, with nothing to say', () => {
    expect(inputProblems({ title: 'Reefs', level: 'beginner', hours: 1.5, modules: [{ title: 'Corals', quiz: null }] }, COURSE)).toEqual([])
    expect(inputProblems({}, { type: 'object', properties: {} })).toEqual([])
    expect(inputProblems('anything', true)).toEqual([])
  })

  it('names each problem by where it is', () => {
    expect(inputProblems({ title: '', level: 'expert', hours: 100.25, modules: [{ quiz: 'yes' }, 'Waves'], notes: 'x' }, COURSE)).toEqual([
      'title: is 0 characters long, fewer than 1',
      'level: must be one of "beginner", "advanced"',
      'hours: is 100.25, where it must be below 100',
      'hours: is 100.25, not a multiple of 0.5',
      'modules[0].title: is required',
      'modules[0].quiz: is a string, where a boolean or null is expected',
      'modules[1]: is a string, where an object is expected',
      'notes: is not a key it takes; it takes title, level, hours, modules',
    ])
  })

  it('says what is missing and what is of the wrong kind, once each', () => {
    expect(inputProblems(null, COURSE)).toEqual(['the input: is null, where an object is expected'])
    expect(inputProblems({ modules: [] }, COURSE)).toEqual(['title: is required', 'modules: has 0 items, fewer than 1'])
    expect(inputProblems({ title: 3, modules: [{ title: 'A' }] }, COURSE)).toEqual(['title: is an integer, where a string is expected'])
  })

  it('counts characters as a reader does, not code units', () => {
    expect(inputProblems('🐠🐠', { type: 'string', maxLength: 2 })).toEqual([])
    expect(inputProblems('🐠🐠🐠', { type: 'string', maxLength: 2 })).toEqual(['the input: is 3 characters long, more than 2'])
  })

  it('takes the forms a value may take', () => {
    const either = { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] }
    expect(inputProblems(['a', 'b'], either)).toEqual([])
    expect(inputProblems(4, either)).toEqual(['the input: fits none of the 2 forms it may take'])
    const one = { oneOf: [{ type: 'integer' }, { type: 'number' }] }
    expect(inputProblems(1.5, one)).toEqual([])
    expect(inputProblems(2, one)).toEqual(['the input: fits 2 of the forms it may take, where it must fit one'])
    expect(inputProblems('x', { not: { type: 'string' } })).toEqual(['the input: is a form it must not take'])
  })

  it('checks a value against then where it fits if, and against else where it does not', () => {
    const lesson = {
      type: 'object',
      properties: { kind: { enum: ['video', 'reading'] }, url: { type: 'string' }, body: { type: 'string' } },
      if: { properties: { kind: { const: 'video' } }, required: ['kind'] },
      then: { required: ['url'] },
      else: { required: ['body'] },
    }
    expect(inputProblems({ kind: 'video', url: 'https://example.com/v' }, lesson)).toEqual([])
    expect(inputProblems({ kind: 'video' }, lesson)).toEqual(['url: is required'])
    expect(inputProblems({ kind: 'reading' }, lesson)).toEqual(['body: is required'])
    expect(inputProblems({ modules: [{ kind: 'video' }] }, { properties: { modules: { items: lesson } } })).toEqual(['modules[0].url: is required'])
    expect(inputProblems({ kind: 'reading' }, { if: { required: ['kind'] }, else: { required: ['body'] } })).toEqual([])
    expect(inputProblems({}, { then: { required: ['url'] } })).toEqual([])
  })

  it('checks lists, keys and patterns', () => {
    expect(inputProblems([1, 2, 1], { type: 'array', uniqueItems: true, maxItems: 2 })).toEqual(['the input: has 3 items, more than 2', 'the input[2]: repeats an earlier item, where each must differ'])
    expect(inputProblems(['a', 1], { prefixItems: [{ type: 'string' }, { type: 'string' }] })).toEqual(['the input[1]: is an integer, where a string is expected'])
    expect(inputProblems({ 'x-1': 1, y: 2 }, { patternProperties: { '^x-': { type: 'string' } }, additionalProperties: { type: 'integer' } })).toEqual([
      'the input["x-1"]: is an integer, where a string is expected',
    ])
    expect(inputProblems('ab12', { pattern: '^[a-z]+$' })).toEqual(['the input: does not match the pattern ^[a-z]+$'])
  })

  it('describes and refuses nothing by a keyword it does not check, or a pattern that does not compile', () => {
    expect(inputProblems('not an email', { type: 'string', format: 'email' })).toEqual([])
    expect(inputProblems('x', { pattern: '([' })).toEqual([])
    expect(inputProblems({ a: 1 }, { $ref: '#/$defs/missing' })).toEqual([])
  })

  it('ends with a schema that refers to itself, and tells a long list in a few lines', () => {
    const tree = { type: 'object', properties: { children: { type: 'array', items: { $ref: '#' } } } }
    expect(inputProblems({ children: [{ children: [{ children: 'leaf' }] }] }, tree)).toEqual(['children[0].children[0].children: is a string, where an array is expected'])
    const many = inputProblems(Array.from({ length: 30 }, () => 'x'), { type: 'array', items: { type: 'integer' } })
    expect(many).toHaveLength(13)
    expect(many.at(-1)).toBe('and 18 more')
  })
})

describe('handles, the short names of entries in a conversation', () => {
  const A = '0199a3f2-7c4e-7b21-9d3a-5e8f6c1b2a40'

  it("names an entry by its uuid's last 8 hex digits, the same each time, and finds it again", () => {
    const handles = new Handles()
    expect(handles.of(A)).toBe('6c1b2a40')
    expect(handles.of(A.toUpperCase())).toBe('6c1b2a40')
    expect(handles.uuid('6c1b2a40')).toBe(A)
    expect(handles.uuid(' 6C1B2A40 ')).toBe(A)
  })

  it('takes a uuid as it is, and knows no handle it never gave', () => {
    const handles = new Handles()
    expect(handles.uuid(A.toUpperCase())).toBe(A)
    expect(handles.uuid('deadbeef')).toBeNull()
    expect(handles.uuid(42)).toBeNull()
  })

  it('names two entries that end alike by more of their uuid', () => {
    const handles = new Handles()
    const one = '0199a3f2-7c4e-7b21-9d3a-11116c1b2a40'
    const two = '0199a3f2-7c4e-7b21-9d3a-22226c1b2a40'
    expect(handles.of(one)).toBe('6c1b2a40')
    expect(handles.of(two)).toBe('22226c1b2a40')
    expect(handles.uuid('22226c1b2a40')).toBe(two)
    expect(handles.uuid('6c1b2a40')).toBe(one)
  })
})
