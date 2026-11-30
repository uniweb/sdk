import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { deleteEntity, readEntity } from '../src/index.js'
import { writeItems } from '../src/items.js'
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

describe('a translated write of an entry that points at others', () => {
  // The writer reads the entry whole to keep its other languages, and writes back what it read: each
  // reference by its uuid, the one form the engine takes. Written as the read served it, the engine
  // refuses it, `400` "must be a uuid string" (its steps "… as the whole read gave it").
  const writesInFrench = async (schema, uuid, label, title, readLabel, definitionLabel) => {
    const step = stepOf(label)
    const fetchFn = answering(references, readLabel, definitionLabel, `${schema === PACK ? 'the pack' : 'the note'} read whole, for its other languages`, step.label)
    getClient().fetchFn = fetchFn
    const { entity } = await readEntity({ schema, uuid })
    const [item] = entity.hydrated.items
    await writeItems({ schema, uuid, ops: { kind: 'update', item: item.id, data: { title }, language: 'fr' } })
    return { sent: fetchFn.calls.at(-1).body, recorded: step.request.body }
  }

  it('writes each entry it points at by its uuid', async () => {
    const { sent, recorded } = await writesInFrench(PACK, PACK_UUID, 'the pack written in French, its notes by uuid', 'Matelotage', 'the pack read', "the pack's definition, in English")
    expect(sent).toEqual(recorded)
    expect(sent.data.notes.every((note) => typeof note === 'string')).toBe(true)
  })

  it('writes a choice from a list by its item', async () => {
    const note = stepOf('a note that chose one of its colours').request.body.uuid
    const { sent, recorded } = await writesInFrench(NOTE, note, 'the note written in French, its colour by uuid', 'Peinture', 'the note read before', "the note's definition, in English")
    expect(sent).toEqual(recorded)
    expect(typeof sent.data.colour).toBe('string')
  })
})
