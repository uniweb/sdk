/** A member's upload in a component. */
import { useState } from 'react'
import { uploadFiles } from '../uploads.js'
import { useAction } from './action.js'

/**
 * Upload files a member picked (`uploadFiles`), for an entry they may edit.
 *
 * ```jsx
 * const { upload, status, uploaded } = useUpload({ entity: uuid })
 * <input type="file" onChange={(event) => upload(event.target.files)} />
 * ```
 *
 * `uploaded` holds what the last upload answered, one per file: what an entry stores. A file that
 * went up other than as the rule would make it carries a `note`, for the page to tell the member.
 *
 * @param {{ entity?: string, keepFormat?: boolean } | null} [options]
 */
export function useUpload(options) {
  const { act, ...state } = useAction()
  const [uploaded, setUploaded] = useState([])
  return {
    ...state,
    uploaded,
    upload: (files) =>
      act(async () => {
        const answer = await uploadFiles(files, { entity: options?.entity, keepFormat: options?.keepFormat })
        setUploaded(answer)
        return answer
      }),
  }
}
