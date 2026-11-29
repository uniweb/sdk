/**
 * The request below the client: the URL, the credentials, the answer's body. Pure functions.
 */

const ABSOLUTE_URL = /^[a-z][a-z0-9+.-]*:/i

/**
 * `${base}${path}?…`, the one composition the SDK makes. The base is the engine's route space,
 * and every route joins it directly: `/_api` with `/entities` is `/_api/entities`. A query value
 * of `null` or `undefined` is left out.
 *
 * @param {string} base
 * @param {string} path
 * @param {object} [query]
 * @returns {string}
 */
export function composeUrl(base, path, query) {
  const root = base.replace(/\/+$/, '')
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null) params.set(key, String(value))
  }
  const search = params.toString()
  return `${root}${path.startsWith('/') ? path : `/${path}`}${search ? `?${search}` : ''}`
}

/**
 * Whether the base is another origin than the page's. A relative base (`/_api`) is the page's own.
 * Where there is no page, an absolute base is taken as another origin, which only makes a request
 * carry the credentials it would carry anyway.
 *
 * @param {string} base
 * @returns {boolean}
 */
export function isCrossOrigin(base) {
  if (!ABSOLUTE_URL.test(base)) return false
  const origin = globalThis.location?.origin
  if (!origin) return true
  try {
    return new URL(base).origin !== origin
  } catch {
    return true
  }
}

/**
 * An answer's body: JSON when it says so, `null` when there is none, and the text otherwise.
 *
 * @param {Response} res
 * @returns {Promise<*>}
 */
export async function readBody(res) {
  if (res.status === 204) return null
  const text = await res.text()
  if (!text) return null
  if (/json/i.test(res.headers.get('content-type') || '')) {
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }
  return text
}
