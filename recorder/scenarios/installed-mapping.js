/**
 * A mapping the site's foundation installs, run by a member: found by its registry name, a file of
 * two notes previewed through it and applied; a name no mapping bears, and no name, refused. What
 * the import made is deleted, even when a step fails.
 *
 * On the fixture's `notes-in` mapping (`recorder/fixture/mappings/`), which the site's engine
 * installs from the foundation the site is published with.
 */
const CSV = 'text/csv'

export default {
  name: 'installed-mapping',
  about: "A member finds the foundation's own mapping by its name and imports a file through it",
  needs: ['member', 'fixture'],
  async run(t) {
    const found = await t.call('the mapping, found by its registry name', 'GET', '/mappings', { query: { package: `${t.scope}/notes-in` } })
    await t.call('a name no mapping bears', 'GET', '/mappings', { query: { package: `${t.scope}/nothing` } })
    await t.call('no name', 'GET', '/mappings')
    const mapping = found.body?.uuid
    if (!mapping) return
    const made = new Set()
    const remember = (run) => {
      // An applied run's outcome is a list, each `{ key, entity, result }`; a preview's entries are its changeset's.
      const rows = Array.isArray(run?.outcome) ? run.outcome : (run?.changeset?.entities ?? [])
      for (const entry of rows) if (entry?.entity) made.add(entry.entity)
    }
    try {
      const file = 'id,title,body\nm1,Splices,Eye and back\nm2,Whippings,Common and sailmaker\n'
      const preview = await t.call('a file of two notes, previewed through it', 'POST', `/mappings/${mapping}/imports`, { text: file, headers: { 'content-type': CSV } })
      const run = preview.body?.uuid
      if (!run) return
      const applied = await t.call('the run, applied', 'POST', `/imports/${run}/apply`)
      remember(applied.body)
    } finally {
      for (const [i, uuid] of [...made].entries()) await t.call(`note ${i + 1} the import made, deleted`, 'DELETE', `/entities/${uuid}`)
    }
  },
}
