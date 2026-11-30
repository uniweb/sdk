/** Running the site's integrations, in a component. */
import { useCallback, useState } from 'react'
import { INTEGRATIONS, MAPPINGS, RECIPIENTS } from '../engine.js'
import { cacheKey } from '../cache.js'
import { acceptRecipient, applyImport, listIntegrations, listRecipients, previewImport, readMapping, sendEntry, unsubscribeRecipient } from '../integrations.js'
import { typeName } from '../types.js'
import { useAction, useWork } from './action.js'
import { stateOf, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * The integrations the member may run (`listIntegrations`): a button for each.
 *
 * @returns {{ status: string, integrations: object[], error: Error|null, refresh: () => void }}
 */
export function useIntegrations() {
  const read = useRead({ keyOf: (client) => cacheKey(client, INTEGRATIONS.list), run: () => listIntegrations(), spec: { integrations: true } })
  return stateOf(read, null, true, { integrations: NONE })
}

/**
 * One import through an integration: a preview of the file the person picked, then its apply.
 *
 * ```jsx
 * const { run, preview, apply, status } = useImport(integration)
 * <input type="file" accept={`.${integration.extension}`} onChange={(e) => preview(e.target.files[0])} />
 * {run?.status === 'previewed' && <Changes run={run} onApply={(withdraw) => apply({ withdraw })} />}
 * ```
 *
 * `run` is the last answer, the preview and then the applied run. `status` is `idle`, `working`,
 * `done` or `error`; `reset()` forgets the run.
 *
 * @param {object|string} integration - one `useIntegrations` lists, or its uuid; or a mapping
 *   `useMapping` found, which imports through it
 */
export function useImport(integration) {
  const { act, ...state } = useAction()
  const [run, setRun] = useState(null)
  const preview = useCallback(
    (file, { entity } = {}) =>
      act(async () => {
        const previewed = await previewImport({ integration, file, entity })
        setRun(previewed)
        return previewed
      }),
    [act, integration],
  )
  const apply = useCallback(
    (choices = {}) =>
      act(async () => {
        const applied = await applyImport({ ...choices, run })
        setRun(applied)
        return applied
      }),
    [act, run],
  )
  return { ...state, run, preview, apply, reset: () => setRun(null) }
}

/**
 * Send an entry now through an integration that sends by hand (`sendEntry`).
 *
 * ```jsx
 * const { send, status, queued, error } = useSendEntry(toTheOffice)
 * <button disabled={status === 'working'} onClick={() => send(note.uuid)}>Send to the office</button>
 * ```
 *
 * `queued` is how many messages the last send queued. `status` is `idle`, `working`, `done` or
 * `error`; a send refused because no address it mails has accepted is `error`, `kind: 'rule'`.
 *
 * @param {object|string} integration - one `useIntegrations` lists, `direction: 'send'`, or its uuid
 */
export function useSendEntry(integration) {
  const { act, ...state } = useAction()
  const [queued, setQueued] = useState(null)
  const sendNow = useCallback(
    (entity) =>
      act(async () => {
        const answer = await sendEntry({ integration, entity })
        setQueued(answer.queued)
        return answer
      }),
    [act, integration],
  )
  return { ...state, queued, send: sendNow }
}

/**
 * The addresses the signed-in member controls that an integration asks to mail
 * (`listRecipients`), each accepted or unsubscribed.
 *
 * ```jsx
 * const { recipients, accept, unsubscribe, working } = useRecipients()
 * recipients.map((r) => (
 *   <p key={r.id}>{r.integration_name} mails {r.address}.
 *     {r.state === 'active'
 *       ? <button disabled={working} onClick={() => unsubscribe(r.id)}>Unsubscribe</button>
 *       : <button disabled={working} onClick={() => accept(r.id)}>Accept</button>}</p>
 * ))
 * ```
 *
 * Draw it where a member lands after claiming an offer (`useMailedLink`, step `offer`). The list
 * reads again after each answer.
 */
export function useRecipients() {
  const read = useRead({ keyOf: (client) => cacheKey(client, RECIPIENTS.list), run: () => listRecipients(), spec: { recipients: true } })
  const { act, working, actionError } = useWork()
  return {
    ...stateOf(read, null, true, { recipients: NONE }),
    accept: (id) => act(() => acceptRecipient(id)),
    unsubscribe: (id) => act(() => unsubscribeRecipient(id)),
    working,
    actionError,
  }
}

/**
 * A mapping the site's foundation installs, found by its name (`readMapping`), to import through
 * with `useImport(mapping)`.
 *
 * ```jsx
 * const { mapping } = useMapping('@/course-import')
 * const { run, preview, apply } = useImport(mapping)
 * ```
 *
 * `absent` for a viewer who may not run it, whom it isn't shown to, as for a name no mapping bears.
 *
 * @param {string|null} name - `@/x` for the foundation's own
 */
export function useMapping(name) {
  let full = null
  let refused = null
  try {
    full = name ? typeName(name, 'useMapping') : null
  } catch (error) {
    refused = error
  }
  const read = useRead({
    keyOf: (client) => (full && !refused ? cacheKey(client, MAPPINGS.find, { name: full }) : null),
    run: () => readMapping({ name }),
    spec: { mappings: true },
  })
  return stateOf(read, refused, Boolean(name), { mapping: null })
}
