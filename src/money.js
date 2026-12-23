/** An amount of money, as a page writes it. No React. */
import { CURRENCY_DECIMALS } from './engine.js'
import { readLanguages } from './languages.js'

/** How many decimals a currency's smallest unit counts: two for a cent, none for a yen. */
const decimalsOf = (code) => {
  for (const [decimals, codes] of Object.entries(CURRENCY_DECIMALS)) if (codes.includes(code)) return Number(decimals)
  return 2
}

/** The page's language as `Intl` takes one, `undefined` for what names none: a site may write it with an underscore. */
function pageLanguage() {
  try {
    return Intl.getCanonicalLocales(String(readLanguages()[0] ?? '').replaceAll('_', '-'))[0]
  } catch {
    return undefined
  }
}

/**
 * An amount as the store holds it, in the currency's smallest unit, written in the page's language:
 * `4900` is "$49" in US dollars and "¥4,900" in yen.
 *
 * ```js
 * formatMoney(price.amount, price.currency)                                     // $49, or $49.50
 * formatMoney(price.amount, price.currency, { currencyDisplay: 'symbol' })      // CA$49
 * formatMoney(price.amount, price.currency, { trailingZeroDisplay: 'auto' })    // $49.00
 * ```
 *
 * How many decimals a currency has is ISO 4217's, which the store counts by. A browser's own answer
 * is about what people write, and differs: Chrome gives the forint none, and would show 4,900 Ft as
 * 490,000 Ft.
 *
 * The options are `Intl.NumberFormat`'s. By default the symbol is the currency's own, `$` for any
 * dollar, and a round amount has no decimals. How often it is paid, "/ year", is the page's words.
 *
 * @param {number|null} amount - whole, in the currency's smallest unit
 * @param {string|null} currency - its three letters, in either case
 * @param {Intl.NumberFormatOptions & { locale?: string }} [options] - `locale` writes it in another
 *   language than the page's
 * @returns {string} empty with no amount, or no currency
 */
export function formatMoney(amount, currency, { locale = pageLanguage(), ...options } = {}) {
  if (amount == null || amount === '' || !currency) return ''
  const code = String(currency).toUpperCase()
  const decimals = decimalsOf(code)
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currencyDisplay: 'narrowSymbol',
    trailingZeroDisplay: 'stripIfInteger',
    minimumFractionDigits: Math.min(decimals, options.maximumFractionDigits ?? decimals),
    maximumFractionDigits: Math.max(decimals, options.minimumFractionDigits ?? decimals),
    ...options,
    currency: code,
  }).format(amount / 10 ** decimals)
}
