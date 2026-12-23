# The engine fixture

The scenarios that need a site's own engine run against a site made from this directory: a
foundation that defines the two types in `schemas/`, and a site that asks for its `backend`
service with `blueprint.yml` beside its `site.yml`.

- **`note`**: every signed-in member adds one, the team `editors` edits every one, and the team
  `managers` administers every one and reads the payments for them, each once its member confirms
  who they are. It is what the access, team, inbox, gift and change-log scenarios write.
- **`task`**: a list section, `steps`, holding at most one step marked current, each step with a
  section of its own beneath it, `note`, which holds one item; and its labels in French. It is what
  the type scenarios write.
- **`job`**: a field, `state`, that takes one of a set whose choices carry labels, in English and in
  French. It is what the `labelled-choices` scenario reads and writes.
- **`mappings/notes-in.yml`**: an inbound list of notes from a CSV, in the foundation's
  `src/mappings/`, which the site's engine installs with the foundation. `installed-mapping` finds it
  by its name and imports a file through it.
- **`lists`**: a list a member keeps, of `colours`, which a note's `colour` takes its choices from,
  and of `countries`, each holding its `provinces`, which a note's `country` and `province` take
  theirs from. It is what the `choices` and `dependent-choices` scenarios read.
- **`enquiry`**: what a visitor with no account sends, its `name` and `message` marked
  `visitor_fills` and its `status` its staff's. It is what the visitor-request scenario sends.
- **`pack`**: a pack of notes, `notes` a list of references a buyer of the pack reads along
  (`sold_with`), as a course's lessons are. It is what the references scenario deletes around, and
  what the store sells to be read through.

- **`tools/`** and **`agents/`**: the agent tools the solution agent's scenarios send, `lookup_word`,
  `spell_word` and `draw_picture`, and the foundation's two agents: `default`, offering all three,
  and `tutor`, offering `lookup_word`. They go in the foundation's `src/tools/` and `src/agents/`.

To make it, copy `schemas/`, `tools/` and `agents/` into a foundation and `blueprint.yml` into its site, set the site's
`services: { backend: true }`, and publish it in an organization, with a `uniweb` later than 1.44.10:
an earlier one refuses the blueprint's `payments:`. Then, as the site's owner, put the second account
in the team `editors` and a third, with a password, in `managers`, which a blueprint never does: who
is in a team belongs to people. Record with the organization's scope:

```bash
SDK_RECORD_LOGIN='{"username":"<member>","password":"<password>"}' \
pnpm record --base https://<site>/_api --scope @<org> --mailbox '<url with {to}>' \
  --second-code <second's address> team-access inbox units types
```

The second account signs in by a code because it has no password, which is what the team
scenario measures. An engine mails an address only so many codes in an hour, and a recording
spends two of the second account's and one of the member's, so the member signs in by password.

`password-elevation` and `account-name` run as an account with a password that is in the team
`editors` too, signed in by its sign-in body, whose password the first confirms with:

```bash
SDK_RECORD_LOGIN='{"username":"<third>","password":"<password>"}' \
pnpm record --base https://<site>/_api --scope @<org> password-elevation account-name
```

`people` shares one of the member's notes with the second account, both signed in by their sign-in
bodies. The second has given no name, since the tape shows what an entry says of someone who hasn't.

`currencies` reads what the engine says of each currency it can price in: any engine, and any member
signed in to it.

`members` makes a visitor of its own each recording, at a new address, and needs only the
mailbox: `pnpm record --base https://<site>/_api --mailbox '<url with {to}>' members`.

`store` needs the site to sell something. In the Solution Owner Console, the site's owner makes a
store catalog in the site's currency, offering three notes the owner made: one at a price (4900 in
the currency's smallest unit), one free, and one at 1500 that only the team `editors` may buy, its
`who_may_buy` saying "Editors only". They make a pack too, pointing at one more note of theirs, and
offer it free. They make these coupon codes too, one for each answer a
code gets: `SDK-TEN`, 10% off once; `SDK-FIVE-USD`, 500 off in another currency than the store's;
`SDK-LATER`, 10% off from 2099; `SDK-PRIVATE`, 10% off for those on its list, left empty;
`SDK-ONCE-EACH`, 10% off that each account may use once; and `SDK-WITHDRAWN`, made and then
withdrawn. The scenario signs up a buyer of its own each recording, so it needs only the mailbox
and the scope: `pnpm record --base https://<site>/_api --scope @<org> --mailbox '<url with {to}>' store`.
It pays where a buyer would, so it records against an engine that simulates payments, such as one
on a developer's machine with no payment account connected.

`gifts` and `holder-messages` give notes the member makes to the second account, signed in by its
sign-in body (`SDK_RECORD_SECOND_LOGIN`). `gifts` offers one to an address too, and signs up with it,
so it needs the mailbox.

`changes` and `payments` run as the member of `managers`, by their sign-in body, whose password each
confirms with. `changes` needs the second account by its sign-in body as well, and an engine nobody
else is writing to while it records, since it reads the changes of every type. `payments` signs up a
buyer, so it needs the mailbox, and `store`'s site, its store selling a third note by subscription,
9 CAD a month (`charge_kind: subscription`, `recurring_interval: month`):

```bash
SDK_RECORD_LOGIN='{"username":"<manager>","password":"<password>"}' \
SDK_RECORD_SECOND_LOGIN='{"username":"<second>","password":"<password>"}' \
pnpm record --base https://<site>/_api --scope @<org> --mailbox '<url with {to}>' changes payments
```

