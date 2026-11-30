// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getClient } from '../src/client.js'
import { acceptRecipient, claimOffer, listRecipients, sendEntry, unsubscribeRecipient, useRecipients, useSendEntry } from '../src/index.js'
import { answering, tape, WITH_ENGINE } from './replay.js'

const sends = tape('integration-send')
const invites = tape('invitations')
const stepIn = (recording, label) => recording.steps.find((s) => s.label === label)
const TO_THE_OFFICE = stepIn(sends, 'the integrations the member may run').response.body.integrations.find((i) => i.direction === 'send')
const NOTE = stepIn(sends, 'a note to send').response.body.uuid
const PACK = stepIn(sends, 'a pack, of another type').response.body.uuid

function site(recording, ...labels) {
  globalThis.uniweb = undefined
  createUniweb(WITH_ENGINE)
  const fetchFn = answering(recording, ...labels)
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

describe("an entry sent now through an integration", () => {
  it('is refused while no address it mails has accepted, and queued once one has', async () => {
    const fetchFn = site(sends, 'a send, with no address that may receive it', 'the addresses the holder controls', 'the address, accepted by its holder', 'a send')
    await expect(sendEntry({ integration: TO_THE_OFFICE, entity: NOTE })).rejects.toMatchObject({ kind: 'rule', status: 409 })
    const { recipients } = await listRecipients()
    expect(recipients).toEqual([expect.objectContaining({ integration: TO_THE_OFFICE.uuid, integration_name: 'Send a note to the office', address: 'office@example.com' })])
    expect(await acceptRecipient(recipients[0].id)).toMatchObject({ state: 'active' })
    expect(await sendEntry({ integration: TO_THE_OFFICE.uuid, entity: NOTE })).toEqual({ queued: 1 })
    expect(fetchFn.calls[3]).toMatchObject({ method: 'POST', path: `/integrations/${TO_THE_OFFICE.uuid}/send`, body: { entity: NOTE } })
  })

  it("refuses an entry of another type than the integration's, and stops once the address unsubscribes", async () => {
    const recipient = stepIn(sends, 'the addresses the holder controls').response.body.recipients[0]
    site(sends, 'a send of an entry of another type', 'the address, unsubscribed by its holder', 'a send, the address unsubscribed')
    await expect(sendEntry({ integration: TO_THE_OFFICE, entity: PACK })).rejects.toMatchObject({ kind: 'invalid', status: 400 })
    expect(await unsubscribeRecipient(recipient.id)).toMatchObject({ state: 'unsubscribed' })
    await expect(sendEntry({ integration: TO_THE_OFFICE, entity: NOTE })).rejects.toMatchObject({ kind: 'rule', status: 409 })
    await expect(sendEntry({ integration: TO_THE_OFFICE })).rejects.toMatchObject({ title: 'No Entry' })
  })

  it('useSendEntry says how many messages the send queued', async () => {
    site(sends, 'a send')
    const { result } = renderHook(() => useSendEntry(TO_THE_OFFICE))
    await act(() => result.current.send(NOTE))
    expect(result.current).toMatchObject({ status: 'done', queued: 1 })
  })

  it('useRecipients lists the addresses, and accepts one', async () => {
    site(sends, 'the holder, signed in', 'the addresses the holder controls', 'the address, accepted by its holder', 'the addresses the holder controls')
    const { result } = renderHook(() => useRecipients())
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.recipients.map((r) => r.state)).toEqual(['unsubscribed'])
    await act(() => result.current.accept(result.current.recipients[0].id))
    expect(result.current.actionError).toBeNull()
  })
})

describe('an offer', () => {
  it('is absent claimed by another account, or with a token no offer has', async () => {
    site(invites, 'the offer, claimed by another account', 'an offer no one sent, claimed')
    await expect(claimOffer('the-token')).rejects.toMatchObject({ kind: 'absent', extensions: { kind: 'offer' } })
    await expect(claimOffer('no-such-offer')).rejects.toMatchObject({ kind: 'absent', status: 404 })
  })
})
