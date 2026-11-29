// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { applyImport, elevate, exportFile, listIntegrations, lower, mayDo, previewImport, readImport, useImport, useIntegrations } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const runs = tape('integrations')
const stepOf = (label) => runs.steps.find((s) => s.label === label)
const [IMPORTER, EXPORTER] = stepOf('the integrations the member may run').response.body.integrations
const FILE = stepOf('a file of two notes, previewed').request.text
const AGAIN = stepOf('the file again, one note changed and one gone, previewed').request.text

function site(...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(runs, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("the site's integrations", () => {
  it('lists those the member may run, an import and an export', async () => {
    site('the integrations the member may run')
    const { status, integrations } = await listIntegrations()
    expect(status).toBe('ready')
    expect(integrations.map((i) => [i.name, i.direction, i.media_type])).toEqual([
      ['Notes from a file', 'import', 'text/csv'],
      ['Notes to a file', 'export', 'text/csv'],
    ])
  })

  it('previews a file, reads the run, and applies it', async () => {
    const fetchFn = site('a file of two notes, previewed', 'the run, read', 'the run, applied')
    const run = await previewImport({ integration: IMPORTER, file: FILE })
    expect(run.status).toBe('previewed')
    expect(run.changeset.counts).toMatchObject({ new: 2, missing: 0 })
    expect(fetchFn.calls[0].body).toBe(FILE)
    expect(fetchFn.calls[0].headers['content-type']).toBe('text/csv')
    expect((await readImport({ run })).run.uuid).toBe(run.uuid)
    const applied = await applyImport({ run })
    expect(applied.outcome.map((e) => e.result)).toEqual(['created', 'created'])
  })

  it("previews the file again, a note changed and one gone, and withdraws the gone one", async () => {
    const fetchFn = site('the file again, one note changed and one gone, previewed', 'that run, applied, withdrawing the gone one')
    const run = await previewImport({ integration: IMPORTER.uuid, file: AGAIN })
    expect(run.changeset.entities.map((e) => e.action)).toEqual(['changed', 'missing'])
    const gone = run.changeset.entities.filter((e) => e.action === 'missing').map((e) => e.entity)
    const applied = await applyImport({ run, withdraw: gone })
    expect(fetchFn.calls[1].body).toEqual({ withdraw: gone })
    expect(applied.outcome.map((e) => e.result)).toEqual(['updated', 'withdrawn'])
  })

  it('exports entries to a file, named as the engine names it', async () => {
    const step = stepOf('the notes, written out to a file')
    site(step.label)
    const { file, name, type } = await exportFile({ integration: EXPORTER, entities: step.request.body.entities })
    expect(name).toBe('Notes to a file.csv')
    expect(type).toBe('text/csv')
    expect(await file.text()).toBe(step.response.body)
  })

  it('refuses a file the mapping cannot read, an import through an export, and an integration there is none of', async () => {
    const none = stepOf('an import through an integration there is none of').request.path.split('/')[2]
    site('a file the mapping cannot read', 'an import through the integration that exports', 'an import through an integration there is none of')
    await expect(previewImport({ integration: IMPORTER, file: 'not,a\n"broken' })).rejects.toMatchObject({ kind: 'invalid', status: 400 })
    await expect(previewImport({ integration: EXPORTER, file: FILE })).rejects.toMatchObject({ kind: 'invalid', status: 400 })
    await expect(previewImport({ integration: none, file: FILE })).rejects.toMatchObject({ kind: 'absent' })
  })
})

describe('an integration that names the role it needs', () => {
  const roles = tape('integration-roles')
  const FILE_FOR_EDITORS = roles.steps.find((s) => s.label === 'an import that needs the role, before the editor confirms who they are').request.text

  function rolesSite(...labels) {
    globalThis.uniweb = undefined
    createUniweb(WITH_ENGINE)
    getClient().fetchFn = answering(roles, ...labels)
  }

  it('is run by an editor once they confirm who they are, and refused before', async () => {
    rolesSite(
      'the integrations, for an editor not yet confirmed',
      'an import that needs the role, before the editor confirms who they are',
      'the editor confirms who they are',
      'the editor, confirmed',
      'the integrations, for the editor confirmed',
      'an import that needs the role, by the editor confirmed',
      'the editor done confirming',
      'the editor, no longer confirmed',
    )
    const before = (await listIntegrations()).integrations
    const editors = before.find((i) => i.requires_role === 'content_editor')
    expect(before.map((i) => mayDo(i, 'run'))).toEqual(['now', 'now', 'once-elevated'])
    const refused = await previewImport({ integration: editors, file: FILE_FOR_EDITORS }).catch((e) => e)
    expect(refused).toMatchObject({ kind: 'forbidden', reason: 'role_required', extensions: { role: 'content_editor', rule: 'requires_role' } })
    await elevate({ password: 'the password' })
    const after = (await listIntegrations()).integrations
    expect(mayDo(after.find((i) => i.uuid === editors.uuid), 'run')).toBe('now')
    expect((await previewImport({ integration: editors, file: FILE_FOR_EDITORS })).status).toBe('previewed')
    await lower()
  })

  it('is not offered to a member with no role, whose run of it is refused', async () => {
    const editors = roles.steps[0].response.body.integrations.find((i) => i.requires_role)
    rolesSite('the integrations, for a member with no role', 'an import that needs the role, by a member with no role')
    const { integrations } = await listIntegrations()
    expect(integrations.some((i) => i.uuid === editors.uuid)).toBe(false)
    await expect(previewImport({ integration: editors.uuid, file: FILE_FOR_EDITORS })).rejects.toMatchObject({ kind: 'forbidden', reason: 'role_required' })
  })

  it('says nothing of a row that says nothing of running', () => {
    expect(mayDo({ name: 'an entry' }, 'run')).toBeNull()
  })
})

describe('the hooks', () => {
  it('useIntegrations lists, and useImport previews then applies', async () => {
    site('the integrations the member may run', 'a file of two notes, previewed', 'the run, applied')
    // A read waits for the session; this one is given at once.
    getClient().session = { status: 'authenticated', viewer: { account: { uuid: 'ada' } }, error: null }
    const { result } = renderHook(() => ({ list: useIntegrations(), run: useImport(IMPORTER) }))
    await waitFor(() => expect(result.current.list.status).toBe('ready'))
    expect(result.current.list.integrations).toHaveLength(2)
    await act(() => result.current.run.preview(FILE))
    expect(result.current.run.run.status).toBe('previewed')
    await act(() => result.current.run.apply())
    expect(result.current.run.run.status).toBe('applied')
    expect(result.current.run.status).toBe('done')
  })
})
