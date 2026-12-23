# CLAUDE.md

`@uniweb/sdk` is one of the Uniweb framework's packages. It is ESM only, with no TypeScript and no
build step: it ships its `src` as written, so every export carries complete JSDoc. It runs on Node
22.12 or later, and its tests run with `pnpm test`.

## What this package is

The Solution Development Kit: what a foundation uses to build a site's web app on its Application
Engine, the site's `backend` service. It covers members' sign-in, the entries they make and who may
read them, forms, uploads and rich text, what the site sells, each member's inbox, and the site's
agent, in the developer's words, so a foundation writes no routes, tokens or fetch code. A foundation imports it
as it imports `@uniweb/kit`, bundles it, and keeps only what it uses. On a site without an engine,
it does nothing.

It grows by what a foundation would otherwise write for itself. A route a foundation has to call
through `request()` is one the SDK should offer, and so is the code every solution writes the same way
around an answer: reading every page of a list, turning the day someone picked into the moment the
engine compares, reading a list again after a change to it. What a solution means by the answer, and
how it words and draws it, stays the solution's.

It holds no mock engine, no wire in its exports, and no site editing. A ready-made screen, such as
the agent panel (`@uniweb/sdk/agent-panel`), is an entry point of its own, which a foundation
bundles only where it imports it. It is drawn with Tailwind and kit's theme tokens, so it takes the
site's theme, brings no words (each is the foundation's, as a prop, and with none it shows a symbol or
nothing; `tests/agent-panel.test.jsx` holds it), and is made of parts a foundation can place apart or
replace. Its stylesheet only has Tailwind read the screen's own files.

## Rules that shape every file here

1. **The developer's words, never the wire.** Public names use the docs' words: members, entries,
   access, units, the store, the inbox. What the engine stores and describes passes through as the
   engine sends it (an entry's data, a type's definition, a row as the engine lists it), so a field
   the engine adds reaches a foundation with no release, and nothing a developer's schema named is
   renamed. What the SDK itself makes is camelCase: options, a hook's answer, its states.
2. **Every engine fact lives in one internal module, `src/engine.js`, beside the recorded answer
   that shows it.** A route, parameter, body key, response field or refusal reason used anywhere
   else is imported from there, and nothing in it is exported. The words of a refusal a page puts to
   a person (`ACCOUNT_REASON`, `STORE_REASON`, `COUPON_REASON`, `AGENT_REASON`) are exported from
   `src/reasons.js`, built from it. One fact is elsewhere: the parameters of a mailed link are in
   `src/mailed-link.js`, which every public page of a site with an app carries and which so imports
   nothing (`tests/entry-points.test.js`).
3. **With no engine, nothing happens.** No request leaves, the session is `anonymous` at once, every
   read answers `absent`, and every action refuses with `disabled`.
4. **The address is read, never made.** `resolveService(website, 'backend')` is its only source, and
   the base is the engine's route space: `${base}${route}`. The build claims `backend` for a
   foundation from that call surviving in its bundle, as it claims every service.
5. **A foundation's own type is `@/x`.** The hooks and functions name it in full in the calling
   foundation's copy of this package, with the scope its build stamped (`__FOUNDATION_SCOPE__`), as
   the engine holds it, and the client takes names in full. A foundation with no scope yet sends
   `@/x` as written, as its blueprint goes to the engine. Outside a Uniweb build, `@/x` is refused
   rather than guessed.
6. **The client is the site's, held on its graph.** A site has one client, in `uniweb.api`, the slot
   `@uniweb/core` declares for it. Whichever copy of this package needs it first makes it, and every
   other copy on the page uses it. It lasts the whole visit, since the singleton is made once and
   every page renders on it. A host that renders several sites in one process has a singleton for
   each. Nothing is held in a module variable. The client holds the site's state and the request;
   every operation is a function of its own module, so a foundation bundles only what it imports.
7. **The page a visit lands on is prerendered with its signed-in parts as `loading`.** No read runs
   on the host. The browser asks once the page is live, and the client keeps the answers for the
   pages after.
8. **One word for each state.** A read answers `loading`, `ready`, `absent`, `forbidden`, `none` or
   `error`. An action answers `idle`, `working`, `done` or `error`. The session is `loading` until
   the engine answers, then `anonymous` or `authenticated`.
