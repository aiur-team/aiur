import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { read } from '../event-journal/cursor.ts'
import { appendFact } from '../event-journal/retained.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { streamAuthorized } from './events.ts'
import { mountHttp, type HttpOperation } from './routes.ts'

const route = {
  owner: 'activity', operation: 'activity.read', major: 1, effect: 'read',
  method: 'GET', version: 'v1', path: '/activity', permission: 'activity:read', projection: ['ref'],
}
const scope = { viewer: 'Ada', project: 'A', operation: route.operation, permission: route.permission, revision: 'g1' }
const grant = { ...scope, query: 'feature=F' }
const snapshot = { ...grant, streamGeneration: 'j', sequence: 10 }
const window = { streamGeneration: 'j', oldest: 11, last: 12 }
const request = (query = '', signal?: AbortSignal) =>
  new Request('https://fixture.invalid/api/v1/activity' + query, { signal })
const frame = (sequence: number, eventId: string) => ({
  project: 'A', query: grant.query, streamGeneration: 'j', sequence, eventId,
  fields: { ref: 'row ' + sequence, note: 'private' },
})
const host = {
  request: request(), scope, route, project: 'A', query: grant.query,
  current: () => grant, revoked: new AbortController().signal, window,
  cursor: () => snapshot, issue: (cursor: typeof snapshot) => 'token-' + cursor.sequence,
}
const line = (value?: Uint8Array) => new TextDecoder().decode(value)

test('flush owner event 11 once and discard 12 when the grant changes during the pending read', async () => {
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let pulls = 0, closed = 0
  let live = true
  const response = streamAuthorized({
    ...host, current: () => live ? grant : null,
    subscribe: () => ({
      async next() {
        pulls++
        if (pulls === 1) return frame(11, 'owner-a')
        started.resolve()
        await release.promise
        return frame(12, 'owner-b')
      },
      close() { closed++ },
    }),
  })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const reader = response.body!.getReader()
  assert.equal(pulls, 0)
  const first = await reader.read()
  assert.deepEqual(JSON.parse(line(first.value)), { eventId: 'owner-a', cursor: 'token-11', data: { ref: 'row 11' } })
  await Promise.resolve()
  assert.equal(pulls, 1, 'no read-ahead when the page pauses')
  const pending = reader.read()
  await started.promise
  live = false
  release.resolve()
  assert.deepEqual(await pending, { value: undefined, done: true })
  assert.equal(closed, 1)
})

function fixture() {
  const events = [frame(11, 'id-11'), frame(12, 'id-12')]
  const calls: string[] = []
  const feed = {
    ...host,
    subscribe() {
      calls.push('open')
      return {
        async next() { return events.shift() ?? null },
        close() { calls.push('close') },
      }
    },
  }
  return { feed, events, calls }
}

test('disconnect, grant revocation and reader cancellation release an outstanding producer once', async () => {
  for (const action of ['disconnect', 'revoke', 'cancel']) {
    const requestStop = new AbortController()
    const revoke = new AbortController()
    const started = Promise.withResolvers<void>()
    const effects: string[] = []
    const response = streamAuthorized({
      ...host, request: request('', requestStop.signal), revoked: revoke.signal,
      subscribe(_, after, signal) {
        assert.deepEqual(after, snapshot)
        return {
          next: () => new Promise(resolve => {
            started.resolve()
            signal.addEventListener('abort', () => {
              effects.push('abort')
              resolve(frame(11, 'too late'))
            }, { once: true })
          }),
          close() { effects.push('close') },
        }
      },
    })
    const reader = response.body!.getReader()
    const pending = reader.read()
    await started.promise
    if (action === 'cancel') await reader.cancel()
    else if (action === 'disconnect') requestStop.abort()
    else revoke.abort()
    assert.deepEqual(effects.sort(), ['abort', 'close'], action)
    assert.deepEqual(await pending, { done: true, value: undefined })
    requestStop.abort()
    revoke.abort()
    await reader.cancel()
    assert.equal(effects.length, 2)
  }
})

test('a revoked stalled reader drops its subscription without a pull or a final flush', async () => {
  const revoke = new AbortController()
  const { calls, events, feed } = fixture()
  const response = streamAuthorized({ ...feed, revoked: revoke.signal })
  revoke.abort()
  assert.deepEqual(calls, ['open', 'close'])
  assert.equal(events.length, 2)
  assert.equal(await response.text(), '')
})

