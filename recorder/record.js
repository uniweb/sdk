#!/usr/bin/env node
/**
 * Record an engine's answers, scenario by scenario, to `tests/recordings/<scenario>.json`.
 *
 *   node recorder/record.js --base <url> --session <url> [--second <url>] [--engine <words>] [scenario …]
 *
 *   --base     the engine's API route space, as a site is handed it for its `backend` service
 *   --session  a URL whose answer signs in the account the scenarios act as; or set
 *              SDK_RECORD_LOGIN to a sign-in body for the engine's own sign-in
 *   --second   the same for a second account, which the access scenarios share an entry with
 *              (or SDK_RECORD_SECOND_LOGIN)
 *   --engine   what was recorded against, in words, kept on each tape
 *
 * With no scenario named, every scenario whose accounts are given runs. Each scenario signs in
 * afresh, cleans up what it makes, and writes its tape. An answer the engine refuses is
 * recorded like any other: it is evidence too.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { cookieJar, scenarioContext, signIn } from './engine.js'
import { scenarios } from './scenarios/index.js'
import { tapeOf } from './tape.js'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'recordings')

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    base: { type: 'string' },
    session: { type: 'string' },
    second: { type: 'string' },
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
  member: values.session ? { url: values.session } : jsonEnv('SDK_RECORD_LOGIN'),
  second: values.second ? { url: values.second } : jsonEnv('SDK_RECORD_SECOND_LOGIN'),
}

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
for (const scenario of chosen) {
  const missing = scenario.needs.filter((who) => !accounts[who])
  if (missing.length) {
    console.log(`– ${scenario.name}: skipped, it needs the ${missing.join(' and ')} account`)
    continue
  }
  const jars = {}
  try {
    for (const who of scenario.needs) {
      jars[who] = cookieJar()
      await signIn(jars[who], { ...accounts[who], base })
    }
    const t = scenarioContext({ base, jars })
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
