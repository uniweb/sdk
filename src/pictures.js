/**
 * `pictureTool`: a tool the agent draws pictures with, on the site owner's key for pictures. No React.
 *
 * A foundation offers it as it offers any tool, with a file of its own in `src/tools/`, whose name is
 * the tool's:
 *
 * ```js
 * // src/tools/draw_picture.js
 * export { pictureTool as default } from '@uniweb/sdk/tools'
 * ```
 *
 * and gives it to the conversation with the others:
 *
 * ```js
 * import drawPicture from '../tools/draw_picture.js'
 * useAgent('drafting', { tools: { draft_course: { ...draftCourse, run }, draw_picture: drawPicture } })
 * ```
 *
 * It carries its own `run`, and `uses: 'pictures'`, which the build sends when the foundation is
 * registered, so the site's backend asks its owner for a key for pictures. A conversation sends it
 * only to a member whose agent may draw (the agent's `abilities`), and only where the owner offers
 * the tool, as every tool is sent. A foundation that wants its own words for the owner or the model
 * spreads it: `export default { ...pictureTool, label: 'Draw a picture' }`.
 *
 * The engine draws the picture and keeps nothing: `run` uploads it as the member, as a file the member
 * picked is, and answers the agent the address it is served from, which the agent can see and put in
 * what it writes. A drawing is counted against the member's month, as a message is.
 */
import { AGENT, PICTURES } from './engine.js'
import { requireClient, send } from './client.js'
import { uploadFiles } from './uploads.js'

const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

/**
 * The tool: `description` for the model, `input_schema` made from the choices the engine offers,
 * `uses: 'pictures'`, and `run`, which draws, uploads and answers `{ url, type }`: the address the
 * picture is served from, and its media type.
 *
 * @type {Readonly<{ description: string, uses: string, input_schema: () => Promise<object>, run: (input: { description: string, aspect_ratio?: string, format?: string }, context: { signal?: AbortSignal }) => Promise<{ url: string, type: string }> }>}
 * @throws {UniwebError} from `run`: `pictures_unavailable` (`AGENT_REASON.picturesUnavailable`) where
 *   the owner holds no key for pictures, the agent's other refusals as a message gets them, and an
 *   upload's, such as `full`
 */
export const pictureTool = Object.freeze({
  description:
    'Draw a picture from a description, and answer the address it is served from. Describe what it ' +
    'shows in full: its subject, setting, style and mood, and any words it shows. Use the address ' +
    'wherever a picture goes, such as an image field or Markdown, `![what it shows](address)`.',
  uses: PICTURES.ability,
  input_schema: async ({ agent } = {}) => schemaOf(await send(requireClient(), 'GET', PICTURES.draw, { query: agent ? { [AGENT.agent]: agent } : undefined })),
  run: async (input, { signal, agent } = {}) => {
    const body = { [PICTURES.description]: input?.[PICTURES.description] }
    // The agent the conversation is with, whose key and limits the drawing is the owner's under.
    if (agent) body[AGENT.agent] = agent
    for (const key of [PICTURES.aspectRatio, PICTURES.format]) if (input?.[key] != null) body[key] = input[key]
    const answer = await send(requireClient(), 'POST', PICTURES.draw, { body, signal })
    const picture = answer?.[PICTURES.picture] ?? {}
    const type = picture[PICTURES.mimeType] || 'image/png'
    const file = new File([bytesOf(picture[PICTURES.data])], `picture.${EXTENSION[type] ?? 'png'}`, { type })
    const [uploaded] = await uploadFiles([file], { keepFormat: true, signal })
    return { url: uploaded.url, type: uploaded.type }
  },
})

/** The input a drawing takes, with the choices the engine offers. */
function schemaOf(choices) {
  const listed = (key) => (Array.isArray(choices?.[key]) && choices[key].length ? { enum: choices[key] } : {})
  return {
    type: 'object',
    properties: {
      [PICTURES.description]: { type: 'string', description: 'What the picture shows, in full.' },
      [PICTURES.aspectRatio]: { type: 'string', description: "The picture's width to its height, such as 16:9.", ...listed(PICTURES.aspectRatios) },
      [PICTURES.format]: { type: 'string', description: "The picture's file format.", ...listed(PICTURES.formats) },
    },
    required: [PICTURES.description],
    additionalProperties: false,
  }
}

/** Base64 as bytes. */
function bytesOf(base64) {
  const text = atob(String(base64 ?? ''))
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}
