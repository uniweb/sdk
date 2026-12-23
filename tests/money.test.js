/** Money as the store counts it: in a currency's smallest unit, whose size the engine and ISO 4217 say, never the browser. */
import { afterEach, describe, expect, it } from 'vitest'
import { CURRENCY_DECIMALS } from '../src/engine.js'
import { formatMoney } from '../src/index.js'
import { tape } from './replay.js'

const inLanguage = (locale) => {
  globalThis.uniweb = { activeWebsite: { getActiveLocale: () => locale } }
}
afterEach(() => {
  delete globalThis.uniweb
})

// A space Intl sets thin or narrow is a space to whoever reads the page.
const plain = (text) => text.replace(/[\u2009\u202f\u00a0]/g, ' ')
const written = (...args) => plain(formatMoney(...args))

describe('formatMoney', () => {
  it('counts every currency the engine serves by its own smallest unit', () => {
    const { currencies } = tape('currencies').steps[0].response.body
    expect(currencies.length).toBeGreaterThan(100)
    for (const { code, exponent } of currencies) {
      const digits = formatMoney(1234567, code, { locale: 'en', useGrouping: false, currencyDisplay: 'code' }).replace(/[^\d.]/g, '')
      expect([code, digits]).toEqual([code, (1234567 / 10 ** exponent).toFixed(exponent)])
    }
    const others = Object.values(CURRENCY_DECIMALS).flat()
    expect(others.filter((code) => !currencies.some((c) => c.code === code))).toEqual([])
  })

  it('writes a round amount with no decimals, and any other with all of them', () => {
    inLanguage('en')
    expect(written(4900, 'USD')).toBe('$49')
    expect(written(4950, 'USD')).toBe('$49.50')
    expect(written(4900, 'JPY')).toBe('¥4,900')
    expect(written(490000, 'HUF')).toBe('Ft 4,900')
    expect(written(1500, 'KWD')).toBe('KWD 1.500')
    expect(written(0, 'USD')).toBe('$0')
    expect(written(-4950, 'USD')).toBe('-$49.50')
  })

  it("writes in the page's language, or the one asked for", () => {
    inLanguage('fr')
    expect(written(495000, 'EUR')).toBe('4 950 €')
    expect(written(4950, 'cad', { locale: 'en' })).toBe('$49.50')
    inLanguage('pt_BR')
    expect(written(495050, 'BRL')).toBe('R$ 4.950,50')
  })

  it("takes Intl's options", () => {
    inLanguage('en')
    expect(written(4900, 'CAD', { currencyDisplay: 'symbol' })).toBe('CA$49')
    expect(written(4900, 'USD', { trailingZeroDisplay: 'auto' })).toBe('$49.00')
    expect(written(4950, 'USD', { maximumFractionDigits: 0 })).toBe('$50')
    expect(written(4900, 'JPY', { minimumFractionDigits: 2, trailingZeroDisplay: 'auto' })).toBe('¥4,900.00')
    expect(written(123456789, 'USD', { notation: 'compact', maximumFractionDigits: 1 })).toBe('$1.2M')
  })

  it('is empty with no amount, or no currency', () => {
    for (const none of [null, undefined, '']) {
      expect(formatMoney(none, 'USD')).toBe('')
      expect(formatMoney(4900, none)).toBe('')
    }
  })
})
