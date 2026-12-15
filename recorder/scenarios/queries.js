/**
 * Questions over the entries a viewer may read, and over one section's items across them, as
 * `queryEntities` and `queryItems` ask them: `POST /query/{languages}`, one question under the key
 * `query`, in the page's languages and then any (`en,*`), a page of fifty unless it names another.
 *
 * On `@std/article`, whose brief holds a translated title and excerpt; `@uniweb/conversation`,
 * whose messages hold parts; and `@std/nav`, which has no brief and whose items nest in each other.
 * Two articles, a conversation and a navigation are made first, each question keeps to them, and
 * all four are deleted after.
 */
const ARTICLE = '@std/article'
const CONVERSATION = '@uniweb/conversation'
const NAV = '@std/nav'
const PAGE = 50
const AT = '2026-12-14T12:00:00Z'

export default {
  name: 'queries',
  about: `Questions over the viewer's entries of ${ARTICLE}, ${CONVERSATION} and ${NAV}, and over their items`,
  needs: ['member'],
  async run(t) {
    const me = await t.call('the viewer', 'GET', '/auth/me')
    const units = await t.call('the units the viewer is placed in', 'GET', '/unit/mine')
    const made = []
    const make = async (label, model, items) => {
      const uuid = t.uuid()
      const answer = await t.call(label, 'POST', '/entities', { query: { model }, body: { uuid, items } })
      if (answer.status !== 201) return null
      made.push(uuid)
      return uuid
    }
    try {
      const loading = await make('an article titled in English and French, its excerpt in French only', ARTICLE, [
        {
          section: 'brief',
          data: {
            title: { en: 'Kiln loading', fr: 'Chargement du four' },
            excerpt: { fr: 'Les pièces lourdes en bas' },
            author: 'Ada',
            date: '2026-12-14',
          },
        },
      ])
      const firing = await make('an article titled in English', ARTICLE, [
        { section: 'brief', data: { title: 'Kiln firing', author: 'Ada', date: '2026-12-01' } },
      ])
      const [asked, answered, about] = [t.uuid(), t.uuid(), t.uuid()]
      const chat = await make('a conversation, two messages each holding a part', CONVERSATION, [
        { section: 'messages', uuid: asked, data: { index: 0, role: 'user', at: AT } },
        { section: 'messages/parts', parent_item_uuid: asked, data: { index: 0, kind: 'text', text: 'Is the kiln cool?' } },
        { section: 'messages', uuid: answered, data: { index: 1, role: 'assistant', at: AT } },
        { section: 'messages/parts', parent_item_uuid: answered, data: { index: 0, kind: 'text', text: 'Not below 100 degrees yet.' } },
      ])
      const nav = await make('a navigation, an item nested under another', NAV, [
        { section: 'items', data: { label: 'Home', href: '/' } },
        { section: 'items', uuid: about, data: { label: 'About', href: '/about' } },
        { section: 'items', parent_item_uuid: about, data: { label: 'Team', href: '/about/team' } },
      ])
      const viewer = me.body?.account?.uuid
      const unit = units.body?.units?.[0]?.unit
      if (!unit) t.note('The viewer is placed in no unit, so no question names a unit they are placed in.')
      if (loading && firing) await entries(t, { articles: [loading, firing], firing, viewer, unit })
      if (chat) await items(t, chat)
      if (nav) await nested(t, nav)
    } finally {
      for (const [i, uuid] of made.entries()) {
        await t.call(`made entry ${i + 1} of ${made.length} deleted`, 'DELETE', `/entities/${uuid}`)
      }
    }
  },
}

const ask = (t, label, question, { languages = 'en,*', as } = {}) =>
  t.call(label, 'POST', `/query/${languages}`, { body: { query: question }, as })
const page = (narrow = {}) => ({ narrow: { limit: PAGE, ...narrow } })

/** A type's entries: each its brief, bare, with whose it is and whether it is a draft. */
async function entries(t, { articles, firing, viewer, unit }) {
  const ours = { $uuid: { in: articles } }
  const question = { schema: ARTICLE, where: ours, sort: 'title' }
  await ask(t, 'the articles, by title', { ...question, ...page() })
  await ask(t, 'the articles, whole', { ...question, whole: true, ...page() })
  await ask(t, 'the articles, latest first', { ...question, sort: 'date desc', ...page() })
  await ask(t, 'the articles dated from the tenth', { ...question, where: { ...ours, date: { gte: '2026-12-10' } }, ...page() })
  const first = await ask(t, 'the articles, a page of one', { ...question, ...page({ limit: 1 }) })
  const cursor = first.body?.cursors?.query
  if (cursor) await ask(t, 'the articles, the page after it', { ...question, ...page({ limit: 1, cursor }) })
  await ask(t, 'the articles, every one in one answer', question)
  await ask(t, 'a title asked as a number', { ...question, where: { ...ours, title: { gte: 3 } }, ...page() })

  // Whose entries, chosen as the question is asked.
  if (viewer) await ask(t, "the viewer's own articles", { ...question, ...page({ people: { accounts: [viewer] } }) })
  if (unit) await ask(t, 'the articles of the people in a unit the viewer is placed in', { ...question, ...page({ people: { unit } }) })
  await ask(t, 'the articles of the people in a unit there is none of', { ...question, ...page({ people: { unit: t.uuid() } }) })

  // A draft is among them, and a question leaves it out by `$disabled`.
  const drafted = await t.call('the second article made a draft', 'POST', '/entities/disable', { body: { uuids: [firing] } })
  if (drafted.status === 200) {
    await ask(t, 'the articles, one a draft', { ...question, ...page() })
    await ask(t, 'the articles, drafts left out', { ...question, where: { ...ours, $disabled: false }, ...page() })
    await t.call('the second article no longer a draft', 'POST', '/entities/enable', { body: { uuids: [firing] } })
  }

  // A value held in no language asked is left out, unless the list ends with any.
  await ask(t, 'the articles, asked in English alone', { ...question, ...page() }, { languages: 'en' })
  await ask(t, 'the articles, asked on a French page', { ...question, ...page() }, { languages: 'fr,en,*' })

  await ask(t, 'the articles, asked signed out', { ...question, ...page() }, { as: 'anonymous' })
}

/** One section's items across the entries, each with the entry it is in. */
async function items(t, chat) {
  const question = { schema: CONVERSATION, items: 'messages', where: { $entity: chat }, sort: 'index' }
  await ask(t, "the conversation's messages", { ...question, ...page() })
  await ask(t, "the assistant's messages", { ...question, where: { $entity: chat, role: 'assistant' }, ...page() })
  await ask(t, "the conversation's messages, whole", { ...question, whole: true, ...page() })
  await ask(t, 'a message asked by its index as text', { ...question, where: { $entity: chat, index: '1' }, ...page() })
  await ask(t, 'the parts under the messages', { ...question, items: 'messages.parts', ...page() })
  await ask(t, 'a section the type does not have', { ...question, items: 'stages', ...page() })
}

/** A type with no brief answers whole, and a section whose items nest answers its top level. */
async function nested(t, nav) {
  await ask(t, 'the navigation', { schema: NAV, where: { $uuid: nav }, ...page() })
  await ask(t, "the navigation's items", { schema: NAV, items: 'items', where: { $entity: nav }, ...page() })
  await ask(t, "the navigation's items, whole", { schema: NAV, items: 'items', where: { $entity: nav }, whole: true, ...page() })
}
