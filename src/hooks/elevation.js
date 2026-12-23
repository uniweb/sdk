/**
 * Confirming who the viewer is, in a component: whether they may, whether they have, the calls that
 * do it, and an action kept until they have.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ELEVATION } from '../engine.js'
import { elevate, elevateWithCode, isElevated, lower, mayConfirm, requestElevationCode } from '../elevation.js'
import { elevateWithProvider, takeProviderAnswer } from '../providers.js'
import { currentSession, readSession, refreshSession } from '../session.js'
import { UniwebError } from '../errors.js'
import { useSession } from './session.js'

/** What `work` answers, or what it throws, as a promise. It is called at once, not a moment after. */
const doneBy = (work) => new Promise((resolve) => resolve(work()))

/**
 * Whether the viewer acts through what they hold beyond reading, a team's reach among it, and the
 * calls that change it.
 *
 * ```jsx
 * const { run, asking, cancel, ways, requestCode, elevateWithCode } = useElevation()
 * return (
 *   <>
 *     <button onClick={() => run(() => deleteEntity({ uuid }), t.remove)}>{t.remove}</button>
 *     {asking && <ConfirmItsYou to={asking} onClose={cancel} … />}
 *   </>
 * )
 * ```
 *
 * - **`run(work, about)`**: does `work`, a function, once the viewer may. Where nothing waits on their
 *   confirming who they are, that is at once. Otherwise it is kept, and `asking` says so: draw the
 *   confirmation, in your own words, and `work` is done when they have confirmed, whichever part of the
 *   page they did it in. It is how a sensitive change to the viewer's own account is done too, which
 *   the engine refuses with an error of kind `step-up` to someone who signed in a while ago.
 *   It answers what `work` does, and throws what it throws. If they never confirm, it answers `undefined`.
 * - **`asking`**: `false`, or what is kept: the `about` it was given, such as the words on the button,
 *   and `true` with none. One action is kept at a time, and asking for another lets it go.
 * - **`cancel()`**: lets it go undone, as when the person closes the dialog. It goes by itself when the
 *   component does, and when the viewer signs out.
 * - **`available`**: the account holds something beyond reading. Offer a confirmation only then.
 * - **`elevated`** and **`until`**: whether the confirmation holds, and when it ends. It turns
 *   false by itself when that time passes, and the session is read again then.
 * - **`ways`**: `{ password, emailCode }`, whether the password and an emailed code confirm who
 *   the viewer is, `null` where the engine says nothing.
 * - **`elevate({ password })`**: with the account's password. A wrong one is an `error` of kind
 *   `auth`, and the session stays signed in.
 * - **`requestCode()`**, then **`elevateWithCode({ code })`**: a code mailed to the account's
 *   own address. `codeSent` is `{ expiresAt, resendAfterSeconds }` once one is mailed. A wrong
 *   code is an `error` whose `reason` is `email_code_wrong`, with `extensions.tries_left`.
 * - **`withProvider(provider)`**: for an account that signs in through a provider and has no
 *   password, a navigation to the provider, which comes back to this page confirmed. What `run` kept
 *   doesn't survive leaving the page, so the person asks for it again. If the identity the provider
 *   vouches for isn't the account's, `error` says so there, with `reason: 'oauth_step_up_not_linked'`.
 * - **`lower()`**: ends the confirmation early.
 *
 * `status` is `idle`, `working`, `done` or `error`, and is about the confirmation, never about what
 * `run` does. After each change, every entry and list on the page is read again, since what the
 * viewer may do to each changed.
 *
 * @returns {{ available: boolean, elevated: boolean, until: string|null,
 *   ways: { password: boolean|null, emailCode: boolean|null },
 *   run: (work: () => *, about?: *) => Promise<*>, asking: *, cancel: () => void,
 *   elevate: Function, requestCode: Function, elevateWithCode: Function, withProvider: Function,
 *   lower: Function, codeSent: object|null, status: string, error: Error|null }}
 */
