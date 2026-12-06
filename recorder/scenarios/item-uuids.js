/**
 * Items named by uuid on a create, and what a write is refused for: the parent named both ways,
 * before its item, in another entry; one uuid twice, one that is no UUID, one an item has; a
 * second item where a rule takes one; and a part that breaks a rule. On `@uniweb/conversation`, whose
 * messages hold parts, whose `setup` a `max_items` rule holds to one item, and whose parts carry
 * `required_when` rules.
 */
const MODEL = '@uniweb/conversation'
const AT = '2026-11-29T12:00:00Z'

const message = (index, extra = {}) => ({ section: 'messages', data: { index, role: 'user', at: AT }, ...extra })
const part = (index, extra = {}, data = {}) => ({
  section: 'messages/parts',
  data: { index, kind: 'text', text: 'Hello', ...data },
  ...extra,
})

export default {
  name: 'item-uuids',
  about: `Items named by uuid on a create of ${MODEL}, and each refusal of a write`,
  needs: ['member'],
  async run(t) {
    const made = []
    const create = async (label, items) => {
      const uuid = t.uuid()
      const answer = await t.call(label, 'POST', '/entities', { query: { model: MODEL }, body: { uuid, items } })
      if (answer.status === 201) made.push(uuid)
      return { uuid, answer }
    }

    const definition = await t.call('the definition', 'GET', `/models/${MODEL}`)
    const sectionId = (name) => definition.body?.sections?.find((s) => s.name === name)?.id
    await t.call('the definition in English', 'GET', `/models/${MODEL}`, { query: { locale: 'en' } })

    const m1 = t.uuid()
    const { uuid: entry } = await create('a message and its part, the part naming its parent by uuid', [
      message(0, { uuid: m1 }),
      part(0, { uuid: t.uuid(), parent_item_uuid: m1 }),
    ])
    const read = await t.call('the entry read back', 'GET', `/entities/${entry}`, { query: { model: MODEL } })
    await t.call('the entry read back in English', 'GET', `/entities/${entry}`, { query: { model: MODEL, locale: 'en' } })

    const m2 = t.uuid()
    await create('a parent named both ways', [message(0, { uuid: m2 }), part(0, { parent_item_uuid: m2, parent_item_id: 1 })])
    const m3 = t.uuid()
    await create('a parent named before its item', [part(0, { parent_item_uuid: m3 }), message(0, { uuid: m3 })])
    const twice = t.uuid()
    await create('one uuid given twice', [message(0, { uuid: twice }), message(1, { uuid: twice })])
    await create('a uuid that is no UUID', [message(0, { uuid: 'not-a-uuid' })])
    const { uuid: refused } = await create('a uuid an item already has', [message(0, { uuid: m1 })])
    // A create refused 409 that named its uuid is read back, in case an earlier send of it made the entry.
    await t.call('the entry that create would have made', 'GET', `/entities/${refused}`, { query: { model: MODEL } })
    await create('a parent in another entry', [part(0, { parent_item_uuid: m1 })])

    const setup = { model: 'a-model', instructions_version: 1 }
    await create('two items in one create, where a max_items rule takes one', [
      { section: 'setup', data: setup },
      { section: 'setup', data: setup },
    ])
    const items = `/entities/${entry}/items`
    await t.call('an item where a max_items rule takes one, added', 'POST', items, {
      query: { model: MODEL },
      body: { kind: 'create', section_id: sectionId('setup'), data: setup },
    })
    await t.call('a second item, where a max_items rule takes one', 'POST', items, {
      query: { model: MODEL },
      body: { kind: 'create', section_id: sectionId('setup'), data: setup },
    })

    const parent = read.body?.hydrated?.items?.find((i) => i.section_id === sectionId('messages'))
    if (parent) {
      await t.call('a part that breaks a rule: a tool_use with no tool', 'POST', items, {
        query: { model: MODEL },
        body: {
          kind: 'create',
          section_id: sectionId('parts'),
          parent_item_id: parent.id,
          data: { index: 1, kind: 'tool_use', tool_use_id: 'call_1', input: {} },
        },
      })
    }

    for (const uuid of made) await t.call('the delete', 'DELETE', `/entities/${uuid}`)
  },
}
