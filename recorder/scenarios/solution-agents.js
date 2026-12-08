/**
 * One of a foundation's agents, by its name: the door and a message to the tutor, both refused for an
 * agent the foundation doesn't declare, and a conversation saved with the tutor among the member's.
 * Needs `--owner`, and the engine as `recorder/agent.js` says, its site's foundation declaring the
 * fixture's agents `default` and `tutor` (`recorder/fixture/`).
 */
import { AN_HOUR, restore, setAgent, STREAMED } from '../agent.js'

const ASK = '/solution-agent/messages'
const CONVERSATION = '@uniweb/conversation'
const asking = (agent, content) => ({ agent, request: { max_tokens: 1024, stream: true, cache_control: AN_HOUR, messages: [{ role: 'user', content }] } })

export default {
  name: 'solution-agents',
  about: "One of a foundation's agents by its name: the door, a message, an undeclared agent, and a conversation saved with it",
  needs: ['member', 'owner'],
  async run(t) {
    const found = await setAgent(t, {}, 'tutor')
    t.note('The owner turned the site\'s agent on, and the tutor, admitting the team Agent users, offering lookup_word, with instructions of their own.')
    const uuid = t.uuid()
    try {
      await t.call('the door, to the tutor', 'GET', '/solution-agent', { query: { agent: 'tutor' } })
      await t.call('the door, to an agent the foundation does not declare', 'GET', '/solution-agent', { query: { agent: 'nobody' } })
      await t.call('a message to the tutor, streamed', 'POST', ASK, { headers: STREAMED, body: asking('tutor', 'Name one fish that lives on a coral reef.') })
      await t.call('a message to an agent the foundation does not declare', 'POST', ASK, { headers: STREAMED, body: asking('nobody', 'Hello.') })
      await t.call('a conversation with the tutor begun', 'POST', '/entities', {
        query: { model: CONVERSATION },
        body: { uuid, items: [{ section: 'brief', data: { title: 'Reef fish', agent: 'solution', solution_agent: 'tutor' } }] },
      })
      await t.call('the member’s conversations, the tutor’s among them', 'GET', '/entities', { query: { model: CONVERSATION, locale: 'en', scope: 'mine', limit: 50 } })
    } finally {
      await t.call('the conversation with the tutor removed', 'DELETE', `/entities/${uuid}`)
      await restore(t, found)
    }
  },
}
