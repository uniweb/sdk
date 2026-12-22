/** A member's form for an entry of a type, made from the type, in a component. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getClient } from '../client.js'
import { createEntity } from '../entries.js'
import { checkEntityForm, errorsOfRefusal, filesOfEntityForm, formOfType, itemsOfEntityForm } from '../entity-form.js'
import { writeItems } from '../items.js'
import { readLanguages } from '../languages.js'
import { uploadFiles } from '../uploads.js'
import { uuidv7 } from '../uuid.js'
import { UniwebError } from '../errors.js'
import { useDefinition, useEntity } from './entries.js'

/**
 * The form for an entry of a type, and its save: a new entry made from it, or an existing one's
 * items written.
 *
 * ```jsx
 * const { status, form, save, errors } = useEntityForm({ schema: '@/course', uuid })
 * const { controls, values, setValue } = useFormValues(form)   // kit's, as for any form of the site
 * <Form controls={controls} values={values} onChange={setValue} errors={errors} onSubmit={() => save(values)} />
 * ```
 *
 * `status` is `loading` while the type and the entry are read, `ready`, `working` while a save is
 * out, `done` once it is made, or `error`. `errors` holds what a save was refused for, by
 * `section.field`: what the form checked before sending (`checkEntityForm`), or the engine's own
 * refusal of a field. A form for a new entry makes it once, however often it is saved, and saves
 * after that write it. Files a member picked are uploaded before the save, and the entry stores
 * where each is served from.
 *
 * @param {{ schema: string, uuid?: string, language?: string } | null} target - `language`: the one
 *   a translated field is edited in, the page's by default
 */
export function useEntityForm(target) {
  const client = getClient()
  const [pageLanguage] = client ? readLanguages(client.website) : []
  const language = target?.language ?? pageLanguage ?? null
  const [made, setMade] = useState(null)
  const uuid = target?.uuid ?? made
  const definition = useDefinition(target ? { schema: target.schema } : null)
  const stored = useEntity(target && uuid ? { schema: target.schema, uuid, languages: 'all' } : null)
  const ready = definition.status === 'ready' && (!uuid || stored.status === 'ready')
  // One form while the type and the entry are the same. A read's state is a new object on every
  // render and its `sections` are the cache's own, so the sections are what this depends on.
  const { sections } = definition
  const form = useMemo(
    () => (ready ? formOfType({ sections }, { schema: target?.schema ?? null, entity: uuid ? stored.entity : null, language }) : null),
    [ready, sections, stored.entity, target?.schema, uuid, language],
  )
  const [state, setState] = useState({ status: 'idle', errors: {}, error: null })
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  // The uuid a new entry is made with, made once, so a second save makes no second entry.
  const newUuid = useRef(null)

  const save = useCallback(
    async (values) => {
      if (!form) throw UniwebError.disabled()
      const problems = checkEntityForm(form, values)
      if (Object.keys(problems).length) {
        setState({ status: 'error', errors: problems, error: null })
        throw new UniwebError({ title: 'Invalid Form', detail: "the form breaks its type's rules", kind: 'invalid', extensions: { errors: problems } })
      }
      setState({ status: 'working', errors: {}, error: null })
      try {
        const filled = await withUploads(form, values, uuid)
        const items = itemsOfEntityForm({ sections }, filled, {
          entity: uuid ? stored.entity : null,
          language,
          plain: client?.website?.getDefaultLocale?.() ?? undefined,
        })
        let saved
        if (!uuid) {
          newUuid.current ??= uuidv7()
          saved = await createEntity({
            schema: target.schema,
            uuid: newUuid.current,
            items: items.filter((i) => Object.keys(i.data).length).map((i) => ({ section: i.section.path ?? i.section.name, data: i.data })),
          })
          if (live.current) setMade(saved?.uuid ?? newUuid.current)
        } else {
          const ops = items
            .map((i) =>
              i.item
                ? { kind: 'update', item: i.item.id, data: i.data }
                : Object.keys(i.data).length
                  ? { kind: 'create', section: i.section.path ?? i.section.name, data: i.data }
                  : null,
            )
            .filter(Boolean)
          saved = ops.length ? await writeItems({ schema: target.schema, uuid, ops }) : null
        }
        if (live.current) setState({ status: 'done', errors: {}, error: null })
        return saved
      } catch (error) {
        if (live.current) setState({ status: 'error', errors: errorsOfRefusal(error, form) ?? {}, error })
        throw error
      }
    },
    [client, form, target?.schema, uuid, stored.entity, sections, language],
  )

  const reading = definition.status !== 'ready' ? definition.status : uuid && stored.status !== 'ready' ? stored.status : null
  const status = reading ?? (state.status === 'idle' ? 'ready' : state.status)
  return {
    status,
    form,
    save,
    check: (values) => (form ? checkEntityForm(form, values) : {}),
    errors: state.errors,
    error: state.error ?? definition.error ?? stored.error ?? null,
    entity: uuid ? stored.entity : null,
  }
}

/** The form's values with each file a member picked uploaded, and the address it is served from in its place. */
async function withUploads(form, values, entity) {
  const files = filesOfEntityForm(form, values)
  if (!files.length) return values
  const assets = await uploadFiles(
    files.map((f) => f.file),
    entity ? { entity } : {},
  )
  const out = Object.fromEntries(Object.entries(values ?? {}).map(([section, data]) => [section, { ...(data ?? {}) }]))
  files.forEach((f, i) => {
    const holder = out[f.section]
    if (f.index == null) holder[f.field] = assets[i].url
    else holder[f.field] = holder[f.field].map((v, k) => (k === f.index ? assets[i].url : v))
  })
  return out
}
