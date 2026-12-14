/** What the site sells, in a component: its store, a coupon code, a checkout, and what the viewer holds. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { STORE } from '../engine.js'
import { cacheKey } from '../cache.js'
import { cancelSubscription, checkout, listEntitlements, listHolders, offeringState, previewCoupon, readStore, resumeSubscription, scheduleChange, undoChange, untilOwned } from '../store.js'
import { typeName } from '../types.js'
import { useWork } from './action.js'
import { stateOf, useMorePages, useRead } from './read.js'

const NONE = Object.freeze([])

/**
 * The site's store (`readStore`), and a checkout of one of its offerings.
 *
 * ```jsx
 * const { status, offerings, stateOf, buy, payment } = useStore()
 * offerings.map((o) => <BuyButton key={o.id} state={stateOf(o)} onClick={() => buy(o, { coupon, inPage: true })} />)
 * {payment && <Overlay onClose={payment.cancel}><div ref={payment.mount} /></Overlay>}
 * ```
 *
 * `status` is `ready`, `none` for a site that sells nothing, `absent` signed out, or `loading`.
 * `stateOf(offering)` is what its button shows (`offeringState`). `buy(offering, options)` takes a
 * free one at once, and sends the buyer to pay for a priced one; it takes `checkout`'s options, a
 * `coupon` among them. `working` is true while a checkout is out, and `actionError` holds the last
 * one refused.
 *
 * Where the viewer holds one of a set (a blueprint's `store.one_of`), another of it reads
 * `'change'`: `change(offering)` switches their subscription to it at the end of its period, on
 * `offering.change.effective_at`, and `undoChange(subscription)` takes that back, by the
 * subscription or its `id`. One they can't switch to reads `'holds-another'`.
 *
 * With `inPage: true`, a priced one is paid in the page: `payment` is the provider's form to mount
 * (`checkout`), open until it is paid or cancelled. Once paid, the store is read until the
 * offering says `owned`, as the payment's notice reaches the engine; `settling` is that offering's
 * id meanwhile. An engine that can't take a payment in the page answers a page to pay on, and the
 * buyer is sent there as without `inPage`.
 *
 * @param {{ entity?: string } | null} [options] - `entity`: only the offerings that sell one entry
 */
export function useStore(options) {
  const entity = options?.entity
  const read = useRead({
    keyOf: (client) => cacheKey(client, STORE.route, { entity }),
    run: () => readStore({ entity }),
    spec: { store: true },
  })
  const state = stateOf(read, null, true, { store: null })
  const { act, working, actionError } = useWork()
  const [payment, setPayment] = useState(null)
  const [settling, setSettling] = useState(null)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const follow = useCallback(
    (open, id) => {
      setPayment(open)
      const close = () => live.current && setPayment((now) => (now === open ? null : now))
      open.done.then(
        async (outcome) => {
          close()
          if (outcome !== 'paid') return
          if (live.current) setSettling(id)
          await untilOwned(id, { entity })
          if (live.current) setSettling((now) => (now === id ? null : now))
        },
        close,
      )
    },
    [entity],
  )
  const store = state.store
  return {
    ...state,
    offerings: store?.[STORE.offerings] ?? NONE,
    stateOf: (offering) => offeringState(offering, store),
    buy: (offering, more = {}) =>
      act(async () => {
        const answer = await checkout({ ...more, catalog: store?.[STORE.catalog], offering })
        if (answer.url) globalThis.location?.assign(answer.url)
        if (answer.payment) follow(answer.payment, typeof offering === 'object' ? offering?.id : offering)
        return answer
      }),
    change: (offering) => act(() => scheduleChange(offering?.[STORE.change]?.[STORE.fromSubscription], offering)),
    undoChange: (subscription) => act(() => undoChange(typeof subscription === 'object' ? subscription?.id : subscription)),
    payment,
    settling,
    working,
    actionError,
  }
}

/**
 * What the viewer holds (`listEntitlements`), read again when a free offering is taken or a
 * subscription changes. `cancel(id)` and `resume(id)` change one of the viewer's subscriptions,
 * and `undoChange(id)` takes back a change of plan it waits on (its `change: { offering,
 * effective_at }`). A change is made from the store, where each offering says what it switches
 * from (`useStore`'s `change`).
 *
 * @returns {{ status: string, entitlements: object[], error: Error|null, refresh: () => void,
 *   cancel: (id: number) => Promise<object>, resume: (id: number) => Promise<object>, undoChange: (id: number) => Promise<object>,
 *   working: boolean, actionError: Error|null }}
 */
