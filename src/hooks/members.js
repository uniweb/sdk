/**
 * Becoming a member and signing in, in a component. Each action answers `idle`, `working`, `done`
 * or `error`; the session follows a sign-in by itself (`useSession`).
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AUTH } from '../engine.js'
import { everyoneKey } from '../cache.js'
import {
  completeChallenge,
  confirmEmailCode,
  confirmEmailLink,
  confirmPasswordReset,
  readSignInOptions,
  requestEmailCode,
  requestPasswordReset,
  resendVerification,
  signIn,
  signUp,
  verifyEmail,
} from '../members.js'
import { forgetMailedLink, readMailedLink } from '../mailed-link.js'
import { confirmVisitorRequest, sendVisitorRequest } from '../visitor-requests.js'
import { claimOffer } from '../invitations.js'
import { signInWithProvider, takeProviderAnswer } from '../providers.js'
import { ANONYMOUS, getClient, subscribe } from '../client.js'
import { readSession, refreshSession } from '../session.js'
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
 * Sign in with a password (`signIn`), or through a provider (`signInWithProvider`).
 *
 * ```jsx
 * const { signIn, withProvider, returned, status, error } = useSignIn()
 * <form onSubmit={() => signIn({ username, password })}>…{error?.reason === 'email_not_verified' && <Resend />}</form>
 * <button onClick={() => withProvider('google')}>Google</button>
 * {returned?.outcome === 'link' && <p>An account here already uses that address: sign in with its password.</p>}
 * ```
 *
 * `withProvider(provider, { returnTo })` leaves for the provider's sign-in. `returned` is what it came
 * back with, on the page it came back to (`readProviderReturn`): read once, taken off the address,
 * and the session read again after `signed-in`.
 */
export function useSignIn() {
  const { act, ...state } = useAction()
  const [challenge, setChallenge] = useState(null)
  const [returned, setReturned] = useState(null)
  useEffect(() => {
    const answer = takeProviderAnswer('signIn')
    if (!answer) return
    setReturned(answer)
    if (answer.outcome === 'signed-in') refreshSession()
  }, [])
  return {
    ...state,
    challenge,
    returned,
    signIn: (credentials) => act(async () => keepChallenge(setChallenge, await signIn(credentials))),
    completeChallenge: (code) => act(() => finishChallenge(setChallenge, code)),
    resendVerification: (credentials) => act(() => resendVerification(credentials)),
    withProvider: (provider, options) => signInWithProvider(provider, options),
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

/** Reset a password: `request({ email })` mails the link, and `confirm({ token, password, code? })` sets the new one. */
export function usePasswordReset() {
  const { act, ...state } = useAction()
  return { ...state, request: (fields) => act(() => requestPasswordReset(fields)), confirm: (fields) => act(() => confirmPasswordReset(fields)) }
}

/**
 * The step a mailed link came to finish on this page (`readMailedLink`), finished where it can be.
 * A confirmation of an address finishes at once, and an offer once someone is signed in. A sign-in
 * by link and a visitor's request wait for the person's click, `confirm()`, and a reset for the new
 * password, `confirm(password)`: whatever opens a link first, a prefetch included, would spend it.
 * The link's token leaves the page's address once its step is done. For an account with a second
 * factor, a reset's `confirm(password, { code })` takes the code too. `dismiss()` leaves a link
 * unfinished: its token leaves the address, and the page shows no step.
 *
 * `from` is the page the person asked for the link on, to take them back to, or `null` when that was
 * in another browser or more than an hour ago.
 *
 * @returns {{ step: string|null, from: string|null, status: string, error: Error|null, dismiss: () => void, confirm?: (password?: string, options?: { code?: string }) => Promise<*> }}
 */
export function useMailedLink() {
  const [link, setLink] = useState(() => readMailedLink())
  const { act, ...state } = useAction()
  const started = useRef(false)
  // An offer is claimed for whoever is signed in, so it waits for a sign-in, the token kept.
  const status = useSessionFor(link?.step === 'offer')
  const waitsForSignIn = link?.step === 'offer' && status !== 'authenticated'
  useEffect(() => {
    // A link fetched is never a confirmation: whatever opens it first, a prefetch included, would spend it.
    if (!link || started.current || WAIT_FOR_THE_PERSON.has(link.step) || waitsForSignIn) return
    started.current = true
    const finish = link.step === 'verify' ? () => verifyEmail(link.token) : () => claimOffer(link.token)
    act(finish)
      .catch(() => {})
      .finally(forgetMailedLink)
  }, [link, act, waitsForSignIn])
  // A link the page leaves unfinished: its token off the address, and no step from then on.
  const dismiss = () => {
    forgetMailedLink()
    setLink(null)
  }
  if (!link) return { step: null, from: null, ...state, dismiss }
  const { from } = link
  const confirmed = (call) =>
    act(async () => {
      const answer = await call()
      forgetMailedLink()
      return answer
    })
  if (link.step === 'signin') return { step: 'signin', from, ...state, dismiss, confirm: () => confirmed(() => confirmEmailLink(link.token)) }
  if (link.step === 'request') return { step: 'request', from, ...state, dismiss, confirm: () => confirmed(() => confirmVisitorRequest(link.token)) }
  if (link.step === 'reset') {
    const confirm = (password, { code } = {}) => confirmed(() => confirmPasswordReset({ token: link.token, password, code }))
    return { step: 'reset', from, ...state, dismiss, confirm }
  }
  return { step: link.step, from, ...state, dismiss }
}

/** The steps a person finishes with a click, never the page as it loads. */
const WAIT_FOR_THE_PERSON = new Set(['signin', 'reset', 'request'])

/**
 * A visitor's request, from a form a visitor with no account fills (`sendVisitorRequest`): `send`
 * it, and the engine mails the address a link, which `useMailedLink` confirms on the page it lands
 * on (step `request`), once the person clicks.
 *
 * ```jsx
 * const { send, status, sent } = useVisitorRequest({ schema: '@/enquiry' })
 * <form onSubmit={() => send({ data: { brief: { name, message } }, email })}>…</form>
 * {status === 'done' && <p>Check your email to confirm.</p>}
 * ```
 *
 * `sent` holds when the link expires and how long before the address may send again.
 *
 * @param {{ schema: string }} options
 */
export function useVisitorRequest({ schema } = {}) {
  const { act, ...state } = useAction()
  const [sent, setSent] = useState(null)
  return {
    ...state,
    sent,
    send: (fields) =>
      act(async () => {
        const answer = await sendVisitorRequest({ ...fields, schema })
        setSent(answer)
        return answer
      }),
  }
}

const nothing = () => () => {}
const anonymous = () => ANONYMOUS

/** The session's status, followed; read from the engine only when `wanted`, as for an offer's link. */
function useSessionFor(wanted) {
  const client = getClient()
  const listen = useCallback((listener) => (client ? subscribe(client, listener) : () => {}), [client])
  const snapshot = client ? () => client.session : anonymous
  const session = useSyncExternalStore(client ? listen : nothing, snapshot, snapshot)
  useEffect(() => {
    if (wanted && client && client.base !== null) readSession()
  }, [wanted, client])
  return session.status
}
