import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { scenarios } from '../recorder/scenarios/index.js'

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'recordings')
const files = readdirSync(DIR).filter((f) => f.endsWith('.json'))

describe('the recordings', () => {
  it('hold one tape for each scenario, and none for a scenario that is gone', () => {
    expect(files.map((f) => f.replace(/\.json$/, '')).sort()).toEqual(scenarios.map((s) => s.name).sort())
  })

  for (const file of files) {
    const text = readFileSync(join(DIR, file), 'utf8')
    const tape = JSON.parse(text)

    it(`${file}: each step is a request and the engine's answer`, () => {
      expect(tape.scenario).toBe(file.replace(/\.json$/, ''))
      expect(tape.steps.length).toBeGreaterThan(0)
      for (const step of tape.steps) {
        expect(typeof step.label).toBe('string')
        expect(step.request.method).toMatch(/^(GET|POST|PUT|PATCH|DELETE)$/)
        // A route under the base, or an address the engine gave, such as where a file's bytes go.
        if (step.request.url !== undefined) expect(step.request.url.startsWith('{origin')).toBe(true)
        else expect(step.request.path.startsWith('/')).toBe(true)
        expect(Number.isInteger(step.response.status)).toBe(true)
      }
    })

    it(`${file}: holds no cookie's value and no address of the engine it was recorded against`, () => {
      expect(text).not.toMatch(/"cookie"/i)
      expect(text).not.toMatch(/=[A-Za-z0-9%._-]{16,};/)
      expect(text).not.toMatch(/https?:\/\/(localhost|127\.0\.0\.1)/)
      expect(text).not.toMatch(/\.localhost\b/)
      for (const step of tape.steps) {
        for (const name of step.response.headers['set-cookie'] || []) expect(name).not.toContain('=')
      }
    })
  }
})
