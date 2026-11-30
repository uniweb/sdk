// @vitest-environment jsdom
// What moving the projects from @uniweb/api found missing: an installed mapping's import, a reset
// with a second factor's code, a mailed link left unfinished, and reads dropped after request().
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { ACCOUNT_REASON, applyImport, confirmPasswordReset, previewImport, readMapping, request, useImport, useMailedLink, useMapping } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const mappings = tape('installed-mapping')
const resets = tape('factor-reset')
const stepIn = (recording, label) => recording.steps.find((s) => s.label === label)
const CARD = stepIn(mappings, 'the mapping, found by its registry name').response.body
const FILE = stepIn(mappings, 'a file of two notes, previewed through it').request.text

function site(recording, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(recording, ...labels)
  getClient().fetchFn = fetchFn
  getClient().session = { status: 'authenticated', viewer: { account: { uuid: 'member' } }, error: null }
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', '@acme')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("a mapping the site's foundation installs", () => {
  it('is found by its name, and absent by one no mapping bears', async () => {
    const fetchFn = site(mappings, 'the mapping, found by its registry name', 'a name no mapping bears')
    expect(await readMapping({ name: '@/notes-in' })).toEqual({ status: 'ready', mapping: CARD })
    expect(fetchFn.calls[0].query).toEqual({ package: '@acme/notes-in' })
    expect(await readMapping({ name: '@/nothing' })).toEqual({ status: 'absent', mapping: null })
  })

  it('imports a file through it, previewed and then applied', async () => {
    const fetchFn = site(mappings, 'a file of two notes, previewed through it', 'the run, applied')
    const run = await previewImport({ mapping: CARD, file: FILE })
    expect(fetchFn.calls[0].path).toBe(`/mappings/${CARD.uuid}/imports`)
    expect(run.changeset.counts).toMatchObject({ new: 2 })
    const applied = await applyImport({ run })
    expect(applied.outcome.map((row) => row.result)).toEqual(['created', 'created'])
  })

  it('useMapping finds it, and useImport previews through it', async () => {
    const fetchFn = site(mappings, 'the mapping, found by its registry name', 'a file of two notes, previewed through it')
    const found = renderHook(() => useMapping('@/notes-in'))
    await waitFor(() => expect(found.result.current.status).toBe('ready'))
    const { result } = renderHook(() => useImport(found.result.current.mapping))
    await act(() => result.current.preview(FILE))
    expect(fetchFn.calls[1].path).toBe(`/mappings/${CARD.uuid}/imports`)
    expect(result.current.run.status).toBe('previewed')
  })
})

describe('a reset, for an account with a second factor', () => {
  it('sends the code beside the new password, and words its refusal without one', async () => {
    const fetchFn = site(resets, 'the reset, without the code', 'the reset, with the code')
    await expect(confirmPasswordReset({ token: '<redacted>', password: '<redacted>' })).rejects.toMatchObject({
      kind: 'invalid',
      reason: ACCOUNT_REASON.twoFactorCodeInvalid,
    })
    expect(await confirmPasswordReset({ token: '<redacted>', password: '<redacted>', code: ' <redacted> ' })).toEqual({ reset: true })
    expect(fetchFn.calls[1].body).toEqual({ token: '<redacted>', new_password: '<redacted>', code: '<redacted>' })
  })

  it("useMailedLink's reset takes the code", async () => {
    globalThis.history.replaceState(null, '', '/?reset=%3Credacted%3E')
    const fetchFn = site(resets, 'the reset, with the code')
    const { result } = renderHook(() => useMailedLink())
    await act(() => result.current.confirm('<redacted>', { code: '<redacted>' }))
    expect(fetchFn.calls[0].body).toMatchObject({ code: '<redacted>' })
    expect(result.current.status).toBe('done')
  })
})

describe('a mailed link left unfinished', () => {
  it('dismiss() takes its token off the address, and the page shows no step', async () => {
    globalThis.history.replaceState(null, '', '/welcome?signin=abc&lang=en')
    site(resets)
    const { result } = renderHook(() => useMailedLink())
    expect(result.current.step).toBe('signin')
    act(() => result.current.dismiss())
    expect(result.current.step).toBeNull()
    expect(globalThis.location.search).toBe('?lang=en')
  })
})

describe('request(), the escape hatch', () => {
  it('drops the reads kept on the page after a write, a definition kept', async () => {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    const client = getClient()
    client.session = { status: 'authenticated', viewer: { account: { uuid: 'member' } }, error: null }
    client.fetchFn = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
    client.keys.set('a list', { list: true })
    client.keys.set('a definition', { definition: true })
    await request('GET', '/anything')
    expect([...client.keys.keys()]).toEqual(['a list', 'a definition'])
    await request('POST', '/anything', { body: {} })
    expect([...client.keys.keys()]).toEqual(['a definition'])
  })
})