`solution-agent-tiers` needs `store`'s site, with its model key and the team `Agent users` as
`recorder/agent.js` says, and the team `Note buyers`, which the engine keeps by what its members
hold: a note. The blueprint makes it on a new site. On a site made before it, the owner makes it in
the Solution Owner Console, with that condition. The member must hold no note, so the door names
what would let them in: `pnpm record --base https://<site>/_api --owner '<url>' --scope @<org>
solution-agent-tiers`, with the member as `solution-agent` signs them in.

`integrations` needs the site's owner to connect it to a file in both directions. In the Solution
Owner Console they make two mappings over `note`: one that brings notes in from a CSV (`id`, the
key, then `title` and `body` into `brief.title` and `brief.body`), and one that writes them out to
a CSV (each field read in English). Over each, an integration on the `file` channel, run `manual`,
switched on. Both are run by hand, so every member of the site's engine is then offered both.

`integration-roles` needs a third integration over the same inbound mapping, "Notes for editors",
that names the role it needs, `content_editor`. Its member is an editor: an account with a password
that the owner makes a content editor in the home org. Its second account is a member with no
role. Both sign in by their sign-in bodies (`SDK_RECORD_LOGIN`, `SDK_RECORD_SECOND_LOGIN`).

`pay-in-page` needs a second site made from the fixture, with an engine of its own, whose owner
connects a payment account in its test mode in the Solution Owner Console: its secret and
publishable keys, and its payment notices' secret. On a developer's machine, where the payment
provider can't reach the engine, the notices come through the provider's command-line relay, the
command the engine's Stripe settings name (`listen_command`), and the secret it signs them with is
the one saved, with the relay running whenever a scenario records there. Its store is `store`'s, a
priced note and a free one, with a third note sold by subscription, 9 CAD a month
(`charge_kind: subscription`, `recurring_interval: month`), and a coupon, `SDK-QUARTER`, 25% off,
made once the keys are saved: one made before them isn't listed after. `pay-in-page`'s member is a
buyer who holds none of them, and stays so, since a checkout opened in the page and not paid buys
nothing.

`holders` reads who holds the second site's free note, which two of its members took, a page of
one at a time. Its member is the site's owner, who administers the note: sign them in with
`--session` and the address the app hands the owner to the site's engine, and give `--base` the
engine's own `/api`, where that session is.

`subscription`'s member holds that subscription: they bought it in the page, paying with the
payment provider's test card while the relay ran, so its notices reached the engine. The scenario
ends with the subscription renewing, as it began.

`plan-change` needs a site whose blueprint names a type in `store.one_of`, with a payment account
in test mode and at least two offerings of that type at one interval, such as yearly membership
levels. Its member holds one of them by a subscription bought in the page with the provider's test
card while the relay ran, and its second account holds another as a gift. Both sign in by their
sign-in bodies (`SDK_RECORD_LOGIN`, `SDK_RECORD_SECOND_LOGIN`). A switch the member is already
waiting on is taken back first and put back at the end.

`integration-send` needs an integration that sends by hand: a mapping that writes a `note` as a
JSON document (`title` and `body` from `brief`, read in English), and over it an integration on the
`email` channel, run `manual`, switched on, "Send a note to the office", that mails
`office@example.com`. Its second account is that address's holder: it signs up with the address,
claims the offer the integration mails the address (`POST /offers/claim` with the link's token,
signed in), and leaves the address unsubscribed. Its member is any member of the home org.

`second-factor` signs in an account with a TOTP second factor: one with a password that has
enrolled a factor and confirmed it with its first code. Give it as `SDK_RECORD_FACTOR`, its
sign-in body with the factor's secret beside it, `{ "username", "password", "totp" }`, and the
mailbox, since it signs in by an emailed code too. Its codes are made from the secret as an
authenticator app makes them; none reaches the tape.

`visitor-request` sends through the site's protected address, so the site's host must protect its
forms: its page then names the `requests` service, whose challenge the scenario solves as kit's
forms do. On a developer's machine, start the engine with its sites' forms protected, and publish
the site again. It needs only the mailbox and the scope.

`unit-staff` and `invitations` need a unit under the home org, "Sailing course" (handle
`sailing-course`), which the site's owner makes and administers. Its administrator is the account
with a second factor: the owner invites it to the course, it accepts, and the owner makes it the
course's `unit_admin`. `unit-staff` needs a second account, a member of the home org with no role;
`invitations` signs up the members it invites, and needs the mailbox. Both give the administrator
as `SDK_RECORD_FACTOR`, since it signs in and confirms who it is with its code.

`provider-sign-in` needs no fixture: an engine that offers sign-in through Google and Microsoft,
such as one on a developer's machine with their test clients, and any account signed in there as
its member. It goes as far as the engine answers without the provider's own page, since what
comes after needs a person's account at the provider: a sign-in completed there was measured by
hand, once, and is on no tape.

`factor-reset` resets the password of the account with a second factor (`SDK_RECORD_FACTOR`) to
the one it has, through links mailed to its address, so it needs the mailbox too.

`step-up` needs only the mailbox: it signs up a member of its own, and waits five minutes and
twenty seconds after the sign-in, past the time a sign-in counts as recent on a local engine
(`SDK_RECORD_STEP_UP_WAIT_MS` for an engine that keeps another). The enrollment it is then given is
never finished, so the account keeps no factor.
