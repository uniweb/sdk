/** What a page calls a person: the viewer, whoever an entry belongs to, and a row about someone. */
import { describe, expect, it } from 'vitest'
import { nameOf } from '../src/index.js'
import { tape } from './replay.js'

const answerOf = (name, label) => tape(name).steps.find((s) => s.label === label).response.body

describe('nameOf', () => {
  it('is the name a person gave, as others see it and as they do', () => {
    const access = answerOf('people', 'who has access')
    expect(nameOf(answerOf('people', 'the entry, read by the second account').owner)).toBe('Cy Young')
    expect(nameOf(access.grants[0].granted_by_account)).toBe('Cy Young')
    expect(nameOf(answerOf('account-name', 'the viewer, named'))).toBe('Cy Young')
    expect(nameOf(answerOf('account-name', 'the viewer, named').account)).toBe('Cy Young')
  })

  it('is their handle where they gave none, never their username', () => {
    const viewer = answerOf('people', 'who the second account is')
    expect(viewer.account.username).toEqual(expect.any(String))
    expect(nameOf(viewer)).toBe('ben')
    expect(nameOf({ username: 'cy@example.com' })).toBe('')
    expect(nameOf({ handle: 'cy', brief: { display_name: '  ' } })).toBe('cy')
  })

  it('names whoever a row is about, and nobody once their account is gone', () => {
    const [grant] = answerOf('people', 'who has access').grants
    expect(nameOf(grant)).toBe('ben')
    // What else a row holds is its own: a holder's brief is of what they hold.
    expect(nameOf({ account: null, email: 'was@example.com', brief: { display_name: 'Gold' } })).toBe('')
  })

  it('takes a name a deployment translates in the language of the page', () => {
    globalThis.uniweb = { activeWebsite: { getActiveLocale: () => 'fr' } }
    expect(nameOf({ handle: 'office', brief: { display_name: { en: 'The office', fr: 'Le bureau' } } })).toBe('Le bureau')
    delete globalThis.uniweb
  })

  it('is empty for nobody', () => {
    for (const nobody of [null, undefined, {}, '']) expect(nameOf(nobody)).toBe('')
  })
})
