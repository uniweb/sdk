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

  it('reach core by its bare name only, so a foundation bundles no second core', () => {
    const everything = [...graph(manifest.exports['.']).values()].flat()
    expect(everything.filter((name) => name.startsWith('@uniweb/core/'))).toEqual([])
  })
})
