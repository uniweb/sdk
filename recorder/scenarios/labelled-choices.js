/**
 * A field that takes one of a set whose choices carry labels, on the engine fixture's `job`: how the
 * type's definition gives the choices, in English and in French, and a value outside the set, refused
 * (`recorder/fixture/`).
 */
export default {
  name: 'labelled-choices',
  about: "A job's state, one of a set whose choices carry labels, in English and in French",
  needs: ['member', 'fixture'],
  async run(t) {
    const JOB = `${t.scope}/job`
    await t.call('the definition in English', 'GET', `/models/${JOB}`, { query: { locale: 'en' } })
    await t.call('the definition in French', 'GET', `/models/${JOB}`, { query: { locale: 'fr' } })
    const uuid = t.uuid()
    const made = await t.call('a job waiting', 'POST', '/entities', {
      query: { model: JOB },
      body: { uuid, items: [{ section: 'brief', data: { title: 'Sharpen the saw', state: 'waiting' } }] },
    })
    await t.call('a job in a state the type does not name', 'POST', '/entities', {
      query: { model: JOB },
      body: { uuid: t.uuid(), items: [{ section: 'brief', data: { title: 'Oil the hinge', state: 'Waiting' } }] },
    })
    if (made.status === 201) await t.call('the job deleted', 'DELETE', `/entities/${uuid}`)
  },
}
