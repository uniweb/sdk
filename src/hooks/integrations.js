/** Running the site's integrations, in a component. */
import { useCallback, useState } from 'react'
import { INTEGRATIONS } from '../engine.js'
import { cacheKey } from '../cache.js'
import { applyImport, listIntegrations, previewImport } from '../integrations.js'
import { useAction } from './action.js'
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
 * @param {object|string} integration - one `useIntegrations` lists, or its uuid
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
