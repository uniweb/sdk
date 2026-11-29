/**
 * What a delete does to an entry another entry points at.
 *
 * - A member's list of colours, one of which a note of theirs chose, deleted as the route does by
 *   default; the note read before and after.
 * - A pack of theirs that points at two notes of theirs: one note deleted as the route does by
 *   default, and the pack read after; the other deleted refusing while anything points at it, and
 *   then leaving the pack's reference behind.
 *
 * Whatever is left is deleted, even when a step fails. On the engine fixture's `lists`, `note` and
 * `pack` (`recorder/fixture/`).
 */
export default {
  name: 'references',
  about: 'A delete of an entry another points at: as the route does by default, and leaving the reference behind',
  needs: ['member', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const LISTS = `${t.scope}/lists`
    const PACK = `${t.scope}/pack`
    const left = []
    const make = async (label, model, uuid, items) => {
      const answer = await t.call(label, 'POST', '/entities', { query: { model }, body: { uuid, items } })
      if (answer.status === 201) left.push(uuid)
      return answer.status === 201
    }
    const remove = async (label, uuid, query) => {
      const answer = await t.call(label, 'DELETE', `/entities/${uuid}`, query ? { query } : undefined)
      if (answer.status < 300) left.splice(left.indexOf(uuid), 1)
      return answer.status < 300
    }
    try {
      // A note chose an item of the list.
      const list = t.uuid()
      const red = t.uuid()
      const note = t.uuid()
      if (!(await make('a list of colours', LISTS, list, [{ section: 'brief', data: { title: 'Colours' } }, { section: 'colours', uuid: red, data: { name: 'Red' } }]))) return
      await make('a note that chose one of its colours', NOTE, note, [{ section: 'brief', data: { title: 'Paint', colour: red } }])
      await t.call('the note read before', 'GET', `/entities/${note}`, { query: { model: NOTE, locale: 'en' } })
      await remove('the list deleted, as the route does by default', list)
      await t.call('the note read after', 'GET', `/entities/${note}`, { query: { model: NOTE, locale: 'en' } })

      // A pack points at two notes.
      const first = t.uuid()
      const second = t.uuid()
      const pack = t.uuid()
      await make('a note for a pack', NOTE, first, [{ section: 'brief', data: { title: 'Knots' } }])
      await make('another note for it', NOTE, second, [{ section: 'brief', data: { title: 'Hitches' } }])
      await make('a pack that points at both', PACK, pack, [{ section: 'brief', data: { title: 'Ropework', notes: [first, second] } }])
      await t.call('the pack read', 'GET', `/entities/${pack}`, { query: { model: PACK, locale: 'en' } })
      // A read of an entry asks its type's definition beside it, once a visit, to label its items.
      await t.call("the pack's definition, in English", 'GET', `/models/${PACK}`, { query: { locale: 'en' } })
      await remove('a note the pack points at, deleted as the route does by default', first)
      await t.call('the pack read after', 'GET', `/entities/${pack}`, { query: { model: PACK, locale: 'en' } })
      await remove('the other note, deleted refusing while anything points at it', second, { rev_ref_policy: 'abort' })
      await remove('the other note, deleted leaving the pack’s reference behind', second, { rev_ref_policy: 'orphan_refs' })
    } finally {
      for (const [i, uuid] of [...left].reverse().entries()) await t.call(`entry ${i + 1} left, deleted`, 'DELETE', `/entities/${uuid}`, { query: { rev_ref_policy: 'orphan_refs' } })
    }
  },
}
