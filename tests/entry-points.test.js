import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const IMPORT = /^\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/gm
const LAZY = /\bimport\(\s*['"]([^'"./][^'"]*)['"]\s*\)/g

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
    expect(packagesOf(manifest.exports['./client'])).toEqual(['@uniweb/core', '@uniweb/kit/proof', '@uniweb/schemas/refs', '@uniweb/schemas/rich-text-length'])
  })

  it('give the hooks over the same functions at @uniweb/sdk', () => {
    expect(packagesOf(manifest.exports['.'])).toEqual(['@uniweb/core', '@uniweb/kit/proof', '@uniweb/schemas/refs', '@uniweb/schemas/rich-text-length', 'react'])
  })

  it('give the upload preparation at @uniweb/sdk/media alone, over no package at all', () => {
    expect(packagesOf(manifest.exports['./media'])).toEqual([])
  })

  it('give the rich-text editor at @uniweb/sdk/rich-text alone, over TipTap and the stored vocabulary', () => {
    expect(packagesOf(manifest.exports['./rich-text'])).toEqual([
      '@tiptap/core',
      '@tiptap/react',
      '@tiptap/starter-kit',
      '@uniweb/content-reader/vocabulary',
      '@uniweb/schemas/rich-text-length',
      'react',
    ])
  })

  it('give the entry tools and the helpers for agent tools at @uniweb/sdk/tools, with no React, loading the Markdown reader and writer when first used', () => {
    expect(packagesOf(manifest.exports['./tools'])).toEqual(['@uniweb/core', '@uniweb/schemas/refs', '@uniweb/schemas/rich-text-length'])
    const loaded = [...graph(manifest.exports['./tools']).keys()].flatMap((file) => [...readFileSync(file, 'utf8').matchAll(LAZY)].map(([, name]) => name))
    expect(loaded.sort()).toEqual(['@uniweb/content-reader', '@uniweb/content-reader/vocabulary', '@uniweb/content-writer'])
  })

  it('give the agent panel at @uniweb/sdk/agent-panel alone, drawn with kit, over none of the hooks', () => {
    expect(packagesOf(manifest.exports['./agent-panel'])).toEqual(['@uniweb/core', '@uniweb/kit', 'react'])
    const files = [...graph(manifest.exports['./agent-panel']).keys()].map((file) => file.slice(ROOT.length + 1))
    expect(files.filter((file) => !file.startsWith('src/agent-panel/'))).toEqual(['src/languages.js', 'src/engine.js', 'src/errors.js'])
  })

  it("give the agent panel's stylesheet, which has Tailwind read the panel's own files and no others", () => {
    const sheet = join(ROOT, manifest.exports['./agent-panel.css'])
    const sources = [...readFileSync(sheet, 'utf8').matchAll(/@source\s+(?:not\s+)?["']([^"']+)["']/g)].map(([, path]) => resolve(dirname(sheet), path))
    expect(sources.length).toBeGreaterThan(0)
    for (const source of sources) expect(source.startsWith(join(ROOT, 'src/agent-panel/'))).toBe(true)
  })

  // Every public page of a site whose header sends a mailed link on to its app carries this one.
  it('read a mailed link with a module that imports nothing', () => {
    expect([...graph('src/mailed-link.js').keys()]).toEqual([join(ROOT, 'src/mailed-link.js')])
  })

  it('reach core by its bare name only, so a foundation bundles no second core', () => {
    for (const entry of ['.', './agent-panel']) {
      const everything = [...graph(manifest.exports[entry]).values()].flat()
      expect(everything.filter((name) => name.startsWith('@uniweb/core/'))).toEqual([])
    }
  })
})
