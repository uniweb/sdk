import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { tapeOf } from '../recorder/tape.js'

const ORIGIN = 'http://localhost:8080'
const step = (request, response, label = 'a step') => ({ label, request, response: { headers: {}, ...response } })

describe('a tape', () => {
  it('keeps no secret: no request header, a cookie by its name, a password and a token by a placeholder', () => {
    const [s] = tapeOf(
      [
        step(
          { method: 'POST', path: '/auth/login', body: { username: 'alice', password: 'hunter22' } },
          {
            status: 200,
            headers: {
              'content-type': 'application/json',
              'set-cookie': ['uw_session=abc123; Path=/; HttpOnly'],
              'x-request-id': 'r-1',
            },
            body: { token: 't0ken', ok: true },
          },
        ),
      ],
      { origin: ORIGIN },
    )
    expect(s.request).toEqual({ method: 'POST', path: '/auth/login', body: { username: 'alice', password: '<redacted>' } })
    expect(s.response.headers).toEqual({ 'content-type': 'application/json', 'set-cookie': ['uw_session'] })
    expect(s.response.body).toEqual({ token: '<redacted>', ok: true })
  })

  it("gives an object store's bucket a stand-in in an address signed for it", () => {
    const signed = 'https://store.example.net/a-deployments-bucket/assets/abc/base.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=deadbeef'
    const [step] = tapeOf([{ label: 'a plan', request: { method: 'POST', path: '/assets' }, response: { status: 200, headers: {}, body: { url: signed } } }], { origin: ORIGIN })
    expect(step.response.body.url).toMatch(/^\{origin-2\}\/\{bucket\}\/assets\/abc\/base\.png\?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=/)
    expect(JSON.stringify(step)).not.toContain('a-deployments-bucket')
  })

  it('keeps none of the signing of an address a file was sent to, its instant and its life included', () => {
    const signed = 'https://store.example.net/a-deployments-bucket/assets/abc/base.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=key%2F20261207&X-Amz-Date=20261207T064957Z&X-Amz-Expires=3600&X-Amz-SignedHeaders=host&X-Amz-Signature=deadbeef'
    const [sent] = tapeOf([step({ method: 'PUT', url: signed, bytes: 3 }, { status: 200 }, 'the bytes')], { origin: ORIGIN })
    const query = Object.fromEntries(new URL(sent.request.url.replace(/^\{origin-\d+\}/, 'https://store.test')).searchParams)
    expect(query).toEqual({
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': '<redacted>',
      'X-Amz-Date': '<redacted>',
      'X-Amz-Expires': '<redacted>',
      'X-Amz-SignedHeaders': 'host',
      'X-Amz-Signature': '<redacted>',
    })
  })

  it("gives a file's hash in base64 the stand-in it has in hex, and leaves another such string", () => {
    const hex = createHash('sha256').update('a file').digest('hex')
    const other = createHash('sha256').update('another').digest('base64')
    const slot = { id: hex, headers: { 'x-amz-checksum-sha256': Buffer.from(hex, 'hex').toString('base64') }, note: other }
    const [plan] = tapeOf([step({ method: 'POST', path: '/assets' }, { status: 200, body: { uploads: [slot] } }, 'a plan')], { origin: ORIGIN })
    const [kept] = plan.response.body.uploads
    expect(kept.id).toBe('0'.repeat(63) + '1')
    expect(kept.headers['x-amz-checksum-sha256']).toBe(Buffer.from(kept.id, 'hex').toString('base64'))
    expect(kept.note).toBe(other)
  })

  it('keeps a code outside the sign-in routes, where it is no secret', () => {
    const [s] = tapeOf([step({ method: 'POST', path: '/store/coupons/preview', body: { code: 'SPRING' } }, { status: 200 })], {
      origin: ORIGIN,
    })
    expect(s.request.body).toEqual({ code: 'SPRING' })
  })

  it('gives each uuid one stand-in, in the order a reader meets them, wherever it appears', () => {
    const a = '0192f5a1-7c3e-7a10-9b2d-1a2b3c4d5e6f'
    const b = '0192f5a1-7c3e-7a10-9b2d-ffffffffffff'
    const tape = tapeOf(
      [
        step({ method: 'POST', path: '/entities', body: { uuid: a } }, { status: 201, body: { uuid: a, model_uuid: b } }),
        step({ method: 'GET', path: `/entities/${a.toUpperCase()}` }, { status: 404, body: { detail: `entity ${a} not found` } }),
      ],
      { origin: ORIGIN },
    )
    const first = '00000000-0000-7000-8000-000000000001'
    const second = '00000000-0000-7000-8000-000000000002'
    expect(tape[0].request.body.uuid).toBe(first)
    expect(tape[0].response.body).toEqual({ uuid: first, model_uuid: second })
    expect(tape[1].request.path).toBe(`/entities/${first}`)
    expect(tape[1].response.body.detail).toBe(`entity ${first} not found`)
  })

  it('keeps instants in their order and their shape', () => {
    const [s] = tapeOf(
      [
        step(
          { method: 'GET', path: '/entities' },
          {
            status: 200,
            body: { later: '2026-11-29T05:12:33.123456Z', earlier: '2026-11-28T23:00:00Z', again: '2026-11-29T05:12:33.123456Z' },
          },
        ),
      ],
      { origin: ORIGIN },
    )
    expect(s.response.body).toEqual({
      later: '2026-01-01T00:00:01.000000Z',
      earlier: '2026-01-01T00:00:00Z',
      again: '2026-01-01T00:00:01.000000Z',
    })
  })

  it('renumbers the row ids, and no other number', () => {
    const [s] = tapeOf(
      [
        step(
          { method: 'POST', path: '/entities/x/items', body: { kind: 'move', item_id: 1785, position: { after: 1786 } } },
          {
            status: 200,
            body: { id: 1785, owner_id: 3, granted_by: 3, matched: 1785, index: 3, type: { id: -1 } },
          },
        ),
      ],
      { origin: ORIGIN },
    )
    expect(s.request.body).toEqual({ kind: 'move', item_id: 1, position: { after: 2 } })
    // The answer's bare id names no kind of row it holds, so it is a row of its own: 3.
    expect(s.response.body).toEqual({ id: 3, owner_id: 4, granted_by: 4, matched: 1785, index: 3, type: { id: -1 } })
  })

  it('renumbers a row id in a request\'s path with the stand-in it has in the answers', () => {
    const [list, read] = tapeOf(
      [
        step({ method: 'GET', path: '/notifications' }, { status: 200, body: { notifications: [{ id: 1796, recipient_account_id: 3, kind: 'entity_shared' }] } }),
        step({ method: 'POST', path: '/notifications/1796/read' }, { status: 204 }),
      ],
      { origin: ORIGIN },
    )
    expect(list.response.body.notifications[0].id).toBe(1)
    expect(read.request.path).toBe('/notifications/1/read')
  })

  it('gives two kinds of row with the same id two stand-ins, and one kind one', () => {
    const [made] = tapeOf(
      [
        step(
          { method: 'POST', path: '/entities' },
          { status: 201, body: { id: 3, model_name: '@std/note', brief: {}, owner_id: 3, created_by: 3, unit_id: 3 } },
        ),
      ],
      { origin: ORIGIN },
    )
    const { id, owner_id, created_by, unit_id } = made.response.body
    expect(new Set([id, owner_id, unit_id]).size).toBe(3)
    expect(created_by).toBe(owner_id)
  })

  it("gives a page's cursor a stand-in, the same where a request passes it back", () => {
    const [first, next] = tapeOf(
      [
        step({ method: 'GET', path: '/notifications' }, { status: 200, body: { notifications: [], next_cursor: '7b2269' } }),
        step({ method: 'GET', path: '/notifications', query: { cursor: '7b2269' } }, { status: 200, body: { next_cursor: null } }),
      ],
      { origin: ORIGIN },
    )
    expect(first.response.body.next_cursor).toBe('cursor-1')
    expect(next.request.query.cursor).toBe('cursor-1')
    expect(next.response.body.next_cursor).toBeNull()
  })

  it("gives a list's `next` a stand-in where it is text, the same where `after` passes it back, and leaves any other `after` alone", () => {
    const [first, next, changed] = tapeOf(
      [
        step({ method: 'GET', path: '/payments' }, { status: 200, body: { payments: [], next: '1798000372086429.p.1' } }),
        step({ method: 'GET', path: '/payments', query: { after: '1798000372086429.p.1' } }, { status: 200, body: { payments: [], next: null } }),
        step({ method: 'GET', path: '/changes' }, { status: 200, body: { changes: [{ field: 'title', before: null, after: 'Knots' }] } }),
      ],
      { origin: ORIGIN },
    )
    expect(first.response.body.next).toBe('cursor-1')
    expect(next.request.query.after).toBe('cursor-1')
    expect(next.response.body.next).toBeNull()
    expect(changed.response.body.changes[0].after).toBe('Knots')
  })

  it("gives each cursor of a question map's answer a stand-in, the same where a question passes it back", () => {
    const question = { schema: '@std/article', narrow: { limit: 1 } }
    const [first, next] = tapeOf(
      [
        step({ method: 'POST', path: '/query/en,*', body: { query: question } }, { status: 200, body: { data: { query: [] }, cursors: { query: '7b2269' } } }),
        step(
          { method: 'POST', path: '/query/en,*', body: { query: { ...question, narrow: { limit: 1, cursor: '7b2269' } } } },
          { status: 200, body: { data: { query: [] } } },
        ),
      ],
      { origin: ORIGIN },
    )
    expect(first.response.body.cursors.query).toBe('cursor-1')
    expect(next.request.body.query.narrow.cursor).toBe('cursor-1')
  })

  it("names the engine's origin rather than holding it", () => {
    const [s] = tapeOf(
      [step({ method: 'GET', path: '/auth/member-handoff' }, { status: 302, headers: { location: `${ORIGIN}/admin` } })],
      { origin: ORIGIN },
    )
    expect(s.response.headers.location).toBe('{origin}/admin')
  })
})

describe('a row id the engine names in prose', () => {
  it('takes the stand-in its value has, and leaves a uuid after the same noun whole', () => {
    const entity = '01929453-7c3e-7a10-9b2d-1a2b3c4d5e6f'
    const tape = tapeOf(
      [
        step({ method: 'POST', path: '/entities' }, { status: 201, body: { id: 1796, uuid: entity, model_name: '@std/article', brief: {} } }),
        step(
          { method: 'POST', path: '/entities/x/items' },
          { status: 409, body: { detail: 'section 55 (kind=single) already has an item for entity 1796 (max_items=1)' } },
        ),
        step({ method: 'GET', path: '/entities/x' }, { status: 404, body: { detail: `entity ${entity} not found` } }),
      ],
      { origin: ORIGIN },
    )
    expect(tape[0].response.body.id).toBe(1)
    expect(tape[1].response.body.detail).toBe('section 2 (kind=single) already has an item for entity 1 (max_items=1)')
    expect(tape[2].response.body.detail).toBe('entity 00000000-0000-7000-8000-000000000001 not found')
  })
})
