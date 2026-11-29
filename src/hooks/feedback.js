/** A member's feedback, in a component. */
import { sendFeedback } from '../feedback.js'
import { useAction } from './action.js'

/**
 * Send what a member wrote (`sendFeedback`): `status` is `idle`, `working`, `done` once it is sent,
 * or `error`.
 */
export function useFeedback() {
  const { act, ...state } = useAction()
  return { ...state, send: (fields) => act(() => sendFeedback(fields)) }
}
