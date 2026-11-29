/**
 * Preparing a file for upload, with no engine and no React: what `uploadFiles` does to each file before
 * it plans and sends it, for a page or an app that sends files its own way, and the format a file's
 * bytes hold.
 *
 * ```js
 * import { prepareUpload, formatOf } from '@uniweb/sdk/media'
 *
 * const { file, name, type, note } = await prepareUpload(picked)
 * ```
 *
 * @module @uniweb/sdk/media
 */
export { prepareUpload, UPLOAD_NOTE, UPLOAD_RULE } from './prepare.js'
export { formatOf } from './formats.js'
