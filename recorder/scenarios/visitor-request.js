/**
 * A visitor's request: an entry a visitor with no account sends, made once they confirm it from the
 * link the engine mails them. Sent through the site's protected address with no proof, and with
 * one; sent again at once; a proof used twice; confirmed from the link, and the link once used; and
 * refused for a field the type keeps for its staff, and for a type that takes no requests.
 *
 * On a site whose host protects its forms: its page names the `requests` service, an endpoint and
 * a challenge on the host and a confirm on the engine, which this reads as a site's page does. Each
 * send carries the proof of work kit's forms send, solved from a fresh challenge (`@uniweb/kit/proof`);
 * neither the challenge nor the proof reaches the tape. On the engine fixture's `enquiry`, whose
 * `name` and `message` a visitor fills and whose `status` is its staff's (`recorder/fixture/`). Each
 * recording sends from addresses of its own. A confirmed request makes an entry the system owns,
 * which no member deletes, so each stays on the engine.
 */
import { fetchProof } from '@uniweb/kit/proof'

const LINK = /(https?:\/\/[^\s]+[?&]request=[A-Za-z0-9._~%-]+)/

/** The site's `requests` row, as the page a visitor lands on names it. */
async function requestsOf(site) {
  const html = await (await fetch(site)).text()
  const at = html.indexOf('"requests":')
  if (at < 0) return null
  const row = JSON.parse(html.slice(at + 11, html.indexOf('}', at) + 1))
  return { endpoint: new URL(row.endpoint, site).href, challenge: new URL(row.challenge, site).href, confirm: new URL(row.confirm, site).href }
}

export default {
  name: 'visitor-request',
  about: "A visitor sends a request with no account, through the site's protected address, and confirms it from the mailed link",
  needs: ['mailbox', 'fixture'],
  async run(t) {
    const ENQUIRY = `${t.scope}/enquiry`
    const site = new URL(t.base).origin
    const requests = await requestsOf(site)
    if (!requests) return t.note('The site names no requests service: its host protects no forms.')
    const email = t.address('visitor')
    const form = (data, type = ENQUIRY, to = email) => ({ type, data, email: to })
    const send = async (label, body, proof) =>
      t.call(label, 'POST', null, { as: 'anonymous', url: requests.endpoint, body, headers: proof ? { 'X-Proof': proof } : {} })
    const fresh = () => fetchProof(requests.challenge)
    const asked = form({ brief: { name: 'Ada Visitor', message: 'Do you rent boats by the day?' } })

    await send('a request with no proof', asked)
    const seen = await t.mailbox.seen(email)
    const proof = await fresh()
    await send("a visitor's request, sent", asked, proof)
    await send('the same proof, sent again', asked, proof)
    await send('the same request, sent again at once', asked, await fresh())
    const link = new URL(await t.mailbox.mailed(email, LINK, { seen }))
    t.note(`The link that confirms a request: the site's ${link.pathname} with ?request=<token>`)
    const token = link.searchParams.get('request')
    const confirm = (label) => t.call(label, 'POST', null, { as: 'anonymous', url: requests.confirm, body: { token } })
    await confirm('the request, confirmed from the link')
    await confirm('the link again, once used')
    await send('a request filling a field the type keeps for its staff', form({ brief: { name: 'Ada Visitor', status: 'done' } }, ENQUIRY, t.address('staff')), await fresh())
    await send('a request for a type that takes none', form({ brief: { title: 'A note' } }, `${t.scope}/note`, t.address('closed')), await fresh())
  },
}
