// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { endGift, giveGift, listEntitlements, listGiftOffers, listHolders, messageHolders, readSession, useEntitlements, useGiftOffers, withdrawGiftOffer } from '../src/index.js'
import { answering, tape, WITH_ENGINE, WITHOUT_ENGINE } from './replay.js'

const NOTE = '@acme/note'
const gifts = tape('gifts')
const messages = tape('holder-messages')
const stepIn = (from, label) => from.steps.find((s) => s.label === label)
const GIVEN = stepIn(gifts, 'a note to give').request.body.uuid
const OTHER = stepIn(gifts, 'another note').request.body.uuid
const BEN = stepIn(gifts, 'who the second account is').response.body.account
const NOBODY = stepIn(gifts, 'a gift ended for an account nobody has').request.path.split('/').pop()
const HOLDER = stepIn(gifts, 'who holds it, until a day').response.body.holders[0]

function site(from, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(from, ...labels)
  getClient().fetchFn = fetchFn
  return fetchFn
}

beforeEach(() => {
  vi.stubGlobal('__FOUNDATION_SCOPE__', null)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('giving someone an entry', () => {
  it('gives it for good, or until the end of a day', async () => {
    const fetchFn = site(gifts, 'given to an account by its id', 'given again, until a day')
    const forGood = await giveGift({ schema: NOTE, uuid: GIVEN, to: BEN.uuid })
    expect(forGood).toEqual({
      holder: { entry: { uuid: GIVEN, model_name: NOTE }, account: expect.objectContaining({ handle: 'ben' }), email: 'ben@example.com', sources: ['comp'], since: expect.any(String) },
      offered: null,
      counts: { active: 1, dated: 0 },
    })
    const dated = await giveGift({ schema: NOTE, uuid: GIVEN, to: BEN.uuid, until: '2027-12-31' })
    expect(dated.holder.ends_at).toEqual(expect.any(String))
    // Given again, it changes when it ends, and they have held it since the first.
    expect(dated.holder.since).toBe(forGood.holder.since)
    expect(fetchFn.calls.map((c) => c.body)).toEqual([{ account_uuid: BEN.uuid }, { account_uuid: BEN.uuid, ends_at: new Date(2027, 11, 31, 23, 59, 59).toISOString() }])
  })

  it('takes a person by what someone typed, by their handle or address, or by a row that carries their account', async () => {
    const handle = 'given again, by the username, for good'
    const email = 'given again, by a verified address'
    const account = 'given to an account by its id'
    const said = [
      ['ben', handle, { handle: 'ben' }],
      [' @ben ', handle, { handle: 'ben' }],
      ['ben@example.com', email, { email: 'ben@example.com' }],
      [{ handle: 'ben' }, handle, { handle: 'ben' }],
      [{ email: 'ben@example.com' }, email, { email: 'ben@example.com' }],
      [HOLDER, account, { account_uuid: BEN.uuid }],
      [HOLDER.account, account, { account_uuid: BEN.uuid }],
    ]
    for (const [to, label, body] of said) {
      const fetchFn = site(gifts, label)
      await giveGift({ schema: NOTE, uuid: GIVEN, to, until: '' })
      expect(fetchFn.calls[0].body).toEqual(body)
    }
  })

  it('refuses nobody, a number and a day that doesn’t exist, before asking', async () => {
    const fetchFn = site(gifts)
    for (const to of [undefined, null, '', ' @ ', 5, {}, { account: null, email: null }]) {
      await expect(giveGift({ schema: NOTE, uuid: GIVEN, to })).rejects.toMatchObject({ kind: 'invalid', title: 'No Person' })
    }
    await expect(giveGift({ schema: NOTE, uuid: GIVEN, to: 'ben', until: '2027-02-30' })).rejects.toMatchObject({ kind: 'invalid', title: 'No Such Day' })
    await expect(giveGift({ schema: NOTE, to: 'ben' })).rejects.toMatchObject({ kind: 'invalid', title: 'No Entry' })
    await expect(giveGift({ uuid: GIVEN, to: 'ben' })).rejects.toMatchObject({ kind: 'invalid', title: 'No Type' })
    expect(fetchFn.calls).toHaveLength(0)
  })

  it('throws for a username nobody has, for a viewer who may not give it, and where there is no engine', async () => {
    site(gifts, 'given to a username nobody has', 'given by someone who reads it')
    await expect(giveGift({ schema: NOTE, uuid: GIVEN, to: 'nobody-of-that-name' })).rejects.toMatchObject({ kind: 'absent', status: 404 })
    await expect(giveGift({ schema: NOTE, uuid: GIVEN, to: BEN.uuid })).rejects.toMatchObject({ kind: 'forbidden' })
    globalThis.uniweb = undefined
    createUniweb(WITHOUT_ENGINE)
    await expect(giveGift({ schema: NOTE, uuid: GIVEN, to: 'ben' })).rejects.toMatchObject({ kind: 'disabled' })
  })

  it('ends one, and again with no error', async () => {
    const fetchFn = site(gifts, 'the gift ended', 'the gift ended again', 'a gift ended for an account nobody has')
    expect(await endGift({ schema: NOTE, uuid: GIVEN, account: HOLDER })).toEqual({ holder: null, counts: { active: 0, dated: 0 } })
    expect(await endGift({ schema: NOTE, uuid: GIVEN, account: BEN.uuid })).toEqual({ holder: null, counts: { active: 0, dated: 0 } })
    await expect(endGift({ schema: NOTE, uuid: GIVEN, account: NOBODY })).rejects.toMatchObject({ kind: 'absent' })
    await expect(endGift({ schema: NOTE, uuid: GIVEN, account: 'ben' })).rejects.toMatchObject({ kind: 'invalid', title: 'No Person' })
    expect(fetchFn.calls).toHaveLength(3)
  })

  it('has what the viewer holds read again when the gift is theirs, and only then', async () => {
    // The second account, reading what it holds while its gift is changed.
    const held = 'what the second account holds, until a day'
    const fetchFn = site(gifts, 'who the second account is', held, 'given to an address no account has verified', 'given again, by the username, for good', held)
    await readSession()
    const { result } = renderHook(() => useEntitlements())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await act(() => giveGift({ schema: NOTE, uuid: GIVEN, to: 'offered@example.com' }))
    expect(fetchFn.calls).toHaveLength(3)
    await act(() => giveGift({ schema: NOTE, uuid: GIVEN, to: 'ben' }))
    await waitFor(() => expect(fetchFn.left()).toBe(0))
  })
})

describe('a gift to an address nobody has signed up with', () => {
  it('waits as an offer, is listed, and can be taken back', async () => {
    const email = 'offered@example.com'
    const fetchFn = site(gifts, 'given again to that address, until a day', 'the offers of it', 'the offer withdrawn', 'the offer withdrawn again')
    const { holder, offered } = await giveGift({ schema: NOTE, uuid: GIVEN, to: email, until: '2027-06-30' })
    expect(holder).toBeNull()
    expect(offered).toEqual({ entry: { uuid: GIVEN, model_name: NOTE }, email, offered_at: expect.any(String), ends_at: expect.any(String) })
    const { status, offers } = await listGiftOffers({ schema: NOTE, uuid: GIVEN })
    expect({ status, offers }).toEqual({ status: 'ready', offers: [offered] })
    expect(await withdrawGiftOffer({ schema: NOTE, uuid: GIVEN, email: offers[0].email })).toEqual({ withdrawn: true })
    expect(await withdrawGiftOffer({ schema: NOTE, uuid: GIVEN, email })).toEqual({ withdrawn: false })
    await expect(withdrawGiftOffer({ schema: NOTE, uuid: GIVEN })).rejects.toMatchObject({ kind: 'invalid', title: 'No Address' })
    expect(fetchFn.calls).toHaveLength(4)
  })

  it('is held by whoever signs up with it, and leaves the list', async () => {
    site(gifts, 'given to an address someone will sign up with', 'what they hold', 'who holds it, once they signed up', 'the offers of it, once they signed up')
    expect((await giveGift({ schema: NOTE, uuid: GIVEN, to: 'joining@example.com' })).offered.email).toBe('joining@example.com')
    expect((await listEntitlements()).entitlements).toEqual([expect.objectContaining({ sources: ['comp'] })])
    expect((await listHolders({ schema: NOTE, uuid: GIVEN })).holders).toEqual([expect.objectContaining({ email: 'joining@example.com', sources: ['comp'] })])
    expect((await listGiftOffers({ schema: NOTE, uuid: GIVEN })).offers).toEqual([])
  })

  it('is listed for several entries, and forbidden to someone who doesn’t administer any', async () => {
    site(gifts, 'the offers of it', 'the offers of the other', 'the offers of it, asked by someone who reads it')
    expect(await listGiftOffers({ schema: NOTE, entries: [GIVEN, OTHER] })).toMatchObject({ status: 'ready', offers: [{ entry: { uuid: GIVEN }, email: 'offered@example.com' }] })
    expect(await listGiftOffers({ schema: NOTE, entries: [GIVEN] })).toEqual({ status: 'forbidden', offers: [] })
  })

  it('useGiftOffers lists them, and reads the list again after one is taken back', async () => {
    const fetchFn = site(gifts, 'who gives it', 'the offers of it', 'the offers of the other', 'the offer withdrawn', 'the offers of it, before', 'the offers of the other')
    const { result } = renderHook(() => useGiftOffers({ schema: NOTE, entries: [GIVEN, OTHER] }))
    await waitFor(() => expect(result.current.offers).toHaveLength(1))
    await act(() => result.current.withdraw(result.current.offers[0]))
    await waitFor(() => expect(result.current.offers).toEqual([]))
    expect(result.current).toMatchObject({ status: 'ready', working: false, actionError: null })
    expect(fetchFn.left()).toBe(0)
  })

  it('useGiftOffers asks nothing for null', () => {
    const fetchFn = site(gifts, 'who gives it')
    const { result } = renderHook(() => useGiftOffers(null))
    expect(result.current).toMatchObject({ status: 'absent', offers: [] })
    expect(fetchFn.calls.every((c) => c.path === '/auth/me')).toBe(true)
  })
})

describe('writing to the people who hold an entry', () => {
  const HELD = stepIn(messages, 'a note some people will hold').request.body.uuid
  const { subject, body } = stepIn(messages, 'a message to everyone who holds it').request.body
  const second = stepIn(messages, 'given to the second account').response.body.holder

  it('writes to everyone who holds it, and says how many it reached', async () => {
    const fetchFn = site(messages, 'a message to everyone who holds it', 'a message, with nobody holding it')
    expect(await messageHolders({ entries: [HELD], subject, body })).toMatchObject({ recipients: 1, emailed: 1 })
    expect(fetchFn.calls[0].body).toEqual(stepIn(messages, 'a message to everyone who holds it').request.body)
    expect(await messageHolders({ entries: [{ uuid: HELD }], subject, body })).toMatchObject({ recipients: 0 })
  })

  it('writes to some of them, by their rows, leaving out those whose account is gone', async () => {
    const fetchFn = site(messages, 'a message to one of them')
    await messageHolders({ entries: [HELD], subject, body, accounts: [second, { account: null, email: null, sources: ['purchase'] }, second.account.uuid] })
    expect(fetchFn.calls[0].body).toEqual(stepIn(messages, 'a message to one of them').request.body)
  })

  it('never reads an empty choice as everyone', async () => {
    const fetchFn = site(messages)
    for (const accounts of [[], [{ account: null }]]) {
      await expect(messageHolders({ entries: [HELD], subject, body, accounts })).rejects.toMatchObject({ kind: 'invalid', title: 'No One' })
    }
    await expect(messageHolders({ entries: [HELD], subject, body, accounts: ['ben'] })).rejects.toMatchObject({ kind: 'invalid', title: 'No Person' })
    expect(fetchFn.calls).toHaveLength(0)
  })

  it('refuses one with no entry, no subject or no body, before asking', async () => {
    const fetchFn = site(messages)
    await expect(messageHolders({ subject, body })).rejects.toMatchObject({ kind: 'invalid', title: 'No Entries' })
    await expect(messageHolders({ entries: [], subject, body })).rejects.toMatchObject({ kind: 'invalid', title: 'No Entry' })
    await expect(messageHolders({ entries: [HELD], subject: ' ', body })).rejects.toMatchObject({ kind: 'invalid', title: 'No Message' })
    await expect(messageHolders({ entries: [HELD], subject })).rejects.toMatchObject({ kind: 'invalid', title: 'No Message' })
    expect(fetchFn.calls).toHaveLength(0)
  })

  it('throws the engine’s refusals: someone who holds none, and a viewer who doesn’t administer the entry', async () => {
    const nobody = stepIn(messages, 'a message to one who holds none').request.body.accounts[0]
    site(messages, 'a message to one who holds none', 'a message, asked by someone who holds the entry')
    await expect(messageHolders({ entries: [HELD], subject, body, accounts: [nobody] })).rejects.toMatchObject({ kind: 'invalid', status: 400 })
    await expect(messageHolders({ entries: [HELD], subject, body })).rejects.toMatchObject({ kind: 'forbidden' })
  })
})
