/**
 * A type's own rules, and its labels in another language. On the engine fixture's `task`: a list
 * of steps holding at most one marked current, each step with a section beneath it, `note`, which
 * holds one item, and its labels in French (`recorder/fixture/`).
 */
export default {
  name: 'types',
  about: "A task's rules: one current step, one note under each step; and its labels in French",
  needs: ['member', 'fixture'],
  async run(t) {
    const TASK = `${t.scope}/task`
    const definition = await t.call('the definition', 'GET', `/models/${TASK}`)
    await t.call('the definition in English', 'GET', `/models/${TASK}`, { query: { locale: 'en' } })
    await t.call('the definition in French', 'GET', `/models/${TASK}`, { query: { locale: 'fr' } })
    const sectionId = (name) => definition.body?.sections?.find((s) => s.name === name)?.id

    const uuid = t.uuid()
    const [plan, build] = [t.uuid(), t.uuid()]
    const made = await t.call('a task with two steps and a note under the first', 'POST', '/entities', {
      query: { model: TASK },
      body: {
        uuid,
        items: [
          { section: 'brief', data: { title: 'Bake' } },
          { section: 'steps', uuid: plan, data: { title: 'Plan', current: true } },
          { section: 'steps', uuid: build, data: { title: 'Build', current: false } },
          { section: 'steps/note', parent_item_uuid: plan, data: { text: 'Sketch first' } },
        ],
      },
    })
    if (made.status !== 201) return
    const read = await t.call('the task read back', 'GET', `/entities/${uuid}`, { query: { model: TASK, locale: 'en' } })
    const step = (title) => read.body?.hydrated?.items?.find((i) => i.data?.title === title)
    const route = `/entities/${uuid}/items`
    await t.call('a second step marked current', 'POST', route, {
      query: { model: TASK },
      body: { kind: 'create', section_id: sectionId('steps'), data: { title: 'Ship', current: true } },
    })
    if (step('Plan') && step('Build')) {
      await t.call('a second note under the same step', 'POST', route, {
        query: { model: TASK },
        body: { kind: 'create', section_id: sectionId('note'), parent_item_id: step('Plan').id, data: { text: 'And measure' } },
      })
      await t.call('a note under the other step', 'POST', route, {
        query: { model: TASK },
        body: { kind: 'create', section_id: sectionId('note'), parent_item_id: step('Build').id, data: { text: 'Then test' } },
      })
    }
    await t.call('the task deleted', 'DELETE', `/entities/${uuid}`)
  },
}
