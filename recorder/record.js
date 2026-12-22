#!/usr/bin/env node
/**
 * Record an engine's answers, scenario by scenario, to `tests/recordings/<scenario>.json`.
 *
 *   node recorder/record.js --base <url> --session <url> [--second <url>] [--engine <words>] [scenario …]
 *
 *   --base          the engine's API route space, as a site is handed it for its `backend` service:
 *                   for a site's engine, the site's own `/_api`, where the engine plans uploads
 *   --session       a URL whose answer signs in the account the scenarios act as; or set
 *                   SDK_RECORD_LOGIN to a sign-in body for the engine's own sign-in
 *   --session-code  or the address of that account, signed in by the code the engine mails it
 *   --second        the same for a second account, which the access scenarios share an entry with
 *                   (or SDK_RECORD_SECOND_LOGIN, or --second-code)
 *   --mailbox       where the engine's mail is read, `{to}` standing for the address
 *   --scope         the organization the engine fixture's foundation is registered in, `@org`
 *                   (`recorder/fixture/`), for the scenarios that write its types
 *   --owner         a URL whose answer signs in an administrator of the engine, whom the
 *                   Solution Owner Console admits. A scenario that needs the engine set a way
 *                   first, such as the solution agent's, sets it through them, on the console's
 *                   routes at that URL's origin. It is opened once for the run, so a link good
 *                   for one use, as the app hands a site's owner, serves every scenario
 *   --engine        what was recorded against, in words, kept on each tape
 *
 *   SDK_RECORD_FACTOR  an account whose second factor is a code, for the scenario that signs one in:
 *                   `{ "username", "password", "totp": "<its base32 secret>" }`
 *
 * With no scenario named, every scenario whose accounts are given runs. Each scenario signs in
 * afresh, but an account signed in by a code, and the owner, once for the run, cleans up what it
 * makes, and writes its tape. An answer the engine refuses is recorded like any other: it is
 * evidence too.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { cookieJar, mailboxOf, scenarioContext, signIn } from './engine.js'
import { scenarios } from './scenarios/index.js'
import { tapeOf } from './tape.js'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'recordings')

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    base: { type: 'string' },
    session: { type: 'string' },
    second: { type: 'string' },
    'session-code': { type: 'string' },
    'second-code': { type: 'string' },
    mailbox: { type: 'string' },
    scope: { type: 'string' },
    owner: { type: 'string' },
    engine: { type: 'string' },
  },
})

if (!values.base) {
  console.error('record: --base names the engine to record (its API route space)')
  process.exit(2)
}
const base = values.base.replace(/\/+$/, '')
const origin = new URL(base).origin
const accounts = {
  member: values.session ? { url: values.session } : values['session-code'] ? { code: values['session-code'] } : jsonEnv('SDK_RECORD_LOGIN'),
  second: values.second ? { url: values.second } : values['second-code'] ? { code: values['second-code'] } : jsonEnv('SDK_RECORD_SECOND_LOGIN'),
}
const mailbox = mailboxOf(values.mailbox)
/** An account whose second factor is a code: its sign-in body and its TOTP secret, kept off every tape. */
const factor = process.env.SDK_RECORD_FACTOR ? JSON.parse(process.env.SDK_RECORD_FACTOR) : null
/** What a scenario may need beside its accounts. */
const has = { mailbox: Boolean(mailbox), fixture: Boolean(values.scope), factor: Boolean(factor), owner: Boolean(values.owner) }
/** Where the engine's administrator sets what it offers: the Solution Owner Console's routes, at their sign-in's origin. */
const ownerBase = values.owner ? `${new URL(values.owner).origin}/admin/api` : null

function jsonEnv(name) {
  return process.env[name] ? { login: JSON.parse(process.env[name]) } : null
}

const unknown = positionals.filter((name) => !scenarios.some((s) => s.name === name))
if (unknown.length) {
  console.error(`record: no scenario named ${unknown.join(', ')}; there are ${scenarios.map((s) => s.name).join(', ')}`)
  process.exit(2)
}
const chosen = positionals.length ? scenarios.filter((s) => positionals.includes(s.name)) : scenarios

await mkdir(OUT, { recursive: true })
let failed = 0
const byCode = {}
// The owner is signed in once for the run: the address that signs them in, such as the one the app
// hands a site's owner for its engine, may be good for one use.
let ownerJar = null
for (const scenario of chosen) {
  const people = scenario.needs.filter((need) => need in accounts)
  const missing = [
    ...people.filter((who) => !accounts[who]).map((who) => `the ${who} account`),
    ...scenario.needs.filter((need) => need in has && !has[need]).map((need) => (need === 'fixture' ? '--scope' : need === 'factor' ? 'SDK_RECORD_FACTOR' : `--${need}`)),
  ]
  if (missing.length) {
    console.log(`– ${scenario.name}: skipped, it needs ${missing.join(' and ')}`)
    continue
  }
  const jars = {}
  try {
    for (const who of people) {
      // A code costs a mail, which the engine throttles: an account signed in by one stays signed
      // in for the run.
      if (accounts[who].code && byCode[who]) {
        jars[who] = byCode[who]
        continue
      }
      jars[who] = cookieJar()
      await signIn(jars[who], { ...accounts[who], base, mailbox })
      if (accounts[who].code) byCode[who] = jars[who]
    }
    const addresses = Object.fromEntries(people.filter((who) => accounts[who].code).map((who) => [who, accounts[who].code]))
    // A sign-in body's fields, for a scenario that confirms who an account is by its password.
    const logins = Object.fromEntries(people.filter((who) => accounts[who].login).map((who) => [who, accounts[who].login]))
    let owner = null
    if (scenario.needs.includes('owner')) {
      if (!ownerJar) {
        const jar = cookieJar()
        await signIn(jar, { url: values.owner })
        ownerJar = jar
      }
      owner = { jar: ownerJar, base: ownerBase }
    }
    const t = scenarioContext({ base, jars, mailbox, scope: values.scope ?? null, addresses, logins, factor, owner })
    await scenario.run(t)
    const tape = {
      scenario: scenario.name,
      about: scenario.about,
      engine: values.engine || `an engine at ${origin}`,
      recorded: new Date().toISOString().slice(0, 10),
      notes: t.notes.length ? t.notes : undefined,
      steps: tapeOf(t.steps, { origin }),
    }
    await writeFile(join(OUT, `${scenario.name}.json`), `${JSON.stringify(tape, null, 2)}\n`)
    console.log(`✓ ${scenario.name}: ${t.steps.length} steps`)
    for (const step of t.steps) console.log(`    ${step.response.status}  ${step.label}`)
  } catch (error) {
    failed += 1
    console.error(`✗ ${scenario.name}: ${error.message}`)
  }
}
process.exit(failed ? 1 : 0)