export function useEntitlements() {
  const read = useRead({ keyOf: (client) => cacheKey(client, STORE.held), run: () => listEntitlements(), spec: { entitlements: true } })
  const { act, working, actionError } = useWork()
  return {
    ...stateOf(read, null, true, { entitlements: NONE }),
    cancel: (id) => act(() => cancelSubscription(id)),
    resume: (id) => act(() => resumeSubscription(id)),
    undoChange: (id) => act(() => undoChange(id)),
    working,
    actionError,
  }
}

const QUIET = { coupon: null, status: 'idle', error: null }

/**
 * A coupon code the buyer types before a checkout: what it would take off, or why it can't apply.
 * It draws nothing; the words are the foundation's.
 *
 * ```jsx
 * const { buy } = useStore()
 * const { check, coupon, applied, clear } = useCoupon()
 * const why = couponReason(coupon, offering)
 * <input onChange={(e) => { setTyped(e.target.value); clear() }} />
 * <button onClick={() => check(typed)}>Apply</button>
 * {why && <p>{words.coupon[why] ?? words.coupon.other}</p>}
 * <button onClick={() => buy(offering, { coupon: applied })}>Buy</button>
 * ```
 *
 * `check(code)` previews the code (`previewCoupon`); the last one asked wins, and an empty code
 * forgets the answer. `coupon` is the last answer, `applied` the code to hand a checkout: the last
 * valid one, else `undefined`. A checkout applies the rules again, so word its refusal by
 * `error.extensions.cause` too, since a code can run out between the preview and the payment.
 * `status` is `idle`, `working`, `done` or `error`, `error` a preview that failed (a code that
 * can't apply is not one: it is `coupon.valid === false`), and `clear()` forgets the answer, as a
 * field does when the buyer types again.
 */
export function useCoupon() {
  const [state, setState] = useState(QUIET)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const turn = useRef(0)
  const check = useCallback(async (code) => {
    const mine = (turn.current += 1)
    const current = () => live.current && turn.current === mine
    if (code == null || String(code).trim() === '') {
      setState(QUIET)
      return null
    }
    setState({ coupon: null, status: 'working', error: null })
    try {
      const coupon = await previewCoupon({ code })
      if (current()) setState({ coupon, status: 'done', error: null })
      return coupon
    } catch (error) {
      if (current()) setState({ coupon: null, status: 'error', error })
      throw error
    }
  }, [])
  const clear = useCallback(() => {
    turn.current += 1
    setState(QUIET)
  }, [])
  return { ...state, check, clear, applied: state.coupon?.valid ? state.coupon.code : undefined }
}

/**
 * Who holds an entry (`listHolders`), for whoever administers it: an instructor's roster, a
 * seller's buyers. `holders` grows a page at a time with `more()`, while `next` says there is
 * another; `loadingMore` is true while it reads, and `moreError` holds a page that failed.
 * `forbidden` for a viewer who may not see them.
 *
 * ```jsx
 * const { status, holders, next, more } = useHolders({ schema: '@/course', uuid: course.uuid })
 * if (status === 'forbidden') return null
 * holders.map((h) => <li key={h.account?.uuid}>{h.account?.handle}</li>)
 * {next != null && <button disabled={loadingMore} onClick={more}>More</button>}
 * ```
 *
 * @param {{ schema: string, uuid: string, limit?: number } | null} target - `limit`: how many a page holds
 */
export function useHolders(target) {
  let schema = null
  let refused = null
  try {
    schema = typeName(target?.schema, 'useHolders')
  } catch (error) {
    refused = error
  }
  const uuid = target?.uuid ?? null
  const limit = target?.limit
  const read = useRead({
    keyOf: (client) => (schema && uuid && !refused ? cacheKey(client, STORE.holders(uuid), { schema, limit }) : null),
    run: () => listHolders({ schema, uuid, limit }),
    spec: { schema, uuid, holders: true },
  })
  const state = stateOf(read, refused, Boolean(target?.schema && uuid), { holders: NONE, next: null })

  // The pages after the first, kept until the first is read again.
  const pages = useMorePages({
    first: state.status === 'ready' ? state.holders : null,
    next: state.next,
    page: async (after) => {
      const got = await listHolders({ schema, uuid, limit, after })
      return { rows: got.holders, next: got.next }
    },
  })
  return { ...state, holders: pages.rows ?? NONE, next: pages.next, more: pages.more, loadingMore: pages.loadingMore, moreError: pages.moreError }
}