9. **One error.** Every failure is a `UniwebError` with a `kind`, a `reason` when the engine names
   one, and the values it carries in `extensions`. A developer branches on `kind` and `reason`,
   never on `detail`, which is prose.
10. **No React in the client.** `@uniweb/sdk/client` imports none, and each hook is thin over it.
    Nothing depends on `@uniweb/kit` but `@uniweb/kit/proof`, the proof of work a protected form
    sends, which imports no React and which kit's own forms send too, and the agent panel, which
    draws the agent's words with kit's `Prose` and merges classes with its `cn`. `@uniweb/core` is imported
    by its bare name only, which a foundation leaves for the runtime to supply, so a subpath never
    bundles a second copy.
11. **Current, never historical.** Code, comments and the README describe the engine as it is, with
    no "until", no former names and no notes about an older engine. What changed, and why, goes in
    commits.
12. **An escape hatch.** `request(method, path, { query, body })` reaches what the SDK doesn't wrap
    yet. It is discouraged, never forbidden.

## Tests

There is no mock. Unit tests replay answers recorded from an engine through the client's `fetch`
(`tests/replay.js`), each request checked against the one the tape recorded, and a recorded answer
is the provenance of an engine fact (rule 2): `tests/reasons.test.js` holds each exported reason to
a tape. Hooks run with React Testing Library over the same answers. What an engine answers today is
measured by recording again (below): a tape that changes is the engine's change.

## Recording

`pnpm record --base <url> [options] [scenario …]` runs the scenarios in `recorder/scenarios/`
against an engine and writes each one's tape to `tests/recordings/`. `recorder/record.js` describes
every option:

- `--base`: the engine's API route space, as a site is handed it for its `backend` service. For a
  site's engine that is the site's own `/_api` (`https://<site>/_api`, or the dev server's under
  `uniweb dev`, which forwards it), and the engine plans each upload there: recorded at the engine's
  own address instead, a scenario's upload is refused.
- `--session` (a URL whose answer signs the account in), `--session-code` (its address, signed in by
  the code the engine mails it) or `SDK_RECORD_LOGIN` (a sign-in body): the account the scenarios
  act as. `--second`, `--second-code` and `SDK_RECORD_SECOND_LOGIN` give the second account, which
  entries are shared with.
- `--mailbox`: where the engine's mail is read, `{to}` standing for the address.
- `--scope`: the organization the fixture's foundation is registered in, for the scenarios that
  write its types. `recorder/fixture/README.md` says how to make the fixture and what each scenario
  needs of it.
- `--owner`: a URL whose answer signs in an administrator of the engine, whom the Solution Owner
  Console admits. A scenario that needs the engine set a way first, such as the solution agent's,
  sets it through them and puts back what it found; that setting is no step of the tape, which says
  in a note what was set. `recorder/agent.js` says what the agent's scenarios need set by hand.
- `--engine`: what was recorded against, in words, kept on each tape.
- `SDK_RECORD_FACTOR`: an account whose second factor is a code, for the scenario that signs one in:
  its sign-in body and its TOTP secret, `{ "username", "password", "totp" }`.

Every tape and scenario keeps four rules:

- **A tape keeps no secret.** No request header, a cookie by its name only, and a password, a code
  or a token by a placeholder (`recorder/tape.js`).
- **Recording again shows only what the engine changed.** Each uuid, instant, row id and the
  engine's origin is a stable stand-in, so a tape recorded twice against one engine is the same
  file, and a diff after recording against a newer engine is the engine's change.
- **A scenario leaves the engine as it found it**, deleting what it made, in a `finally` where a
  step may fail. An account it signs up stays, since an account can't be deleted. A refusal is
  recorded like any other answer: it is evidence too.
- **A new engine fact gets a scenario first.** The SDK's code reads a route, a field or a refusal
  only once a tape shows the engine answering it.

## Releasing

Don't bump `version` and don't publish from here. The package is released with the other framework
packages by the maintainers' release script, which derives each version from the package's own
commits. Commit and push, and mark a breaking change in the commit message (`feat!:`, `fix!:`).
