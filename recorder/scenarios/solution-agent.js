/**
 * A member's conversation with the solution agent, on the owner's key: the door as it answers
 * each viewer; a message answered whole and streamed; a turn the model answers with a call to the
 * owner's one tool, and the turns that send the tool's answer back with the reply as it streamed:
 * an answer, an error, and a result with the member's words after it; the same call with the tool's
 * input streamed as the model writes it; thinking summarized, and the reply sent back with its
 * thinking; a lower effort; a PNG, a JPEG, a PDF and a text sent with a message, each picture after
 * the line that names it, as a conversation sends one; a reply cut off at its bound; and each
 * refusal a page meets. Needs `--owner`, and the engine as `recorder/agent.js` says.
 *
 * Every message but the first streams, as a page streams what a member waits on. The model's
 * words differ each recording: what the engine answers around them is what the tape shows.
 */
import { attachedLine } from '../../src/attachments.js'
import { AN_HOUR, BLUE_JPEG, LOOKUP, OFF_THE_LIST, STREAMED, pdfOf, replyOf, restore, setAgent, squareOf } from '../agent.js'

const ASK = '/solution-agent/messages'

/**
 * A request of one message from the member, streamed unless it says otherwise, kept cached for an
 * hour as a conversation's every call is.
 */
const asking = (content, more = {}) => ({ request: { max_tokens: 1024, stream: true, cache_control: AN_HOUR, messages: [{ role: 'user', content }], ...more } })

