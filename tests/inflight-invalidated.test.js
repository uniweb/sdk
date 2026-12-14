// A read in flight when a change drops the reads it touches, such as a confirmation of who the
// viewer is, reads again once it lands: its answer was asked before the change. Without it, a
// holder list refused before a board member confirmed still showed refused after, until a reload.
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { invalidate, kept, load } from '../src/cache.js'
import { WITH_ENGINE } from './replay.js'

function site() {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const client = getClient()
  client.session = { status: 'authenticated', viewer: { account: { uuid: 'board-member' } }, error: null }
  return client
}

/** A read whose answers the test hands out, one per run, in order. */
function answers() {
  const waiting = []
  const run = vi.fn(() => new Promise((resolve, reject) => waiting.push({ resolve, reject })))
  return { run, waiting }
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a read in flight when a change drops it', () => {
  const spec = { schema: '@x/level', uuid: 'u1', holders: true }

  it('⭐ reads again, and keeps the answer asked after the change', async () => {
    const client = site()
    const { run, waiting } = answers()
    const read = load(client, 'holders-u1', run, spec)
    invalidate(client, (s) => s.definition !== true)
    waiting[0].resolve({ status: 'forbidden', holders: [] })
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2))
    waiting[1].resolve({ status: 'ready', holders: [{ account: 'a' }] })
    await expect(read).resolves.toEqual({ status: 'ready', holders: [{ account: 'a' }] })
    expect(kept(client, 'holders-u1').data.status).toBe('ready')
  })

  it('reads again after a failure that was asked before the change', async () => {
    const client = site()
    const { run, waiting } = answers()
    const read = load(client, 'holders-u1', run, spec)
    invalidate(client, () => true)
    waiting[0].reject(new Error('refused before'))
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2))
    waiting[1].resolve({ status: 'ready', holders: [] })
    await expect(read).resolves.toEqual({ status: 'ready', holders: [] })
  })

  it('keeps a read the change did not touch, read once', async () => {
    const client = site()
    const { run, waiting } = answers()
    const read = load(client, 'holders-u1', run, spec)
    invalidate(client, (s) => s.definition === true)
    waiting[0].resolve({ status: 'ready', holders: [] })
    await expect(read).resolves.toEqual({ status: 'ready', holders: [] })
    expect(run).toHaveBeenCalledTimes(1)
    expect(kept(client, 'holders-u1').data.status).toBe('ready')
  })

  it('answers whoever joined the read with the second answer too', async () => {
    const client = site()
    const { run, waiting } = answers()
    const first = load(client, 'holders-u1', run, spec)
    const joined = load(client, 'holders-u1', run, spec)
    invalidate(client, () => true)
    waiting[0].resolve({ status: 'forbidden', holders: [] })
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2))
    waiting[1].resolve({ status: 'ready', holders: [] })
    expect((await first).status).toBe('ready')
    expect((await joined).status).toBe('ready')
  })
})
