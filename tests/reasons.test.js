import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ACCESS_REASON, ACCOUNT_REASON, AGENT_REASON, COUPON_REASON, STORE_REASON } from '../src/index.js'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'recordings')
const tapes = readdirSync(DIR)
  .filter((name) => name.endsWith('.json'))
  .map((name) => JSON.parse(readFileSync(join(DIR, name), 'utf8')))

/** Every reason and cause an answer on a tape names. */
const named = new Set(
  tapes.flatMap((tape) => tape.steps.flatMap(({ response }) => [response.body?.reason, response.body?.cause].filter((v) => typeof v === 'string'))),
)

describe('the words of a refusal', () => {
  it.each([
    ['ACCESS_REASON', ACCESS_REASON],
    ['ACCOUNT_REASON', ACCOUNT_REASON],
    ['AGENT_REASON', AGENT_REASON],
    ['STORE_REASON', STORE_REASON],
    ['COUPON_REASON', COUPON_REASON],
  ])('%s names only reasons a tape shows an engine answering', (_, reasons) => {
    for (const reason of Object.values(reasons)) expect(named, reason).toContain(reason)
  })

  it('are fixed', () => {
    expect([ACCESS_REASON, ACCOUNT_REASON, AGENT_REASON, STORE_REASON, COUPON_REASON].every((reasons) => Object.isFrozen(reasons))).toBe(true)
  })
})
