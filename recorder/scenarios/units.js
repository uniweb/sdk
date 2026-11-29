/**
 * Where a member's entry lands: the units a member is placed in, a create placed in one, and a
 * create naming a unit there is none of. On the engine fixture's `note` (`recorder/fixture/`).
 */
export default {
  name: 'units',
  about: "A member's units, and a note made in one and in a unit there is none of",
  needs: ['member', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const me = await t.call('the viewer', 'GET', '/auth/me')
    const units = await t.call('the units the viewer is placed in', 'GET', '/unit/mine')
    const unit = units.body?.units?.[0]?.unit ?? me.body?.workspace?.unit_uuid
    const made = []
    const create = async (label, extra) => {
      const uuid = t.uuid()
      const answer = await t.call(label, 'POST', '/entities', {
        query: { model: NOTE },
        body: { uuid, ...extra, items: [{ section: 'brief', data: { title: 'Placed' } }] },
      })
      if (answer.status === 201) made.push(uuid)
    }
    if (unit) await create('a note made in a unit the viewer is placed in', { unit })
    await create('a note made in a unit there is none of', { unit: t.uuid() })
    await create('a note made naming no unit', {})
    for (const [i, uuid] of made.entries()) await t.call(`note ${i + 1} deleted`, 'DELETE', `/entities/${uuid}`)
  },
}
