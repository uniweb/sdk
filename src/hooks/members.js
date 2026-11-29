/**
 * Becoming a member and signing in, in a component. Each action answers `idle`, `working`, `done`
 * or `error`; the session follows a sign-in by itself (`useSession`).
 */
import { useEffect, useRef, useState } from 'react'
import { AUTH } from '../engine.js'
import { everyoneKey } from '../cache.js'
import {
  completeChallenge,
  confirmEmailCode,
  confirmEmailLink,
  confirmPasswordReset,
  forgetMailedLink,
  readMailedLink,
  readSignInOptions,
  requestEmailCode,
  requestPasswordReset,
  resendVerification,
  signIn,
  signUp,
  verifyEmail,
} from '../members.js'
import { useAction } from './action.js'
import { stateOf, useRead } from './read.js'

/**
 * How visitors may sign in and sign up here (`readSignInOptions`), read once for the page.
 *
 * @returns {{ status: string, options: object|null, error: Error|null, refresh: () => void }}
 */
export function useSignInOptions() {
  const read = useRead({ keyOf: () => everyoneKey(AUTH.options), run: () => readSignInOptions(), spec: { options: true }, anyone: true })
  return stateOf(read, null, true, { options: null })
}

/**
 * Sign in with a password (`signIn`).
 *
 * ```jsx
 * const { signIn, status, error } = useSignIn()
 * <form onSubmit={() => signIn({ username, password })}>…{error?.reason === 'email_not_verified' && <Resend />}</form>
 * ```
 */
export function useSignIn() {
  const { act, ...state } = useAction()
  const [challenge, setChallenge] = useState(null)
  return {
    ...state,
    challenge,
    signIn: (credentials) => act(async () => keepChallenge(setChallenge, await signIn(credentials))),
    completeChallenge: (code) => act(() => finishChallenge(setChallenge, code)),
    resendVerification: (credentials) => act(() => resendVerification(credentials)),
  }
}

/** A sign-in's answer, its second factor's challenge kept for the code field. */
function keepChallenge(setChallenge, answer) {
  setChallenge(answer?.challenge ?? null)
  return answer
}

/** The code, and the challenge gone either way: a wrong code ends the attempt. */
async function finishChallenge(setChallenge, code) {
  try {
    return await completeChallenge(code)
  } finally {
    setChallenge(null)
  }
}

/**
 * Sign up with a password (`signUp`). `sent` names the address the confirmation went to once it is
 * mailed.
 */
export function useSignUp() {
  const { act, ...state } = useAction()
  const [sent, setSent] = useState(null)
  return {
    ...state,
    sent,
    signUp: (fields) =>
      act(async () => {
        const answer = await signUp(fields)
        setSent({ email: fields?.email ?? null })
        return answer
      }),
  }
}

/**
 * Sign in by a code the engine mails (`requestEmailCode`, then `confirmEmailCode`). `codeSent` is `{
 * expiresAt, resendAfterSeconds }` once one is mailed.
 */
export function useEmailSignIn() {
  const { act, ...state } = useAction()
  const [codeSent, setCodeSent] = useState(null)
  const [challenge, setChallenge] = useState(null)
  return {
    ...state,
    codeSent,
    requestCode: (fields) =>
      act(async () => {
        const answer = await requestEmailCode(fields)
        setCodeSent(answer)
        return answer
      }),
    confirmCode: (code) => act(async () => keepChallenge(setChallenge, await confirmEmailCode(code))),
    challenge,
    completeChallenge: (code) => act(() => finishChallenge(setChallenge, code)),
  }
}

/** Reset a password: `request({ email })` mails the link, and `confirm({ token, password })` sets the new one. */
export function usePasswordReset() {
  const { act, ...state } = useAction()
  return { ...state, request: (fields) => act(() => requestPasswordReset(fields)), confirm: (fields) => act(() => confirmPasswordReset(fields)) }
}

/**
 * The step a mailed link came to finish on this page (`readMailedLink`), finished where it can be.
 * A confirmation of an address and a sign-in by link finish at once; a reset waits for the new
 * password, `confirm(password)`. The link's token leaves the page's address once its step is done.
 *
 * @returns {{ step: string|null, status: string, error: Error|null, confirm?: (password: string) => Promise<*> }}
 */
export function useMailedLink() {
  const [link] = useState(() => readMailedLink())
  const { act, ...state } = useAction()
  const started = useRef(false)
  useEffect(() => {
    if (!link || started.current || link.step === 'reset') return
    started.current = true
    const finish = link.step === 'verify' ? () => verifyEmail(link.token) : () => confirmEmailLink(link.token)
    act(finish)
      .catch(() => {})
      .finally(forgetMailedLink)
  }, [link, act])
  if (!link) return { step: null, ...state }
  if (link.step !== 'reset') return { step: link.step, ...state }
  return {
    step: 'reset',
    ...state,
    confirm: (password) =>
      act(async () => {
        const answer = await confirmPasswordReset({ token: link.token, password })
        forgetMailedLink()
        return answer
      }),
  }
}