test('an unselected purpose, changed scope or mismatched resume cannot open a producer', async () => {
  const { feed, calls } = fixture()
  const wrong = { ...grant, operation: 'usage.ticket', permission: 'usage:read' }
  const candidates = [
    { project: 'B' }, { query: 'feature=G' }, { viewer: 'Bo' },
    { revision: 'g2' }, { operation: 'other.read' }, { permission: 'other:read' },
  ]
  for (const change of candidates) {
    for (const overrides of [{ current: () => ({ ...grant, ...change }) },
      { cursor: () => ({ ...snapshot, ...change }) }]) {
      const reply = streamAuthorized({ ...feed, ...overrides })
      assert.equal(reply.status, 403)
      assert.equal(reply.headers.get('cache-control'), 'no-store')
      assert.equal(await reply.text(), '')
    }
  }
  const reply = streamAuthorized({
    ...feed, scope: wrong, current: () => wrong, cursor: () => ({ ...snapshot, ...wrong }),
    route: { ...route, permission: wrong.permission, operation: wrong.operation },
  })
  assert.equal(reply.status, 403, 'even internally consistent usage grants cannot authorize activity')
  assert.deepEqual(calls, [])
})

test('a gap at reconnect or while open never presents 15 as the successor of 11', async () => {
  const { feed, calls, events } = fixture()
  const cursor = () => ({ ...snapshot, sequence: 11 })
  for (const changed of [{ oldest: 15, last: 15 }, { streamGeneration: 'j2' }, { oldest: 1, last: 10 }]) {
    const expired = streamAuthorized({ ...feed, cursor, window: { ...window, ...changed } })
    assert.equal(expired.status, 409)
    assert.deepEqual(await expired.json(), { error: 'resync' })
  }
  assert.deepEqual(calls, [])
  events.splice(0, events.length, frame(15, 'owner-15'))
  const lost = streamAuthorized({ ...feed, cursor })
  assert.equal(lost.status, 200)
  assert.equal(await lost.text(), '{"error":"resync"}\n')
  assert.deepEqual(calls, ['open', 'close'])
})

test('a mounted feed keeps BO-16 owner IDs, detects a retention gap and resumes a fresh snapshot', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const filter = { project: 'A', topic: 'activity', origin: 'saved' }
  const append = (n: number) => appendFact({ ...filter, eventId: 'opaque-' + (100 - n),
    digest: 'digest-' + n, ref: 'ref-' + n }, db, 2)
  for (let n = 1; n <= 10; n++) append(n)
  const fact = append(11)
  assert.ok(typeof fact === 'object')
  const { streamGeneration } = fact
  const allow = () => true
  let fresh = { ...snapshot, streamGeneration, sequence: 10 }
  const saved = new Map<string, typeof fresh>()
  const subscriptions: number[] = []
  let active = 0
  const { method, path, permission, projection, version, ...operation } = route
  const http = { method, path, permission, projection, version }
  const declaration = JSON.stringify({ ...operation, http, inputSchema: { type: 'object' },
    resultSchema: { type: 'object' }, errorCodes: [], examples: [{ input: {}, result: {} }] })
  let retained = { streamGeneration, oldest: 10, last: 11 }
  const entry: HttpOperation = { declaration, load: () => (request, scope, route) => streamAuthorized({
    ...host, request, scope, route, window: retained,
    cursor: token => token === null ? fresh : saved.get(token) ?? null,
    issue(position) {
      const token = 'opaque-token-' + saved.size
      saved.set(token, position)
      return token
    },
    subscribe(bound, after, signal) {
      active++
      subscriptions.push(after.sequence)
      let position = after.sequence
      return {
        async next() {
          signal.throwIfAborted()
          const page = read({ ...filter, after: { streamGeneration, sequence: position }, limit: 1 }, db, allow)
          if (typeof page !== 'object' || 'gap' in page) return 'gap'
          if (!page.events.length) return null
          position = page.through
          const item = page.events[0]
          return { project: item.project, query: bound.query, streamGeneration: page.streamGeneration,
            sequence: position, eventId: item.eventId, fields: { ...item } }
        },
        close() { active-- },
      }
    },
  }) }
  const serve = mountHttp({ selected: [operation.operation], installed: new Map([[operation.operation, entry]]),
    validateOperation, authorize: () => scope })

  const initial = await serve(request())
  assert.equal(initial.headers.get('content-type'), 'application/x-ndjson')
  assert.deepEqual(JSON.parse(await initial.text()), {
    eventId: 'opaque-89', cursor: 'opaque-token-0', data: { ref: 'ref-11' },
  })
  assert.equal(active, 0)
  const token = '?cursor=opaque-token-0'
  assert.deepEqual(saved.get('opaque-token-0'), { ...fresh, sequence: 11 })
  const replay = await serve(request(token))
  assert.equal(await replay.text(), '')
  assert.deepEqual(subscriptions, [10, 11])

  for (let n = 12; n <= 15; n++) append(n)
  retained = { streamGeneration, oldest: 14, last: 15 }
  assert.deepEqual(read({ ...filter, after: { streamGeneration, sequence: 11 }, limit: 1 }, db, allow),
    { gap: { streamGeneration, oldest: 14 } })
  const expired = await serve(request(token))
  assert.equal(expired.status, 409)
  assert.deepEqual(await expired.json(), { error: 'resync' })
  fresh = { ...fresh, sequence: 14 }
  const refreshed = await serve(request())
  assert.deepEqual(JSON.parse(await refreshed.text()), {
    eventId: 'opaque-85', cursor: 'opaque-token-1', data: { ref: 'ref-15' },
  })
  assert.deepEqual(subscriptions, [10, 11, 14])
  assert.equal(active, 0)
})

