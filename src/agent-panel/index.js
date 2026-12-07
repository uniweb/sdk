/**
 * A ready-made panel for a member's conversation with the site's agent, drawn from what `useAgent`
 * and `useConversations` answer, and its parts, for a foundation that lays them out itself. It is
 * optional, drawn with the site's theme, and brings no words: see `AgentPanel`.
 *
 * ```jsx
 * import { AgentPanel } from '@uniweb/sdk/agent-panel'
 * ```
 *
 * and in the foundation's stylesheet, with kit's theme and prose tokens:
 *
 * ```css
 * @import "@uniweb/sdk/agent-panel.css";
 * ```
 */
export { AgentPanel } from './AgentPanel.jsx'
export { AgentTurns } from './AgentTurns.jsx'
export { AgentInput } from './AgentInput.jsx'
export { AgentConversations } from './AgentConversations.jsx'
