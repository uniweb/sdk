import { describe, expect, it } from 'vitest'
import { markdownOf, richTextOf } from '../src/agent-tools.js'

describe('Markdown and stored rich text, for the agent', () => {
  it('reads Markdown as stored rich text, its HTML the text it is', async () => {
    const doc = await richTextOf('Coral is **alive**.\n\n<b>not markup</b>')
    expect(doc.type).toBe('doc')
    expect(doc.content[0]).toEqual({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Coral is ' },
        { type: 'text', text: 'alive', marks: [{ type: 'bold' }] },
        { type: 'text', text: '.' },
      ],
    })
    const words = doc.content[1].content
    expect(words.map((node) => node.text).join('')).toBe('<b>not markup</b>')
    expect(words.every((node) => node.type === 'text' && !node.marks)).toBe(true)
  })

  it('writes stored rich text back as Markdown', async () => {
    const markdown = '## Reefs\n\nCoral is **alive**.\n\n- polyps\n- algae'
    expect(await markdownOf(await richTextOf(markdown))).toBe(markdown)
    expect(await markdownOf(null)).toBe('')
  })

  it('refuses what is neither', async () => {
    await expect(richTextOf(42)).rejects.toMatchObject({ kind: 'invalid' })
    await expect(markdownOf('text')).rejects.toMatchObject({ kind: 'invalid' })
  })
})
