import { createUniweb } from '@uniweb/core'
import { afterEach, describe, expect, it } from 'vitest'
import { UniwebError } from '../src/errors.js'
import { failureOf, saveNoteOf, whenOf, wordOf } from '../src/agent-panel/words.js'

/** A site in `language`, its active locale. */
function siteIn(language) {
  globalThis.uniweb = undefined
  createUniweb({ config: { defaultLanguage: language, activeLocale: language, languages: [language] } })
}

afterEach(() => {
  globalThis.uniweb = undefined
})

describe('a word of the panel', () => {
  it('is the foundation’s, or none', () => {
    expect(wordOf({ send: 'Send' }, 'send')).toBe('Send')
    expect(wordOf({}, 'send')).toBe(undefined)
    expect(wordOf(undefined, 'send')).toBe(undefined)
    expect(wordOf({ send: '' }, 'send')).toBe(undefined)
  })

  it('holds its values, a number in the site’s language', () => {
    siteIn('fr')
    const words = { spentMember: '{used} sur {allowance} pour {period}' }
    expect(wordOf(words, 'spentMember', { used: 1032, allowance: 2000, period: '2026-12' })).toBe(
      `${(1032).toLocaleString('fr')} sur ${(2000).toLocaleString('fr')} pour 2026-12`,
    )
  })

  it('keeps a name it has no value for as written, so a mistyped one shows', () => {
    expect(wordOf({ remove: 'Delete "{titel}"' }, 'remove', { title: 'Bread' })).toBe('Delete "{titel}"')
  })

  it('may be a function of its values', () => {
    expect(wordOf({ toolWriting: ({ written }) => `${written} so far` }, 'toolWriting', { written: 12 })).toBe('12 so far')
    expect(wordOf({ again: () => 'Again' }, 'again')).toBe('Again')
  })
})

describe('why a message failed', () => {
  const error = (kind, extensions = {}) => new UniwebError({ kind, extensions })

  it('is said by the word for its kind', () => {
    expect(failureOf(error('spent', { limit: 'member', used: 5, allowance: 5, period: '2026-12' }))).toEqual({
      key: 'spentMember',
      values: { used: 5, allowance: 5, period: '2026-12' },
    })
    expect(failureOf(error('spent', { limit: 'site', used: 9, allowance: 9, period: '2026-12' })).key).toBe('spentSite')
    expect(failureOf(error('forbidden')).key).toBe('notAdmitted')
    expect(failureOf(error('too-large')).key).toBe('tooLarge')
    expect(failureOf(error('rate-limited')).key).toBe('busy')
    expect(failureOf(error('unavailable')).key).toBe('unavailable')
    expect(failureOf(error('auth')).key).toBe('signedOut')
    expect(failureOf(error('invalid', { file: 'slides.pptx' }))).toEqual({ key: 'unreadable', values: { file: 'slides.pptx' } })
  })

  it('is `failed` for any other', () => {
    expect(failureOf(error('invalid')).key).toBe('failed')
    expect(failureOf(error('unknown')).key).toBe('failed')
    expect(failureOf(new Error('broken')).key).toBe('failed')
  })
})

describe('the save note', () => {
  it('says why the conversation isn’t saved, and nothing while it is', () => {
    expect(saveNoteOf({ saveError: null, saveStopped: false })).toBe(null)
    expect(saveNoteOf({ saveError: new UniwebError({ kind: 'unavailable' }), saveStopped: false })).toBe('notSavedYet')
    expect(saveNoteOf({ saveError: new UniwebError({ kind: 'conflict' }), saveStopped: true })).toBe('savedElsewhere')
    expect(saveNoteOf({ saveError: new UniwebError({ kind: 'invalid' }), saveStopped: true })).toBe('notSaved')
  })
})

describe('when a conversation last went on', () => {
  const now = new Date(2026, 11, 7, 15, 30)

  it('is today’s time, an earlier day, or a day in another year, in the site’s language', () => {
    siteIn('fr')
    const today = new Date(2026, 11, 7, 9, 5)
    const earlier = new Date(2026, 10, 2, 9, 5)
    const lastYear = new Date(2025, 10, 2, 9, 5)
    expect(whenOf(today.toISOString(), now)).toBe(new Intl.DateTimeFormat('fr', { hour: 'numeric', minute: '2-digit' }).format(today))
    expect(whenOf(earlier.toISOString(), now)).toBe(new Intl.DateTimeFormat('fr', { month: 'short', day: 'numeric' }).format(earlier))
    expect(whenOf(lastYear.toISOString(), now)).toBe(new Intl.DateTimeFormat('fr', { year: 'numeric', month: 'short', day: 'numeric' }).format(lastYear))
  })

  it('is nothing for a date that isn’t one', () => {
    expect(whenOf(undefined, now)).toBe('')
    expect(whenOf('not a date', now)).toBe('')
  })
})
