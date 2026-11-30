// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { listChoices, useChoices } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const recording = tape('dependent-choices')
const stepIn = (label) => recording.steps.find((s) => s.label === label)
const [CANADA, FRANCE] = stepIn('the countries to choose from').response.body.items.map((item) => item.uuid)

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  getClient().session = { status: 'authenticated', viewer: { account: { uuid: 'member' } }, error: null }
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
  vi.stubGlobal('location', new URL('https://site.test/'))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('a dependent list', () => {
  it('reads the provinces of the country chosen, and of another', async () => {
    const fetchFn = site("the note's definition, in English", 'the provinces of the country chosen', 'the provinces of another country')
    const canada = await listChoices({ schema: NOTE, field: 'province', parent: CANADA })
    expect(canada.items.map((item) => item.data.name)).toEqual(['Quebec', 'Ontario'])
    expect(canada.items.every((item) => item.parent === CANADA)).toBe(true)
    expect(fetchFn.calls[1].query).toMatchObject({ parent: CANADA })
    const france = await listChoices({ schema: NOTE, field: 'province', parent: FRANCE })
    expect(france.items.map((item) => item.data.name)).toEqual(['Brittany'])
  })

  it('useChoices reads none until a country is chosen, then its provinces', async () => {
    site("the note's definition, in English", 'the provinces of the country chosen')
    const { result, rerender } = renderHook(({ country }) => useChoices(country ? { schema: NOTE, field: 'province', parent: country } : null), { initialProps: { country: null } })
    expect(result.current.status).toBe('absent')
    rerender({ country: CANADA })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.items.map((item) => item.data.name)).toEqual(['Quebec', 'Ontario'])
  })
})
