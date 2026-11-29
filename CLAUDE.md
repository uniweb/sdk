# CLAUDE.md

`@uniweb/sdk` is a package in the framework scope. See `../CLAUDE.md` for the scope's rules: the
public-repo boundary, ESM with no TypeScript, and releases, which only the maintainers run.

## What this package is

The Solution Development Kit: what a foundation uses to build a site's web app on its Application
Engine, the site's `backend` service. It covers members' sign-in, the entries they make and who may
read them, forms, uploads and rich text, what the site sells, and each member's inbox, in the
developer's words, so a foundation writes no routes, tokens or fetch code. A foundation imports it
as it imports `@uniweb/kit`, bundles it, and keeps only what it uses. On a site without an engine,
it does nothing.

It holds no mock engine, no wire in its exports, no screens, and no site editing.

## Rules that shape every file here

1. **The developer's words, never the wire.** Public names use the docs' words: members, entries,
   access, units, the store, the inbox. What the engine stores and describes passes through as the
   engine sends it (an entry's data, a type's definition, a row as the engine lists it), so a field
   the engine adds reaches a foundation with no release, and nothing a developer's schema named is
   renamed. What the SDK itself makes is camelCase: options, a hook's answer, its states.
2. **Every engine fact lives in one internal module, beside the recorded answer that shows it.** A
   route, parameter, body key, response field or refusal reason used anywhere else is imported from
   there, and nothing in it is exported.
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
    Nothing depends on `@uniweb/kit`. `@uniweb/core` is imported by its bare name only, which a
    foundation leaves for the runtime to supply, so a subpath never bundles a second copy.
11. **Current, never historical.** Code, comments and the README describe the engine as it is, with
    no "until", no former names and no notes about an older engine. What changed, and why, goes in
    commits.
12. **An escape hatch.** `request(method, path, { query, body })` reaches what the SDK doesn't wrap
    yet. It is discouraged, never forbidden.

## Tests

There is no mock. Unit tests replay answers recorded from an engine through the client's `fetch`,
and a recorded answer is the provenance of an engine fact (rule 2). The client's own logic runs
against stubbed answers, and hooks run with React Testing Library over the recorded answers. A live
suite runs the same scenarios against an engine an environment variable names, and is skipped unless
one is named.

## Recording

`pnpm record --base <url> --session <url> [--second <url>] [scenario …]` runs the scenarios in
`recorder/scenarios/` against an engine and writes each one's tape to `tests/recordings/`. `--base`
is the engine's API route space, as a site is handed it for its `backend` service; `--session` is a
URL whose answer signs in the account the scenarios act as (or `SDK_RECORD_LOGIN`, a sign-in body),
and `--second` the same for the account the access scenarios share an entry with.

- **A tape keeps no secret.** No request header, a cookie by its name only, and a password, a code
  or a token by a placeholder (`recorder/tape.js`).
- **Recording again shows only what the engine changed.** Each uuid, instant, row id and the
  engine's origin is a stable stand-in, so a tape recorded twice against one engine is the same
  file, and a diff after recording against a newer engine is the engine's change.
- **A scenario leaves the engine as it found it**, deleting what it made. A refusal is recorded like
  any other answer: it is evidence too.
- **A new engine fact gets a scenario first.** The SDK's code reads a route, a field or a refusal
  only once a tape shows the engine answering it.

## Releasing

Don't bump `version` and don't publish from here. The package is released with the other framework
packages by the maintainers' release script, which derives each version from the package's own
commits. Commit and push, and mark a breaking change in the commit message (`feat!:`, `fix!:`).
