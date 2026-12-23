/**
 * A type's entries in a component: listed, read, its definition, and an entry written: its items,
 * and whether it is a draft.
 *
 * Each read hook answers `loading`, `ready`, `absent` or `error`: `loading` while the session is
 * read and while the entry is, `absent` for a viewer who isn't signed in, a site with no engine,
 * and an entry that isn't there. What it reads is kept for the visit, shared by every component
 * that shows it, and read again when a write changes it. Other people add to a list meanwhile, so a
 * component that comes to show one reads it again too.
 */
import { useCallback, useMemo, useRef, useState } from 'react'
import { ENTRIES } from '../engine.js'
import { getClient } from '../client.js'
import { cacheKey } from '../cache.js'
import { formOf, definitionOf } from '../definitions.js'
import { listEntities, readEntity, setEntityDraft } from '../entries.js'
import { writeItems } from '../items.js'
import { readLanguages } from '../languages.js'
import { typeName } from '../types.js'
import { UniwebError } from '../errors.js'
import { stateOf, useRead } from './read.js'

/** A hook's type named in full, or the refusal it renders as its error. */
function named(schema, caller) {
  try {
    return { schema: typeName(schema, caller), refused: null }
  } catch (refused) {
    return { schema: null, refused }
  }
}

const NO_ROWS = Object.freeze([])

/**
 * A type's entries that the viewer may read, newest first, a page at a time (`listEntities`).
 *
 * ```jsx
 * const { status, entities, hasMore } = useEntities({ schema: '@/course', limit: 20 })
 * if (status !== 'ready') return <Loading />
 * return entities.map((row) => <CourseCard key={row.uuid} brief={row.brief} />)
 * ```
 *
 * `words` keeps the entries whose brief holds them, as `listEntities` says, and each new search is
 * read afresh: a page that searches as the member types passes the words once they pause.
 *
 * Other people write entries meanwhile, so a component that comes to show a list read more than a few
 * seconds ago reads it again, and shows what was read before until then, with `refreshing: true`.
 *
 * @param {{ schema: string, scope?: string, limit?: number, offset?: number, all?: boolean, words?: string } | null} options
 * @returns {{ status: string, entities: object[], matched: number, hasMore: boolean, error: Error|null,
 *   refreshing: boolean, refresh: () => void }}
 */
export function useEntities(options) {
  const { schema, refused } = named(options?.schema, 'useEntities')
  const { scope, limit, offset, all, words } = options ?? {}
  const phrase = typeof words === 'string' ? words.trim() || undefined : words
  const wanted = Boolean(options?.schema)
  const read = useRead({
    keyOf: (client) =>
      schema && !refused
        ? cacheKey(client, ENTRIES.all, { schema, scope, limit, offset, all, words: phrase, languages: readLanguages(client.website).join(',') })
        : null,
    run: () => listEntities({ schema, scope, limit, offset, all, words: phrase }),
    spec: { schema, list: true },
    afresh: true,
  })
  return stateOf(read, refused, wanted, { entities: NO_ROWS, matched: 0, hasMore: false })
}

/**
 * One entry, with its items (`readEntity`).
 *
 * ```jsx
 * const { status, entity } = useEntity({ schema: '@/course', uuid })
 * if (status === 'absent') return <NotYours />
 * ```
 *
 * `via` reads it through an entry the viewer holds that points at it, as a course's lesson is read
 * through the course its buyer holds.
 *
 * @param {{ schema: string, uuid: string, languages?: 'all', via?: string } | null} options
 * @returns {{ status: string, entity: object|null, error: Error|null, refreshing: boolean, refresh: () => void }}
 */
export function useEntity(options) {
  const { schema, refused } = named(options?.schema, 'useEntity')
  const uuid = options?.uuid ?? null
  const languages = options?.languages
  const via = options?.via ?? undefined
  const wanted = Boolean(options?.schema && uuid)
  const read = useRead({
    keyOf: (client) =>
      schema && uuid && !refused
        ? cacheKey(client, ENTRIES.one(uuid), {
            schema,
            languages: languages === 'all' ? 'all' : readLanguages(client.website).join(','),
            via,
          })
        : null,
    run: () => readEntity({ schema, uuid, languages, via }),
    spec: { schema, uuid },
  })
  return stateOf(read, refused, wanted, { entity: null })
}

