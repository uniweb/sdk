/**
 * The solution agent's bounds: a request past the size the engine takes, as a long conversation
 * grows to, then a message past the member's month and one past the site's, each refused before the
 * provider is asked, and the door while each month is spent. Needs `--owner`, the engine as
 * `recorder/agent.js` says, and a member who has used the agent this month, as `solution-agent`
 * leaves them.
 */
import { restore, setAgent, STREAMED } from '../agent.js'

const ASK = '/solution-agent/messages'
const HELLO = { request: { max_tokens: 1024, stream: true, messages: [{ role: 'user', content: 'Hello.' }] } }

/** A request of 33 MiB, its one message a long text: past what the engine takes. Made when sent. */
const tooLong = () => Buffer.from(JSON.stringify({ request: { max_tokens: 64, stream: true, messages: [{ role: 'user', content: 'a'.repeat(33 * 1024 * 1024) }] } }))

export default {
  name: 'solution-agent-limits',
  about: "The solution agent's bounds: a request past the size the engine takes, then the door and a message with the member's month spent, then with the site's",
  needs: ['member', 'owner'],
  async run(t) {
    const found = await setAgent(t)
    t.note("The owner turned the agent on with the default limits, then with the member's month at 1 credit, which the member has used, then with the site's month at 1 credit and the member's at 2000.")
    try {
      // Sent as bytes, so the tape keeps its size and not its text.
      await t.call('a message past the size the engine takes', 'POST', ASK, { bytes: tooLong(), headers: { 'content-type': 'application/json', ...STREAMED } })
      await setAgent(t, { limits: { site_month: 20000, member_month: 1 } })
      await t.call("the door, the member's month spent", 'GET', '/solution-agent')
      await t.call("a message past the member's month", 'POST', ASK, { headers: STREAMED, body: HELLO })
      await setAgent(t, { limits: { site_month: 1, member_month: 2000 } })
      await t.call("the door, the site's month spent", 'GET', '/solution-agent')
      await t.call("a message past the site's month", 'POST', ASK, { headers: STREAMED, body: HELLO })
    } finally {
      await restore(t, found)
    }
  },
}
