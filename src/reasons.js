/**
 * The reasons a refusal names that a page words for a person: an error's `reason`, a coupon
 * preview's `reason`, and a refused checkout's `error.extensions.cause`. The engine may name others,
 * so word a fallback.
 *
 * ```js
 * const words = { [ACCOUNT_REASON.emailNotVerified]: 'Confirm your address first: we mailed you a link.' }
 * catch (error) { show(words[error.reason] ?? 'That didn’t work. Try again.') }
 * ```
 */
import { REASON } from './engine.js'

/** Signing up and in, and a member's account. */
export const ACCOUNT_REASON = Object.freeze({ ...REASON.account })

/** The site's store and a checkout. */
export const STORE_REASON = Object.freeze({ ...REASON.store })

/**
 * The site's agent: a member the owner did not admit (`notAllowed`), a tool the owner does not
 * offer (`toolNotAllowed`, its name in `extensions.tool`), a month's credits spent
 * (`creditsSpent`, `extensions.limit` saying whose month, `member`, `agent` or `site`), and a picture the agent
 * can't draw, since the owner holds no key for pictures (`picturesUnavailable`).
 */
export const AGENT_REASON = Object.freeze({ ...REASON.agent })

/**
 * Giving access to an entry: an organization's entry shared with an address no account here has
 * verified (`emailReachesNoAccount`), refused the same for a member who hasn't verified theirs as for
 * someone with no account, while a member's handle still reaches them; with someone outside the
 * organization (`notAnOrgMember`, `extensions.unit` naming where they would have to be); an offer
 * withdrawn after someone claimed it (`offerClaimed`), whose grant stands; and an owner giving up
 * their own entry (`ownerCannotLeave`).
 */
export const ACCESS_REASON = Object.freeze({ ...REASON.access })

/** Why a coupon code can't apply. */
export const COUPON_REASON = Object.freeze({ ...REASON.coupon })