export default {
  name: 'solution-agent',
  about: "A member's conversation with the solution agent: the door, messages whole and streamed, a tool's round, thinking, files, a reply cut off, and the refusals",
  needs: ['member', 'second', 'owner'],
  async run(t) {
    const found = await setAgent(t)
    t.note('The owner turned the agent on with a model key, admitting the team Agent users (the member, not the second), offering lookup_word, with instructions of their own, the default model and the default limits.')
    t.note("The model's words, the ids of its messages and tool calls, and the tokens counted differ each recording.")
    try {
      await t.call('the door, to a member the owner admitted', 'GET', '/solution-agent')
      await t.call('the door, to a member the owner did not admit', 'GET', '/solution-agent', { as: 'second' })
      await t.call('the door, to a visitor not signed in', 'GET', '/solution-agent', { as: 'anonymous' })

      await t.call('a message, answered whole', 'POST', ASK, { body: asking('Name one fish that lives on a coral reef.', { stream: false }) })
      await t.call('a message, streamed', 'POST', ASK, { headers: STREAMED, body: asking('Name one fish that lives on a coral reef.') })

      // A turn the model answers with a tool call, then the turn that answers the call, the reply
      // sent back as it streamed, its thinking included.
      const system = 'You help the instructors of a diving school with their course notes.'
      const asked = { role: 'user', content: [{ type: 'text', text: "What does our glossary say a 'reef' is? Look it up." }] }
      const first = await t.call('a message the model answers with a tool call, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: { request: { max_tokens: 2048, stream: true, cache_control: AN_HOUR, system, tools: [LOOKUP], messages: [asked] } },
      })
      const reply = replyOf(first.body)
      const call = reply.content.find((block) => block.type === 'tool_use')
      if (!call) throw new Error(`the model answered without a tool call (${reply.stop_reason})`)
      const answered = (result, more = []) => ({
        request: {
          max_tokens: 2048,
          stream: true,
          cache_control: AN_HOUR,
          system,
          tools: [LOOKUP],
          messages: [asked, { role: 'assistant', content: reply.content }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, ...result }, ...more] }],
        },
      })
      await t.call("the tool's answer, streamed", 'POST', ASK, { headers: STREAMED, body: answered({ content: 'reef: a ridge of rock, sand or coral near the surface of the sea.' }) })
      await t.call("the tool's answer, an error, streamed", 'POST', ASK, {
        headers: STREAMED,
        body: answered({ content: 'Refused (forbidden): the glossary is closed to this member.', is_error: true }),
      })
      // A member who stopped the work and wrote again: their words after the tool's result, in one turn.
      await t.call("the tool's answer with the member's words after it, streamed", 'POST', ASK, {
        headers: STREAMED,
        body: answered({ content: 'Not run: the member stopped the work before it ran.', is_error: true }, [{ type: 'text', text: 'Never mind the glossary: just say it in one line.' }]),
      })

      // The tool marked to stream its input as the model writes it, as a long input is sent.
      await t.call('a message the model answers with a tool call, its input streamed as written', 'POST', ASK, {
        headers: STREAMED,
        body: { request: { max_tokens: 2048, stream: true, cache_control: AN_HOUR, system, tools: [{ ...LOOKUP, eager_input_streaming: true }], messages: [asked] } },
      })

      const thinking = { type: 'adaptive', display: 'summarized' }
      const depth = { role: 'user', content: [{ type: 'text', text: 'Is 30 metres a safe depth for a beginner?' }] }
      const thought = await t.call('a message with its thinking summarized, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: { request: { max_tokens: 1024, stream: true, cache_control: AN_HOUR, thinking, messages: [depth] } },
      })
      // The reply goes back as it came, its thinking and the thinking's signature included.
      await t.call('a message after a reply with its thinking, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: {
          request: {
            max_tokens: 1024,
            stream: true,
            cache_control: AN_HOUR,
            thinking,
            messages: [depth, { role: 'assistant', content: replyOf(thought.body).content }, { role: 'user', content: [{ type: 'text', text: 'And for an advanced diver?' }] }],
          },
        },
      })
      await t.call('a message at a lower effort, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: asking('Name one fish that lives on a coral reef.', { output_config: { effort: 'low' } }),
      })

      await t.call('a message with a picture, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: asking([
          { type: 'text', text: attachedLine('square.png') },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: squareOf(32, [220, 30, 30]) } },
          { type: 'text', text: 'What colour is this square?' },
        ]),
      })
      await t.call('a message with a JPEG picture, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: asking([
          { type: 'text', text: attachedLine('square.jpg') },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: BLUE_JPEG } },
          { type: 'text', text: 'What colour is this square?' },
        ]),
      })
      await t.call('a message with a PDF, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: asking([
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfOf('Coral grows about one centimetre a year.') }, title: 'notes.pdf' },
          { type: 'text', text: 'How fast does coral grow, by this note?' },
        ]),
      })
      await t.call('a message with a text, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: asking([
          { type: 'document', source: { type: 'text', media_type: 'text/plain', data: 'Dive plan: descend to 12 m, stay 30 minutes, ascend at 9 m a minute.' }, title: 'plan.txt' },
          { type: 'text', text: 'How deep is this dive?' },
        ]),
      })
      await t.call('a message cut off at its bound, streamed', 'POST', ASK, {
        headers: STREAMED,
        body: asking('Describe a coral reef in three sentences.', { max_tokens: 16 }),
      })

      await t.call('a message offering a tool the owner does not', 'POST', ASK, { headers: STREAMED, body: asking('Hello.', { tools: [LOOKUP, OFF_THE_LIST] }) })
      await t.call('a message naming a model the owner did not choose', 'POST', ASK, { headers: STREAMED, body: asking('Hello.', { model: 'claude-opus-5-5' }) })
      await t.call('a message forcing a tool', 'POST', ASK, {
        headers: STREAMED,
        body: asking('Look up reef.', { tools: [LOOKUP], tool_choice: { type: 'tool', name: LOOKUP.name } }),
      })
      await t.call('a message with a key the door does not take', 'POST', ASK, { headers: STREAMED, body: asking('Hello.', { temperature: 0 }) })
      await t.call('a message with no messages', 'POST', ASK, { headers: STREAMED, body: { request: { max_tokens: 64, stream: true, messages: [] } } })
      await t.call('a message from a member the owner did not admit', 'POST', ASK, { as: 'second', headers: STREAMED, body: asking('Hello.') })
      await t.call('a message from a visitor not signed in', 'POST', ASK, { as: 'anonymous', headers: STREAMED, body: asking('Hello.') })

      await t.call('the door, after the messages', 'GET', '/solution-agent')
    } finally {
      await restore(t, found)
    }
  },
}
