/**
 * Questions over a type's entries in a component: the entries whose values answer one, or the
 * items of one of their sections across them all.
 *
 * Each hook answers `loading`, `ready`, `absent` or `error`, as the other read hooks do: `absent`
 * for a viewer who isn't signed in and a site with no engine. What it reads is kept for the visit,
 * shared by every component that asks the same question, and read again when an entry of the type
 * is written. Other people write entries meanwhile, so a component that comes to ask a question
 * answered more than a few seconds ago asks it again, and shows the answer it had until then.
 */
import { QUERY } from '../engine.js'
import { cacheKey } from '../cache.js'
import { queryEntities, queryItems } from '../queries.js'
import { readLanguages } from '../languages.js'
import { typeName } from '../types.js'
import { stateOf, useMorePages, useRead } from './read.js'

const NO_RECORDS = Object.freeze([])
const EMPTY = { records: NO_RECORDS, whole: false, next: null, note: null }

/**
 * A type's entries that answer a question (`queryEntities`), a page at a time, and the pages after
 * it as `more()` reads them.
 *
 * ```jsx
 * const { status, records, next, more } = useEntityQuery({
 *   schema: '@/course', where: { level: 'beginner', $disabled: false }, sort: 'title', limit: 20,
 * })
 * if (status !== 'ready') return <Loading />
 * return <>{records.map((course) => <CourseCard key={course.$uuid} course={course} />)}{next && <More onClick={more} />}</>
 * ```
 *
 * `records` is every record read so far, the first page's and those `more()` added: `loadingMore`
 * while a page is out, and `moreError` when one failed. A question asked again, its `where`
 * changed, is a new read.
 *
 * @param {{ schema: string, where?: object, sort?: string, whole?: boolean, limit?: number, all?: boolean,
 *   people?: { unit: string } | { accounts: string[] } } | null} options
 * @returns {{ status: string, records: object[], whole: boolean, next: string|null, note: object|null,
 *   more: () => Promise<void>, loadingMore: boolean, moreError: Error|null, error: Error|null,
 *   refreshing: boolean, refresh: () => void }}
 */
export function useEntityQuery(options) {
  return useQuestion(options, 'useEntityQuery', queryEntities, false)
}

/**
 * The items of one section that answer a question (`queryItems`), across every entry of the type
 * the viewer may read, a page at a time.
 *
 * ```jsx
 * const { status, records } = useItemQuery({ schema: '@/course', section: 'lessons', where: { length: { lte: 30 } } })
 * ```
 *
 * Each record says the entry it is in, `$entity`. Everything else is as `useEntityQuery` says.
 *
 * @param {{ schema: string, section: string, where?: object, sort?: string, whole?: boolean, limit?: number,
 *   all?: boolean, people?: { unit: string } | { accounts: string[] } } | null} options
 * @returns {{ status: string, records: object[], whole: boolean, next: string|null, note: object|null,
 *   more: () => Promise<void>, loadingMore: boolean, moreError: Error|null, error: Error|null,
 *   refreshing: boolean, refresh: () => void }}
 */
export function useItemQuery(options) {
  return useQuestion(options, 'useItemQuery', queryItems, true)
}

function useQuestion(options, caller, ask, items) {
  let schema = null
  let refused = null
  try {
    schema = typeName(options?.schema, caller)
  } catch (error) {
    refused = error
  }
  const { section, where, sort, whole, limit, all, people } = options ?? {}
  const asked = { schema, section: items ? section : undefined, where, sort, whole, limit, all, people }
  // The whole question is the read's key, so a question asked again with anything changed is read
  // afresh, and the same question asked by two components is read once.
  const question = JSON.stringify(asked)
  const wanted = Boolean(options?.schema && (!items || section))
  const read = useRead({
    keyOf: (client) =>
      schema && !refused ? cacheKey(client, QUERY.route(''), { question, languages: readLanguages(client.website).join(',') }) : null,
    run: () => ask(asked),
    spec: { schema, list: true },
    afresh: true,
  })
  const answer = stateOf(read, refused, wanted, EMPTY)
  const pages = useMorePages({
    first: answer.status === 'ready' ? answer.records : null,
    next: answer.next,
    page: async (cursor) => {
      const got = await ask({ ...asked, cursor })
      return { rows: got.records, next: got.next }
    },
  })
  return {
    ...answer,
    records: pages.rows ?? answer.records,
    next: pages.next,
    more: pages.more,
    loadingMore: pages.loadingMore,
    moreError: pages.moreError,
  }
}
