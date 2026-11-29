/**
 * Confirming who the viewer is, in a component: whether they may, whether they have, and the calls
 * that do it.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ELEVATION } from '../engine.js'
import { elevate, elevateWithCode, isElevated, lower, requestElevationCode } from '../elevation.js'
import { refreshSession } from '../session.js'
import { useSession } from './session.js'

/**
 * Whether the viewer acts through what they hold beyond reading, a team's reach among it, and the
 * calls that change it.
 *
 * ```jsx
 * const { available, elevated, ways, requestCode, elevateWithCode, lower } = useElevation()
 * if (available && !elevated && ways.emailCode) return <ConfirmByCode onAsk={requestCode} onCode={(code) => elevateWithCode({ code })} />
 * ```
 *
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
 * - **`lower()`**: ends the confirmation early.
 *
 * `status` is `idle`, `working`, `done` or `error`. After each change, every entry and list on
 * the page is read again, since what the viewer may do to each changed.
 *
 * @returns {{ available: boolean, elevated: boolean, until: string|null,
 *   ways: { password: boolean|null, emailCode: boolean|null }, requestCode: Function,
 *   elevateWithCode: Function, lower: Function, codeSent: object|null, status: string, error: Error|null }}
 */
export function useElevation() {
  const { viewer } = useSession()
  const elevation = viewer?.[ELEVATION.me] ?? null
  const until = elevation?.[ELEVATION.until] ?? null
  const [now, setNow] = useState(() => Date.now())
  const [state, setState] = useState({ status: 'idle', error: null, codeSent: null })
  const turn = useRef(0)

  useEffect(() => {
    const left = until ? Date.parse(until) - Date.now() : NaN
    if (!(left > 0)) return undefined
    const timer = setTimeout(() => {
      setNow(Date.now())
      refreshSession()
    }, left + 250)
    return () => clearTimeout(timer)
  }, [until])

  const run = useCallback(async (work, keep = () => ({})) => {
    const mine = (turn.current += 1)
    setState((s) => ({ ...s, status: 'working', error: null }))
    try {
      const answer = await work()
      if (turn.current === mine) setState((s) => ({ ...s, status: 'done', error: null, ...keep(answer) }))
      setNow(Date.now())
      return answer
    } catch (error) {
      if (turn.current === mine) setState((s) => ({ ...s, status: 'error', error }))
      throw error
    }
  }, [])

  return {
    available: elevation?.available === true,
    elevated: isElevated(viewer, now),
    until,
    ways: { password: elevation?.has_password ?? null, emailCode: elevation?.email_code ?? null },
    elevate: (credentials) => run(() => elevate(credentials)),
    requestCode: () => run(requestElevationCode, (codeSent) => ({ codeSent })),
    elevateWithCode: (fields) => run(() => elevateWithCode(fields), () => ({ codeSent: null })),
    lower: () => run(lower),
    codeSent: state.codeSent,
    status: state.status,
    error: state.error,
  }
}
