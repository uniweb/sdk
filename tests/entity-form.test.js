// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { useFormValues } from '@uniweb/kit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { formOf } from '../src/definitions.js'
import { errorsOfRefusal, itemsOfEntityForm } from '../src/entity-form.js'
import { checkEntityForm, formOfType, UniwebError, useEntityForm } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const ARTICLE = '@std/article'
const entries = tape('entries')
const refusals = tape('field-refusals')
const labelled = tape('labelled-choices')
const stepOf = (recording, label) => recording.steps.find((s) => s.label === label)
const definition = formOf(stepOf(entries, 'the definition in English').response.body)
const stored = stepOf(entries, 'a read with no language').response.body

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("an entry's form, from its type", () => {
  const form = formOfType(definition, { schema: ARTICLE, entity: stored, language: 'fr' })

  it("is a fieldset for each single section, a control for each field, from what is stored in the form's language", () => {
    expect(form.map((section) => section.name)).toEqual(['brief', 'body'])
    const title = form[0].children.find((c) => c.name === 'title')
    expect(title).toMatchObject({ type: 'string', required: true, localized: true, default: 'Pain frais' })
    expect(form[1].children[0]).toMatchObject({ name: 'content', type: 'richtext' })
  })

  it('checks what each field declares before anything is sent', () => {
    expect(checkEntityForm(form, { brief: { title: '' } })).toEqual({ 'brief.title': { rule: 'required' } })
    expect(checkEntityForm(form, { brief: { title: 'Pain', date: 'next tuesday' } })['brief.date']).toMatchObject({ rule: 'format' })
  })

  it("offers a field's choices with their labels, in the page's language, and takes their values", () => {
    const jobIn = (language) => formOf(stepOf(labelled, `the definition in ${language}`).response.body)
    const [english] = formOfType(jobIn('English'))
    const [french] = formOfType(jobIn('French'))
    const state = (section) => section.children.find((c) => c.name === 'state')
    expect(state(english).enum).toEqual([{ value: 'waiting', label: 'Waiting' }, { value: 'done', label: 'Done' }])
    expect(state(french).enum).toEqual([{ value: 'waiting', label: 'En attente' }, { value: 'done', label: 'Fait' }])
    expect(checkEntityForm([english], { brief: { title: 'Saw', state: 'done' } })).toEqual({})
    expect(checkEntityForm([english], { brief: { title: 'Saw', state: 'Done' } })).toEqual({ 'brief.state': { rule: 'one_of' } })
  })

  it('says what kinds of file a file field takes, as an input is told', () => {
    const { sections } = formOf(stepOf(tape('definitions'), 'a definition with nested sections').response.body)
    const { fields } = sections.find((s) => s.fields.some((f) => f.kind === 'file'))
    const [form] = formOfType({ sections: [{ name: 'brief', kind: 'single', fields: fields.filter((f) => f.kind === 'file') }] })
    expect(form.children.map((c) => [c.name, c.type, c.accept])).toEqual([
      ['image', 'file', 'image/*'],
      ['document', 'file', 'application/pdf,text/*'],
    ])
  })

  it('offers a choice with no label by its value', () => {
    const plain = [{ name: 'brief', kind: 'single', fields: [{ key: 'size', kind: 'int', enum: [1, 2] }] }]
    expect(formOfType({ sections: plain })[0].children[0].enum).toEqual([{ value: 1, label: '1' }, { value: 2, label: '2' }])
  })

  it('a partial date takes a year, a month or a day', () => {
    const dated = [{ name: 'brief', children: [{ name: 'date', type: 'date', format: 'partial' }] }]
    for (const date of ['2024', '2024-05', '2024-05-14']) expect(checkEntityForm(dated, { brief: { date } })).toEqual({})
    for (const date of ['24', '2024-5', '05-14', 'May 2024']) {
      expect(checkEntityForm(dated, { brief: { date } })['brief.date']).toEqual({ rule: 'format', format: 'partial' })
    }
  })

  it("gives back each section's data, a translated field merged into the languages it holds", () => {
    const [brief] = itemsOfEntityForm(definition, { brief: { title: 'Pain du jour', author: 'Alice' } }, { entity: stored, language: 'fr' })
    expect(brief.data.title).toEqual({ en: 'Fresh bread', fr: 'Pain du jour' })
    expect(brief.data.author).toBe('Alice')
  })

  it('writes a reference to entries of one type by their uuids, as the engine takes them', () => {
    const references = tape('references')
    const pack = formOf(stepOf(references, "the pack's definition, in English").response.body)
    const made = stepOf(references, 'a pack that points at both').request.body.items[0].data
    const [brief] = itemsOfEntityForm(pack, { brief: { title: 'Ropework', notes: made.notes } })
    expect(brief.data).toEqual(made)
  })

  it("puts the engine's refusal of a field beside that field", () => {
    const refused = stepOf(refusals, 'an article missing its required title').response.body
    const error = UniwebError.fromAnswer(400, refused)
    expect(error.reason).toBe('invalid_field')
    expect(errorsOfRefusal(error, form)).toEqual({ 'brief.title': { rule: 'required' } })
    expect(errorsOfRefusal(new UniwebError({ title: 'Gone', kind: 'absent' }), form)).toBeNull()
  })
})

describe('useEntityForm', () => {
  it("makes a new entry from what the form holds, once, and refuses what the form's checks refuse", async () => {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    const made = stepOf(entries, 'a create with its items, naming its own uuid')
    const fetchFn = answering(entries, 'the viewer', 'the definition in English', made.label, 'a read with no language')
    getClient().fetchFn = fetchFn
    const { result } = renderHook(() => useEntityForm({ schema: ARTICLE }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => result.current.save({ brief: { title: '' } }).catch(() => {}))
    expect(result.current.errors).toEqual({ 'brief.title': { rule: 'required' } })
    await act(() => result.current.save({ brief: { title: 'Fresh bread', author: 'Alice' } }))
    expect(result.current.status).not.toBe('error')
    const sent = fetchFn.calls.find((c) => c.method === 'POST' && c.path === '/entities')
    expect(sent.body.items).toEqual([{ section: 'brief', data: { title: { en: 'Fresh bread' }, author: 'Alice' } }])
  })

  // ⛔ Until 2026-12-22 the form was a new object on every render, so what a component derived from it
  // was made again each time: kit's `useFormValues` started its values over, and a refused save wiped
  // what the member had typed.
  it('⭐ is one form while its type and its entry are the same, through renders and a refused save', async () => {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    getClient().fetchFn = answering(entries, 'the viewer', 'the definition in English')
    const { result, rerender } = renderHook(() => useEntityForm({ schema: ARTICLE }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const { form } = result.current
    rerender()
    expect(result.current.form).toBe(form)
    await act(() => result.current.save({ brief: { title: '' } }).catch(() => {}))
    expect(result.current.status).toBe('error')
    expect(result.current.form).toBe(form)
  })

  it('⭐ a refused save keeps what the member typed, with kit holding the values', async () => {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    getClient().fetchFn = answering(entries, 'the viewer', 'the definition in English')
    const { result } = renderHook(() => {
      const entry = useEntityForm({ schema: ARTICLE })
      return { entry, held: useFormValues(entry.form) }
    })
    await waitFor(() => expect(result.current.entry.status).toBe('ready'))
    act(() => result.current.held.setValue('brief.author', 'Alice'))
    await act(() => result.current.entry.save(result.current.held.values).catch(() => {}))
    expect(result.current.entry.errors).toEqual({ 'brief.title': { rule: 'required' } })
    expect(result.current.held.values).toEqual({ brief: { author: 'Alice' } })
  })
})
