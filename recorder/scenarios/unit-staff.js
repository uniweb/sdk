/**
 * A unit's administrator staffs it: the roles held at the unit, absent before they confirm who they
 * are; a content editor given there and taken back; the unit's administration refused to someone
 * with no second factor; a type's entry grants at the unit, to an account and to the unit's
 * members, given and taken back; and the unit archived, a write in it refused, and restored.
 *
 * The administrator is an account with a second factor (`SDK_RECORD_FACTOR`), made administrator
 * of a unit under the home org, "Sailing course", by the site's owner; the second account is a
 * member of the home org with no role (`recorder/fixture/`). What it gives, it takes back; what it
 * archives, it restores; the note it makes, it deletes, even when a step fails.
 */
import { totpCode, untilNextWindow } from '../totp.js'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export default {
  name: 'unit-staff',
  about: "A unit's administrator gives and takes back its roles and entry grants, and archives and restores it",
  needs: ['factor', 'second', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const { username, password, totp } = t.factor
    const admin = { as: 'admin' }
    await wait(untilNextWindow())
    const asked = await t.call('the administrator signs in', 'POST', '/auth/login', { ...admin, body: { username, password } })
    await t.call('the administrator, with their second factor', 'POST', '/auth/login/challenge', { ...admin, body: { challenge_token: asked.body?.challenge_token, code: totpCode(totp) } })
    const units = await t.call('the units the administrator is placed in', 'GET', '/unit/mine', admin)
    const course = (units.body?.units ?? []).find((u) => u.handle?.split(':').pop() === 'sailing-course')?.unit
    const other = await t.call('who the second account is', 'GET', '/auth/me', { as: 'second' })
    const member = other.body?.account?.uuid
    if (!course || !member) return
    const roles = `/unit/${course}/roles`
    const grants = `/unit/${course}/entry-grants`
    let elevated = false
    let archived = false
    const note = t.uuid()
    let noteMade = false
    try {
      await t.call("the course's roles, before they confirm who they are", 'GET', roles, admin)
      await wait(untilNextWindow())
      await t.call('the administrator confirms who they are', 'POST', '/auth/elevate', { ...admin, body: { password, code: totpCode(totp) } })
      elevated = true
      await t.call('the administrator, confirmed', 'GET', '/auth/me', admin)
      await t.call("the course's roles", 'GET', roles, admin)
      await t.call('a content editor given at the course', 'PUT', `${roles}/${member}/content_editor`, admin)
      await t.call("the course's roles, with the editor", 'GET', roles, admin)
      await t.call("the course's administration, given to someone with no second factor", 'PUT', `${roles}/${member}/unit_admin`, admin)
      await t.call("the editor's role, taken back", 'DELETE', `${roles}/${member}/content_editor`, admin)

      await t.call("the course's entry grants on notes", 'GET', grants, { ...admin, query: { model: NOTE } })
      await t.call('notes at the course, given to the member to read', 'PUT', `${grants}/accounts/${member}`, { ...admin, query: { model: NOTE }, body: { permission: 'read' } })
      await t.call("notes at the course, given to the course's members to edit", 'PUT', `${grants}/members`, { ...admin, query: { model: NOTE }, body: { permission: 'edit' } })
      await t.call("the course's entry grants on notes, given", 'GET', grants, { ...admin, query: { model: NOTE } })
      await t.call("the member's grant, taken back", 'DELETE', `${grants}/accounts/${member}`, { ...admin, query: { model: NOTE } })
      await t.call("the members' grant, taken back", 'DELETE', `${grants}/members`, { ...admin, query: { model: NOTE } })

      const made = await t.call('a note made in the course', 'POST', '/entities', { ...admin, query: { model: NOTE }, body: { uuid: note, unit: course, items: [{ section: 'brief', data: { title: 'Knots for the term' } }] } })
      noteMade = made.status === 201
      const read = await t.call('the note, read', 'GET', `/entities/${note}`, { ...admin, query: { model: NOTE, locale: 'en' } })
      const item = read.body?.hydrated?.items?.[0]
      await t.call('the course archived', 'PUT', `/unit/${course}/archive`, admin)
      archived = true
      await t.call('the administrator, the course archived', 'GET', '/auth/me', admin)
      if (item) {
        await t.call('the note, written in the archived course', 'POST', `/entities/${note}/items`, {
          ...admin,
          query: { model: NOTE },
          body: { kind: 'update', item_id: item.id, data: { title: 'Knots for next term' }, if_unmodified_since: item.updated_at },
        })
      }
      await t.call('the units, the course archived', 'GET', '/unit/mine', admin)
      await t.call('the course restored', 'DELETE', `/unit/${course}/archive`, admin)
      archived = false
      await t.call('the administrator, the course restored', 'GET', '/auth/me', admin)
    } finally {
      if (archived) await t.call('the course restored, at the end', 'DELETE', `/unit/${course}/archive`, admin)
      if (noteMade) await t.call('the note deleted', 'DELETE', `/entities/${note}`, admin)
      if (elevated) {
        await t.call('the administrator done confirming', 'DELETE', '/auth/elevate', admin)
        await t.call('the administrator, no longer confirmed', 'GET', '/auth/me', admin)
      }
    }
  },
}
