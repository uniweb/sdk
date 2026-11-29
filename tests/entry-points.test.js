import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const IMPORT = /^\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/gm

/** Every module an entry point reaches, with the packages each imports. */
function graph(entry) {
  const seen = new Map()
  const visit = (file) => {
    if (seen.has(file)) return
    const packages = []
    seen.set(file, packages)
    for (const [, specifier] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      if (specifier.startsWith('.')) visit(resolve(dirname(file), specifier))
      else packages.push(specifier)
    }
  }
  visit(join(ROOT, entry))
  return seen
}

const packagesOf = (entry) => [...new Set([...graph(entry).values()].flat())].sort()

describe('the entry points', () => {
  it('give the functions with no React at @uniweb/sdk/client', () => {
    expect(packagesOf(manifest.exports['./client'])).toEqual(['@uniweb/core', '@uniweb/schemas/refs'])
  })

  it('give the hooks over the same functions at @uniweb/sdk', () => {
    expect(packagesOf(manifest.exports['.'])).toEqual(['@uniweb/core', '@uniweb/schemas/refs', 'react'])
  })

  it('reach core by its bare name only, so a foundation bundles no second core', () => {
    const everything = [...graph(manifest.exports['.']).values()].flat()
    expect(everything.filter((name) => name.startsWith('@uniweb/core/'))).toEqual([])
  })
})
