/**
 * An entry's items written several to a request: made, one under another by its uuid, moved,
 * rewritten and deleted, each guarded by its token, and a write whose one stale op stops the rest.
 * On `@std/nav`, whose `items` section repeats and nests.
 *
 * Each write is guarded by the token the read just before it showed, as the SDK guards a write by
 * what the viewer was last shown, and each read asks as the SDK asks on an English site.
 */
const MODEL = '@std/nav'

export default {
  name: 'item-ops',
  about: `Items of ${MODEL} made, moved, rewritten and deleted, several to a write`,
  needs: ['member'],
  async run(t) {
    const definition = await t.call('the definition', 'GET', `/models/${MODEL}`)
    const section = definition.body?.sections?.find((s) => s.name === 'items')
    if (!section) return
    await t.call('the definition in English', 'GET', `/models/${MODEL}`, { query: { locale: 'en' } })

    const uuid = t.uuid()
    const made = await t.call('an entry with no items', 'POST', '/entities', { query: { model: MODEL }, body: { uuid } })
    if (made.status !== 201) return

    const ids = { home: t.uuid(), about: t.uuid(), team: t.uuid() }
    const route = `/entities/${uuid}/items`
    const query = { model: MODEL }
    await t.call('three items in one write, the last under the second by its uuid', 'POST', route, {
      query,
      body: [
        { kind: 'create', section_id: section.id, uuid: ids.home, data: { label: 'Home', href: '/' } },
        { kind: 'create', section_id: section.id, uuid: ids.about, data: { label: 'About', href: '/about' } },
        {
          kind: 'create',
          section_id: section.id,
          uuid: ids.team,
          parent_item_uuid: ids.about,
          data: { label: 'Team', href: '/about/team' },
        },
      ],
    })

    const read = async (label) => {
      const answer = await t.call(label, 'GET', `/entities/${uuid}`, { query: { ...query, locale: 'en' } })
      return (name) => answer.body?.hydrated?.items?.find((i) => i.data?.label === name)
    }
    let item = await read('the entry read back')
    const team = item('Team')
    if (!team) return
    await t.call('an item moved to the top level, first, guarded', 'POST', route, {
      query,
      body: { kind: 'move', item_id: team.id, position: 'first', parent_item_id: null, if_unmodified_since: team.updated_at },
    })

    item = await read('the entry after the move')
    const home = item('Home')
    const moved = item('Team')
    if (!home || !moved) return
    await t.call('an item moved after another, guarded', 'POST', route, {
      query,
      body: { kind: 'move', item_id: home.id, position: { after: moved.id }, if_unmodified_since: home.updated_at },
    })

    item = await read('the entry after both moves')
    const placed = item('Home')
    if (!placed) return
    await t.call('a rewrite, asked to answer with the entry', 'POST', route, {
      query: { ...query, readback: true },
      body: { kind: 'update', item_id: placed.id, data: { label: 'Home', href: '/home' }, if_unmodified_since: placed.updated_at },
    })

    item = await read('the entry after the rewrite')
    const start = item('Home')
    const gone = item('About')
    if (!start || !gone) return
    await t.call('a rewrite and a delete in one write', 'POST', route, {
      query,
      body: [
        { kind: 'update', item_id: start.id, data: { label: 'Start', href: '/' }, if_unmodified_since: start.updated_at },
        { kind: 'delete', item_id: gone.id, if_unmodified_since: gone.updated_at },
      ],
    })
    await t.call('a write whose second op is stale', 'POST', route, {
      query,
      body: [
        { kind: 'create', section_id: section.id, data: { label: 'Contact', href: '/contact' } },
        { kind: 'update', item_id: start.id, data: { label: 'Home again', href: '/' }, if_unmodified_since: start.updated_at },
      ],
    })
    await read('the entry after the stale write')
    await t.call('an item moved, unguarded', 'POST', route, {
      query,
      body: { kind: 'move', item_id: start.id, position: 'last' },
    })

    await t.call('the delete', 'DELETE', `/entities/${uuid}`)
  },
}
