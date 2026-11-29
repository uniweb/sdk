import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { deleteEntity, readEntity } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const PACK = '@acme/pack'
const references = tape('references')
const stepOf = (label) => references.steps.find((s) => s.label === label)
const PACK_UUID = stepOf('a pack that points at both').request.body.uuid
const [KNOTS] = stepOf('the pack read').response.body.hydrated.items[0].data.notes

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a delete of an entry another points at', () => {
  it('goes through, and the reference then reads as its bare uuid', async () => {
    getClient().fetchFn = answering(references, 'the pack read', "the pack's definition, in English", 'a note the pack points at, deleted as the route does by default', 'the pack read after')
    const before = await readEntity({ schema: PACK, uuid: PACK_UUID })
    expect(before.entity.hydrated.items[0].data.notes[0]).toMatchObject({ entity: KNOTS.entity, brief: { title: 'Knots' } })
    await deleteEntity({ schema: NOTE, uuid: KNOTS.entity })
    expect((await readEntity({ schema: NOTE, uuid: KNOTS.entity })).status).toBe('absent')
    const after = await readEntity({ schema: PACK, uuid: PACK_UUID })
    expect(after.entity.hydrated.items[0].data.notes[0]).toBe(KNOTS.entity)
  })
})
