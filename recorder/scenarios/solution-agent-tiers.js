/**
 * An agent sold to a site's members, in tiers: the tutor's door to a member the owner's team of
 * buyers would admit, which names what would let them in, then to a member admitted, whose month is
 * the member's limit, with the buyers' team given more, which names what would raise it. Needs
 * `--owner`, the engine as `recorder/agent.js` says, on a site made from the fixture whose store
 * sells its notes as `store` says, and a team `Note buyers` the engine keeps by what its members
 * hold, a note, with the member not in it (`recorder/fixture/`).
 */
import { BUYERS, restore, setAgent } from '../agent.js'

export default {
  name: 'solution-agent-tiers',
  about: "An agent sold to members in tiers: the door names what would let a member in, then what would raise their month",
  needs: ['member', 'owner', 'fixture'],
  async run(t) {
    const found = await setAgent(t, {}, 'tutor')
    const buyers = found.team_choices.find((choice) => choice.name === BUYERS)
    if (!buyers) throw new Error(`no team named "${BUYERS}": make one the engine keeps by holding a note, without the member (recorder/fixture/)`)
    try {
      await setAgent(t, { who: { teams: [buyers.uuid], role: null } }, 'tutor')
      t.note(`The owner admitted only ${BUYERS} to the tutor.`)
      await t.call('the door to the tutor, to a member its buyers would admit', 'GET', '/solution-agent', { query: { agent: 'tutor' } })
      await setAgent(t, { limits: { member_month: 2000, member_month_by_team: { [buyers.uuid]: 4000 } } }, 'tutor')
      t.note(`The owner admitted Agent users to the tutor again, at 2000 credits a member's month, and 4000 for ${BUYERS}.`)
      await t.call('the door to the tutor, to a member admitted, whose month buying would raise', 'GET', '/solution-agent', { query: { agent: 'tutor' } })
    } finally {
      await restore(t, found)
    }
  },
}
