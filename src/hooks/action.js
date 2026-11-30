/** An action in a component: `idle`, `working` while it is out, then `done` or `error`. */
import { useCallback, useRef, useState } from 'react'

/**
 * @returns {{ status: string, error: Error|null, act: (work: () => Promise<*>) => Promise<*>, reset: () => void }}
 */
export function useAction() {
  const [state, setState] = useState({ status: 'idle', error: null })
  const turn = useRef(0)
  const act = useCallback(async (work) => {
    const mine = (turn.current += 1)
    setState({ status: 'working', error: null })
    try {
      const answer = await work()
      if (turn.current === mine) setState({ status: 'done', error: null })
      return answer
    } catch (error) {
      if (turn.current === mine) setState({ status: 'error', error })
      throw error
    }
  }, [])
  const reset = useCallback(() => setState({ status: 'idle', error: null }), [])
  return { ...state, act, reset }
}

/**
 * An action's state beside a read's, for a hook that reads and acts: `working` while one is out,
 * and `actionError` the last one refused, so the read's own `status` and `error` stay the read's.
 *
 * @returns {{ act: (work: () => Promise<*>) => Promise<*>, working: boolean, actionError: Error|null }}
 */
export function useWork() {
  const [work, setWork] = useState({ working: false, error: null })
  const act = useCallback(async (call) => {
    setWork({ working: true, error: null })
    try {
      const answer = await call()
      setWork({ working: false, error: null })
      return answer
    } catch (error) {
      setWork({ working: false, error })
      throw error
    }
  }, [])
  return { act, working: work.working, actionError: work.error }
}
