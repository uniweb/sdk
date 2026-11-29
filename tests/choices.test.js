import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { createEntity, listChoices } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const choices = tape('choices')
const stepOf = (label) => choices.steps.find((s) => s.label === label)
const LIST = stepOf('a list of colours').request.body.uuid

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(choices, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe("a field's choices", () => {
  it("are the items of the list the field's type names, in the page's language", async () => {
    const fetchFn = site("the note's definition, in English", 'the colours to choose from')
    const { status, items, hasMore } = await listChoices({ schema: NOTE, field: 'colour' })
    expect(status).toBe('ready')
    expect(items.map((item) => item.data.name)).toEqual(['Red', 'Green', 'Blue'])
    expect(hasMore).toBe(false)
    expect(fetchFn.calls[1].path).toMatch(/^\/sections\/.+\/items$/)
  })

  it('are searched in a field of theirs, ignoring case, and narrowed to one list', async () => {
    site("the note's definition, in English", 'the colours a search finds', "one list's colours")
    expect((await listChoices({ schema: NOTE, field: 'colour', q: 're', searchIn: 'name' })).items.map((i) => i.data.name)).toEqual(['Red', 'Green'])
    expect((await listChoices({ schema: NOTE, field: 'colour', entity: LIST })).items.every((i) => i.entity === LIST)).toBe(true)
  })

  it('come a page at a time, saying there are more', async () => {
    site("the note's definition, in English", 'a page of one colour')
    const page = await listChoices({ schema: NOTE, field: 'colour', limit: 1 })
    expect(page).toMatchObject({ hasMore: true, next: 'cursor-1' })
  })

  it('are refused a field the type does not have, asking nothing more', async () => {
    const fetchFn = site("the note's definition, in English")
    await expect(listChoices({ schema: NOTE, field: 'flavour' })).rejects.toMatchObject({ kind: 'invalid', title: 'Unknown Field' })
    await expect(listChoices({ schema: NOTE, field: 'title' })).rejects.toMatchObject({ title: 'No Choices' })
    expect(fetchFn.calls).toHaveLength(1)
  })

  it('store the chosen item, which reads back with its brief; a value that is no choice is a rule', async () => {
    const chosen = stepOf('a note with a colour chosen')
    const refused = stepOf('a note with a colour that is no choice')
    site(chosen.label, refused.label)
    await createEntity({ schema: NOTE, uuid: chosen.request.body.uuid, items: chosen.request.body.items })
    const wrong = await createEntity({ schema: NOTE, uuid: refused.request.body.uuid, items: refused.request.body.items }).catch((e) => e)
    expect(wrong).toMatchObject({ kind: 'rule', status: 409, title: 'Bad Reference' })
    const back = stepOf('the note read back').response.body.hydrated.items[0].data.colour
    expect(back).toEqual({ item: chosen.request.body.items[0].data.colour, brief: { name: 'Red' } })
  })
})
