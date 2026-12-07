/**
 * The solution agent's bounds: a request past the size the engine takes, as a long conversation
 * grows to; a long message the rest of the member's month holds, what it is charged, and what it is
 * charged sent again at once, its cache warm; a long message cached for an hour, and what that is
 * charged; then a message past the member's month and one past the site's, each refused before the
 * provider is asked, and the door while each month is spent. Needs `--owner`, the engine as
 * `recorder/agent.js` says, and a member who has used the agent this month, as `solution-agent`
 * leaves them.
 */
import { AN_HOUR, restore, setAgent, STREAMED } from '../agent.js'

const ASK = '/solution-agent/messages'
const HELLO = { request: { max_tokens: 1024, stream: true, messages: [{ role: 'user', content: 'Hello.' }] } }

/** A request of 33 MiB, its one message a long text: past what the engine takes. Made when sent. */
const tooLong = () => Buffer.from(JSON.stringify({ request: { max_tokens: 64, stream: true, messages: [{ role: 'user', content: 'a'.repeat(33 * 1024 * 1024) }] } }))

/**
 * A request of about 200 KB, its one message a long text, as a long conversation is, sent as no
 * other was: its text begins with a new uuid, so nothing of it is cached yet. Made when sent.
 */
const long = (uuid) => Buffer.from(JSON.stringify({ request: { max_tokens: 16, stream: true, messages: [{ role: 'user', content: `${uuid} ${'The reef. '.repeat(20000)}` }] } }))

/** A request of about 55 KB, sent as no other was, asking the provider to cache it for an hour. */
const keptAnHour = (uuid) =>
  Buffer.from(
    JSON.stringify({ request: { max_tokens: 16, stream: true, cache_control: AN_HOUR, messages: [{ role: 'user', content: `${uuid} ${'The coral. '.repeat(5000)}` }] } }),
  )

export default {
  name: 'solution-agent-limits',
  about:
    "The solution agent's bounds: a request past the size the engine takes, a long message within the member's month and again at once, one cached for an hour, then the door and a message with the member's month spent, then with the site's",
  needs: ['member', 'owner'],
  async run(t) {
    const found = await setAgent(t)
    t.note(
      "The owner turned the agent on with the default limits, then with the member's month at 300 credits more than they had used, then at 2000 again, then at 1 credit, which the member has used, then with the site's month at 1 credit and the member's at 2000.",
    )
    try {
      // Sent as bytes, so the tape keeps its size and not its text.
      await t.call('a message past the size the engine takes', 'POST', ASK, { bytes: tooLong(), headers: { 'content-type': 'application/json', ...STREAMED } })
      const door = await t.call('the door, before a long message', 'GET', '/solution-agent')
      const used = door.body?.credits?.used
      if (!Number.isInteger(used)) throw new Error(`the door named no credits used: ${JSON.stringify(door.body)}`)
      await setAgent(t, { limits: { site_month: 20000, member_month: used + 300 } })
      const conversation = long(t.uuid())
      await t.call("a long message, within the rest of the member's month", 'POST', ASK, { bytes: conversation, headers: { 'content-type': 'application/json', ...STREAMED } })
      await t.call('the same long message again, at once', 'POST', ASK, { bytes: conversation, headers: { 'content-type': 'application/json', ...STREAMED } })
      await setAgent(t)
      await t.call('a long message cached for an hour', 'POST', ASK, { bytes: keptAnHour(t.uuid()), headers: { 'content-type': 'application/json', ...STREAMED } })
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