/**
 * A type's definition, as a form reads it (`readDefinition`): its sections, with their fields and
 * rules, in the page's language.
 *
 * @param {{ schema: string } | null} options
 * @returns {{ status: string, model: object|null, sections: object[], error: Error|null, refreshing: boolean, refresh: () => void }}
 */
export function useDefinition(options) {
  const { schema, refused } = named(options?.schema, 'useDefinition')
  const wanted = Boolean(options?.schema)
  const read = useRead({
    keyOf: (client) =>
      schema && !refused ? cacheKey(client, ENTRIES.definition(schema), { language: readLanguages(client.website)[0] }) : null,
    run: async () => {
      const client = getClient()
      try {
        return { status: 'ready', ...formOf(await definitionOf(client, schema)) }
      } catch (error) {
        if (error.kind === 'absent' || error.kind === 'auth') return { status: 'absent', model: null, sections: NO_ROWS }
        throw error
      }
    },
    spec: { schema, definition: true },
  })
  return stateOf(read, refused, wanted, { model: null, sections: NO_ROWS })
}

/**
 * Write one entry: its items (`writeItems`), in the developer's words, and whether it is a draft
 * (`setEntityDraft`).
 *
 * ```jsx
 * const course = useEntityWriter({ schema: '@/course', uuid })
 * await course.create({ title: 'Knots' }, { section: 'lessons' })
 * await course.create({ title: 'Welcome' }, { section: 'lessons', position: 'first' })
 * await course.update(lesson.id, { ...lesson.data, title: 'Knots and hitches' })
 * await course.update(lesson.id, { title: 'Nœuds' }, { language: 'fr' })
 * await course.move(lesson.id, { after: other.id })
 * await course.remove(lesson.id)
 * await course.setDraft(true)
 * ```
 *
 * Each write of an item is guarded by the version of the item the viewer was shown, and the reads
 * it changed are read again, so every component showing them shows the write. `status` is `idle`,
 * `working` while a write is in flight, `done` once it is made, or `error`, whose `kind` is
 * `conflict` when someone changed the item since the viewer was shown it: nothing was written, and
 * whether to write again over their change is the page's to decide.
 *
 * `setDraft(true)` keeps the entry out of every public query, and `setDraft(false)` lets them show
 * it again; its row says which, `disabled: true` for a draft.
 *
 * @param {{ schema: string, uuid: string } | null} target
 * @returns {{ create: Function, update: Function, move: Function, remove: Function, write: Function,
 *   setDraft: (draft: boolean) => Promise<void>, status: string, error: Error|null, reset: () => void }}
 */
export function useEntityWriter(target) {
  const { schema, refused } = named(target?.schema, 'useEntityWriter')
  const uuid = target?.uuid ?? null
  const [state, setState] = useState({ status: 'idle', error: null })
  const turn = useRef(0)

  const run = useCallback(
    async (work) => {
      const mine = (turn.current += 1)
      setState({ status: 'working', error: null })
      try {
        if (refused) throw refused
        if (!uuid) throw UniwebError.invalid('No Entry', 'useEntityWriter needs the uuid of the entry to write')
        const answer = await work()
        if (turn.current === mine) setState({ status: 'done', error: null })
        return answer
      } catch (error) {
        if (turn.current === mine) setState({ status: 'error', error })
        throw error
      }
    },
    [uuid, refused],
  )
  const write = useCallback((ops) => run(() => writeItems({ schema, uuid, ops })), [run, schema, uuid])
  const setDraft = useCallback((draft) => run(() => setEntityDraft({ schema, uuid, draft })), [run, schema, uuid])

  const writer = useMemo(
    () => ({
      write,
      setDraft,
      create: (data, { section, uuid: own, parent, position } = {}) => write({ kind: 'create', section, data, uuid: own, parent, position }),
      update: (item, data, { language, plain } = {}) => write({ kind: 'update', item, data, language, plain }),
      move: (item, position, { parent } = {}) =>
        write(parent === undefined ? { kind: 'move', item, position } : { kind: 'move', item, position, parent }),
      remove: (item) => write({ kind: 'delete', item }),
    }),
    [write, setDraft],
  )
  const reset = useCallback(() => setState({ status: 'idle', error: null }), [])
  return { ...writer, status: state.status, error: state.error, reset }
}