test('a delayed authorization cannot release the second frame to a revoked viewer or close another page', async () => {
  const prepared = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let active = 0
  function open(viewer: string) {
    const bound = { ...grant, viewer }
    const pending = [frame(11, 'owner-a'), frame(12, 'owner-b')]
    let current = bound
    return streamAuthorized({
      ...host, scope: bound, current: () => current, cursor: () => ({ ...snapshot, viewer }),
      issue(position) {
        if (position.sequence === 12 && viewer === 'Ada') current = { ...bound, revision: 'replacement' }
        return host.issue(position)
      },
      subscribe() {
        active++
        return {
          async next() {
            const next = pending.shift()
            if (next?.sequence === 12 && viewer === 'Ada') {
              prepared.resolve()
              await release.promise
            }
            return next ?? null
          },
          close() { active-- },
        }
      },
    })
  }
  const a = open('Ada').text(), b = open('Bo').text()
  await prepared.promise
  const ids = (bytes: string) => bytes.trim().split('\n').map(row => JSON.parse(row).eventId)
  assert.deepEqual(ids(await b), ['owner-a', 'owner-b'])
  assert.equal(active, 1)
  release.resolve()
  assert.deepEqual(ids(await a), ['owner-a'])
  assert.equal(active, 0)
})

test('320 retained windows and cursor positions admit exactly the inclusive replay boundaries', async () => {
  const ranges: [number, number, number[]][] = [
    [1, 1, [0, 1]], [11, 12, [10, 11, 12]], [12, 15, [11, 12, 13, 14, 15]],
    [0, 15, []], [12, 11, []], [1.5, 15, []], [1, NaN, []], [1, 2 ** 53, []],
  ]
  let rows = 0, admitted = 0
  const positions = [...Array.from({ length: 17 }, (_, n) => n), NaN, -1, 1.5]
  for (const [oldest, last, allowed] of ranges) for (const streamGeneration of ['j', 'replaced']) {
    for (const sequence of positions) {
      const { feed, calls } = fixture()
      const expected = Number.isSafeInteger(sequence) && sequence >= 0
        ? streamGeneration === 'j' && allowed.includes(sequence) ? 200 : 409
        : 400
      const response = streamAuthorized({
        ...feed, cursor: () => ({ ...snapshot, sequence }), window: { oldest, last, streamGeneration },
      })
      assert.equal(response.status, expected)
      if (response.status === 200) {
        await response.body!.cancel()
        admitted++
      }
      assert.deepEqual(calls, expected === 200 ? ['open', 'close'] : [])
      rows++
    }
  }
  assert.deepEqual([rows, admitted], [320, 10])
})