export function useElevation() {
  const { viewer } = useSession()
  const elevation = viewer?.[ELEVATION.me] ?? null
  const until = elevation?.[ELEVATION.until] ?? null
  const account = viewer?.account?.uuid ?? null
  const [now, setNow] = useState(() => Date.now())
  const elevated = isElevated(viewer, now)
  const [state, setState] = useState({ status: 'idle', error: null, codeSent: null })
  const turn = useRef(0)

  // A provider's answer, on the page it came back to: confirmed, the session says so once read again.
  const [returned, setReturned] = useState(null)
  useEffect(() => {
    const answer = takeProviderAnswer('elevation')
    if (!answer) return
    if (answer.elevated) refreshSession()
    else {
      setReturned(
        new UniwebError({ title: 'Not Linked', detail: 'the identity the provider vouched for is not this account’s', reason: answer.reason, kind: 'auth' }),
      )
    }
  }, [])

  useEffect(() => {
    const left = until ? Date.parse(until) - Date.now() : NaN
    if (!(left > 0)) return undefined
    const timer = setTimeout(() => {
      setNow(Date.now())
      refreshSession()
    }, left + 250)
    return () => clearTimeout(timer)
  }, [until])

  // What the viewer asked to do, kept until they confirm who they are.
  const held = useRef(null)
  const here = useRef(false)
  const [asking, setAsking] = useState(false)

  const letGo = useCallback(() => {
    const kept = held.current
    held.current = null
    setAsking(false)
    return kept
  }, [])

  const cancel = useCallback(() => {
    letGo()?.answer(undefined)
    // The next time they are asked starts afresh, whatever this confirmation came to.
    turn.current += 1
    setReturned(null)
    setState((s) => ({ ...s, status: 'idle', error: null }))
  }, [letGo])

  const keep = useCallback(
    (work, about) => {
      cancel()
      const { viewer: who } = currentSession()
      // Nobody is left to ask: the component went, or the viewer signed out, while the engine answered.
      if (!here.current || !who?.[ELEVATION.me]) return Promise.resolve(undefined)
      setNow(Date.now())
      setAsking(about || true)
      return new Promise((answer) => {
        held.current = { work, answer, account: who.account?.uuid ?? null, until: who[ELEVATION.me][ELEVATION.until] ?? null }
      })
    },
    [cancel],
  )

  const run = useCallback(
    (work, about) => {
      const { status, viewer: who } = currentSession()
      if (status === 'loading') return readSession().then(() => run(work, about))
      if (mayConfirm(who)) return keep(work, about)
      return doneBy(work).catch((error) => {
        if (error?.kind !== 'step-up' || !who?.[ELEVATION.me]) throw error
        return keep(work, about)
      })
    },
    [keep],
  )

  // Confirmed since it was asked for, on this part of the page or another: it is done now.
  useEffect(() => {
    if (!held.current) return
    if (held.current.account !== account) cancel()
    else if (elevated && until !== held.current.until) {
      const { work, answer } = letGo()
      answer(doneBy(work))
    }
  }, [account, elevated, until, cancel, letGo])

  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
      letGo()?.answer(undefined)
    }
  }, [letGo])

  const call = useCallback(async (work, then = () => ({})) => {
    const mine = (turn.current += 1)
    setState((s) => ({ ...s, status: 'working', error: null }))
    try {
      const answer = await work()
      if (turn.current === mine) setState((s) => ({ ...s, status: 'done', error: null, ...then(answer) }))
      setNow(Date.now())
      return answer
    } catch (error) {
      if (turn.current === mine) setState((s) => ({ ...s, status: 'error', error }))
      throw error
    }
  }, [])

  return {
    available: elevation?.[ELEVATION.available] === true,
    elevated,
    until,
    ways: { password: elevation?.[ELEVATION.password] ?? null, emailCode: elevation?.[ELEVATION.emailCode] ?? null },
    run,
    asking,
    cancel,
    elevate: (credentials) => call(() => elevate(credentials)),
    requestCode: () => call(requestElevationCode, (codeSent) => ({ codeSent })),
    elevateWithCode: (fields) => call(() => elevateWithCode(fields), () => ({ codeSent: null })),
    withProvider: (provider, options) => {
      setReturned(null)
      return elevateWithProvider(provider, options)
    },
    lower: () => call(lower),
    codeSent: state.codeSent,
    status: state.status,
    error: state.error ?? (state.status === 'idle' ? returned : null),
  }
}
