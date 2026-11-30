/**
 * Running the site's integrations from its pages, as a member: which they may run; a file of two
 * notes imported, previewed, read and applied; the same file again with one note changed and one
 * gone, previewed and applied with the gone one withdrawn; the notes written out to a file; and an
 * import refused for a file the mapping can't read, through an integration that exports, and
 * through one there is none of. What the imports made is deleted, even when a step fails.
 *
 * On a site whose owner set up two `file` integrations over the fixture's note, both switched on:
 * "Notes from a file" imports a CSV (`id`, `title`, `body`), and "Notes to a file" exports one
 * (`recorder/fixture/`). The member is any member of the site's engine, with nothing shared with
 * them: every member is offered each integration a person runs by hand that its owner switched on.
 */
const CSV = 'text/csv'

export default {
  name: 'integrations',
  about: "A member runs the site's file integrations: an import previewed and applied, again with a change, an export, and three refusals",
  needs: ['member', 'fixture'],
  async run(t) {
    const NOTE = `${t.scope}/note`
    const listed = await t.call('the integrations the member may run', 'GET', '/integrations')
    const integrations = listed.body?.integrations ?? []
    const importer = integrations.find((i) => i.direction === 'import')
    const exporter = integrations.find((i) => i.direction === 'export')
    if (!importer || !exporter) return
    const made = new Set()
    const remember = (run) => {
      // An applied run's outcome is a list, each `{ key, entity, result }`; a preview's entries are its changeset's.
      const rows = Array.isArray(run?.outcome) ? run.outcome : (run?.changeset?.entities ?? [])
      for (const entry of rows) if (entry?.entity) made.add(entry.entity)
    }
    try {
      const file = 'id,title,body\nk1,Knots,Reef and bowline\nk2,Hitches,Clove and half\n'
      const first = await t.call('a file of two notes, previewed', 'POST', `/integrations/${importer.uuid}/imports`, { text: file, headers: { 'content-type': CSV } })
      const run = first.body?.uuid
      if (!run) return
      await t.call('the run, read', 'GET', `/imports/${run}`)
      const applied = await t.call('the run, applied', 'POST', `/imports/${run}/apply`)
      remember(applied.body)

      const again = 'id,title,body\nk1,Knots,"Reef, bowline and sheet bend"\n'
      const second = await t.call('the file again, one note changed and one gone, previewed', 'POST', `/integrations/${importer.uuid}/imports`, { text: again, headers: { 'content-type': CSV } })
      const gone = (second.body?.changeset?.entities ?? []).filter((e) => e.action === 'missing').map((e) => e.entity)
      if (second.body?.uuid) {
        const withdrawn = await t.call('that run, applied, withdrawing the gone one', 'POST', `/imports/${second.body.uuid}/apply`, { body: { withdraw: gone } })
        remember(withdrawn.body)
      }
      const notes = [...made]
      if (notes.length) await t.call('the notes, written out to a file', 'POST', `/integrations/${exporter.uuid}/exports`, { body: { entities: notes } })
      await t.call('a file the mapping cannot read', 'POST', `/integrations/${importer.uuid}/imports`, { text: 'not,a\n"broken', headers: { 'content-type': CSV } })
      await t.call('an import through the integration that exports', 'POST', `/integrations/${exporter.uuid}/imports`, { text: file, headers: { 'content-type': CSV } })
      await t.call('an import through an integration there is none of', 'POST', `/integrations/${t.uuid()}/imports`, { text: file, headers: { 'content-type': CSV } })
    } finally {
      for (const [i, uuid] of [...made].entries()) await t.call(`note ${i + 1} the imports made, deleted`, 'DELETE', `/entities/${uuid}`)
    }
  },
}