test('duplicate positions across reconnect are skipped while opaque owner IDs and ref bytes survive', async () => {
  const { feed, calls, events } = fixture()
  const next = frame(12, 'id\n"from owner"')
  events.push(next, frame(12, 'repeat'))
  events[1] = next
  const response = streamAuthorized({
    ...feed, request: request('?cursor=from11'), cursor: token =>
      token === 'from11' ? { ...snapshot, sequence: 11 } : null,
  })
  const bytes = await response.text()
  assert.equal(bytes.split('\n').length, 2)
  assert.deepEqual(JSON.parse(bytes), { eventId: next.eventId, cursor: 'token-12', data: { ref: 'row 12' } })
  assert.deepEqual(calls, ['open', 'close'])
})

test('unknown, repeated or empty opaque handles cannot silently restart at a newer snapshot', () => {
  const { feed, calls } = fixture()
  for (const query of ['?cursor=', '?cursor=x&cursor=y', '?cursor=unknown']) {
    const response = streamAuthorized({
      ...feed, request: request(query), cursor: token => token === null ? snapshot : null,
    })
    assert.equal(response.status, 400)
  }
  assert.deepEqual(calls, [])
})

test('foreign frames never cross the boundary, damaged or oversized rows require a snapshot', async () => {
  const first = frame(11, 'first')
  for (const issue of ['project', 'query', 'generation', 'gap', 'size', 'failure']) {
    const { feed, events, calls } = fixture()
    if (issue === 'project') events[0] = { ...first, project: 'B' }
    if (issue === 'query') events[0] = { ...first, query: 'feature=G' }
    if (issue === 'generation') events[0] = { ...first, streamGeneration: 'other' }
    if (issue === 'size') events[0] = { ...first, fields: { ...first.fields, ref: '🔑'.repeat(20) } }
    const response = streamAuthorized({
      ...feed, maxFrameBytes: 120, subscribe() {
        const reader = feed.subscribe()
        return { close: reader.close, async next() {
          if (issue === 'gap') return 'gap'
          if (issue === 'failure') throw Error('private journal details')
          return reader.next()
        } }
      },
    })
    const bytes = await response.text()
    assert.equal(bytes, ['project', 'query'].includes(issue) ? '' : '{"error":"resync"}\n')
    assert.deepEqual(calls, ['open', 'close'])
  }
})

test('one pull cannot spin across repeated pages of already delivered positions', async () => {
  const replay = frame(10, 'already delivered')
  let reads = 0, releases = 0
  const response = streamAuthorized({
    ...host, subscribe: () => ({
      async next() {
        reads++
        return reads <= 2000 ? replay : null
      },
      close() { releases++ },
    }),
  })
  assert.equal(await response.text(), '{"error":"resync"}\n')
  assert.equal(reads, 1001)
  assert.equal(releases, 1)
})

test('revocation while resolving a missing window or opening a producer conceals status and releases resources', async () => {
  for (const stage of ['cursor', 'window', 'subscribe', 'failed subscribe']) {
    let live = true, opens = 0, closes = 0
    const response = streamAuthorized({
      ...host, current: () => live ? grant : null,
      cursor() {
        if (stage === 'cursor') {
          live = false
          throw Error('private cursor storage error')
        }
        if (stage === 'window') {
          live = false
          return { ...snapshot, sequence: 0 }
        }
        return snapshot
      },
      subscribe() {
        opens++
        live = false
        if (stage === 'failed subscribe') throw Error('private producer error')
        return { next: async () => null, close() { closes++ } }
      },
    })
    assert.equal(response.status, 403, stage)
    assert.equal(await response.text(), '')
    assert.equal(opens, stage.includes('subscribe') ? 1 : 0)
    assert.equal(closes, stage === 'subscribe' ? 1 : 0)
  }
})

test('reusing an owner buffer while issuing the cursor cannot change the checked frame', async () => {
  const { feed, events } = fixture()
  const first = events[0]
  events.length = 1
  const response = streamAuthorized({
    ...feed, issue(position) {
      first.project = 'B'
      first.eventId = 'other'
      first.fields.ref = 'private'
      return host.issue(position)
    },
  })
  assert.deepEqual(JSON.parse(await response.text()), {
    eventId: 'id-11', cursor: 'token-11', data: { ref: 'row 11' },
  })
})
