/**
 * The solution agent while its owner has it off: the door says so, and a message is refused.
 * Needs `--owner`, and the engine as `recorder/agent.js` says.
 */
import { restore, setAgent, STREAMED } from '../agent.js'

export default {
  name: 'solution-agent-off',
  about: 'The solution agent while its owner has it off: the door, and a message refused',
  needs: ['member', 'owner'],
  async run(t) {
    const found = await setAgent(t, { enabled: false })
    t.note('The owner holds a model key and admits the team Agent users, the member in it, with the agent off.')
    try {
      await t.call('the door, while the owner has it off', 'GET', '/solution-agent')
      await t.call('a message, while the owner has it off', 'POST', '/solution-agent/messages', {
        headers: STREAMED,
        body: { request: { max_tokens: 1024, stream: true, messages: [{ role: 'user', content: 'Hello.' }] } },
      })
    } finally {
      await restore(t, found)
    }
  },
}
