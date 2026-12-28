import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { read } from '../../event-journal/cursor.ts'
import { appendFact } from '../../event-journal/retained.ts'
import { publish, subscribe, type Stream } from '../../event-journal/topics.ts'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { dispatchScoped } from '../dispatch.ts'
import { streamAuthorized } from '../events.ts'
import { mountHttp, type HttpOperation } from '../routes.ts'

type Feed = Parameters<typeof streamAuthorized>[0]
type Cursor = Parameters<Feed['issue']>[0]
type Fetch = (path: string, init?: RequestInit) => Promise<Response>
type Row = { eventId: string, ref: string }

const filter = { project: 'A', origin: 'build', topic: 'activity' }
const query = 'ticket=42', keep = 12
const ten = { eventId: 'change-9007199254740993', ref: 'run/10' }
const eleven = { eventId: 'change-9007199254740992', ref: 'run/11' }

function journal(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const stream: Stream = { bindings: new Set(), append: fact => appendFact(fact, db, keep) }
  const window = { streamGeneration: '', last: 0, oldest: 1 }
  function emit(row: Row) {
    const result = publish(stream, { ...filter, ...row, digest: row.ref, retain: true })
    assert.ok(typeof result === 'object' && result.streamGeneration && result.sequence)
    assert.equal(result.failed, 0)
    if (!result.duplicate) {
      window.streamGeneration = result.streamGeneration
      window.last = result.sequence
      window.oldest = Math.max(1, result.sequence - keep + 1)
    }
  }
  for (let i = 1; i <= 9; i++) emit({ eventId: 'initial-' + i, ref: 'run/' + i })

  function direct() {
    const page = read({ ...filter, limit: keep, after: null }, db, () => true)
    assert.ok(typeof page === 'object' && 'events' in page)
    return page.events.map(({ eventId, ref }) => ({ eventId, ref }))
  }

  const waiting = new Set<() => void>()
  let closes = 0
  const open: Feed['subscribe'] = (grant, after, signal) => {
    // Model an at-least-once bridge by including the last applied event when retained.
    let sequence = after.sequence >= window.oldest ? after.sequence - 1 : after.sequence
    let resolve: (() => void) | undefined
    function wake() {
      waiting.delete(wake)
      resolve?.()
      resolve = undefined
    }
    const off = subscribe(stream, filter, () => { wake() })
    signal.addEventListener('abort', wake, { once: true })
    return {
      async next() {
        while (!signal.aborted) {
          const page = read({ ...filter, after: { streamGeneration: after.streamGeneration, sequence }, limit: 1 },
            db, source => source.project === grant.project && grant.query === query && !signal.aborted)
          if (typeof page === 'string' || 'gap' in page) return 'gap'
          const [event] = page.events
          if (event) {
            sequence = page.through
            return { project: event.project, query, streamGeneration: page.streamGeneration, sequence,
              eventId: event.eventId, fields: { ref: event.ref, privateNote: 'owner only' } }
          }
          await new Promise<void>(done => { resolve = done; waiting.add(wake) })
        }
        return null
      },
      close() { closes++; off() },
    }
  }
  const counts = () => ({ open: stream.bindings.size, waiting: waiting.size, closes })
  t.after(() => assert.deepEqual(counts(), { open: 0, waiting: 0, closes }))
  return { emit, window, direct, open, counts }
}

function project(t: TestContext) {
  const owner = journal(t)
  const snapshot = { rows: owner.direct(), through: owner.window.last }
  const calls = { saved: 0, github: 0, writeLoads: 0 }
  function readBoard(source: 'saved' | 'github') {
    calls[source]++
    return snapshot
  }
  const cursors = new Map<string, Cursor>()
  function issue(cursor: Cursor) {
    const token = randomUUID()
    cursors.set(token, cursor)
    return token
  }
  const viewers = new WeakMap<Request, string>()
  const grants = new Map(['Ada', 'Bo'].map(viewer => [viewer, new AbortController()]))
  const allowed = (viewer: string) => grants.get(viewer)?.signal.aborted === false
  const installed = new Map<string, HttpOperation>()
  function install(operation: string, path: string, projection: string[], load: HttpOperation['load'], write = false) {
    const declaration = JSON.stringify({
      operation, owner: 'project', major: 1, effect: write ? 'change' : 'read',
      inputSchema: { type: 'object' }, resultSchema: { type: 'object' }, examples: [{ input: {}, result: {} }], errorCodes: [],
      http: { method: write ? 'POST' : 'GET', version: 'v1', path, projection,
        permission: write ? 'activity:write' : 'activity:read' },
    })
    installed.set(operation, { declaration, load })
  }
  install('activity.snapshot', '/activity', ['rows', 'through', 'cursor'], () => (request, scope, route) =>
    dispatchScoped({
      request, scope, route, project: filter.project, ticket: '42',
      current: () => allowed(scope.viewer) ? { ...scope, ticket: '42' } : null,
      load: () => grant => {
        assert.equal(grant.ticket, '42')
        const saved = readBoard('saved')
        const cursor = issue({ ...scope, operation: 'activity.events', query,
          streamGeneration: owner.window.streamGeneration, sequence: saved.through })
        return { revision: 'saved-9', fields: { ...saved, cursor, privateNote: 'owner only' } }
      },
    }))
  install('activity.events', '/activity/events', ['ref'], () => (request, scope, route) =>
    streamAuthorized({
      request, scope, route, project: filter.project, query, window: owner.window,
      current: () => allowed(scope.viewer) ? { ...scope, query } : null,
      revoked: grants.get(scope.viewer)!.signal, cursor: token => token ? cursors.get(token) ?? null : null,
      issue, subscribe: owner.open,
    }))
  install('activity.refresh', '/activity', ['rows'], () => {
    calls.writeLoads++
    return () => Response.json(readBoard('github'))
  }, true)
  install('dashboard.read', '/dashboard', ['name'], () => { throw Error('dashboard unavailable') })
  const handle = mountHttp({
    installed, selected: ['activity.snapshot', 'activity.events', 'dashboard.read'], validateOperation,
    authorize(request, route) {
      const viewer = viewers.get(request)
      if (!viewer || !allowed(viewer)) return 'denied'
      return { viewer, project: filter.project, revision: 'grant-1', operation: route.operation, permission: route.permission }
    },
  })
  const client = (viewer: string): Fetch => (path, init) => {
    const request = new Request('https://project.invalid/api/v1' + path, init)
    viewers.set(request, viewer)
    return handle(request)
  }
  return { ...owner, client, calls, revoke: (viewer: string) => grants.get(viewer)!.abort() }
}

const events = (token: string) => '/activity/events?cursor=' + encodeURIComponent(token)

async function readActivity(fetch: Fetch, resume?: string) {
  const stop = new AbortController()
  let cursor = resume ?? ''
  const rows: Row[] = []
  if (!resume) {
    const response = await fetch('/activity')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const snapshot = await response.json()
    assert.deepEqual(Object.keys(snapshot).sort(), ['cursor', 'revision', 'rows', 'through'])
    assert.equal(snapshot.through, 9)
    assert.equal(snapshot.revision, 'saved-9')
    rows.push(...snapshot.rows)
    cursor = snapshot.cursor
  }
  const response = await fetch(events(cursor), { signal: stop.signal })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'application/x-ndjson')
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const reader = response.body!.getReader()
  async function next() {
    const { done, value } = await reader.read()
    if (done) return null
    const text = new TextDecoder().decode(value)
    assert.ok(text.endsWith('\n'))
    const frame = JSON.parse(text)
    assert.deepEqual(Object.keys(frame).sort(), ['cursor', 'data', 'eventId'])
    assert.deepEqual(Object.keys(frame.data), ['ref'])
    assert.ok(typeof frame.cursor === 'string' && frame.cursor !== cursor)
    cursor = frame.cursor
    const row = { eventId: frame.eventId, ref: frame.data.ref }
    rows.push(row)
    return row
  }
  return { rows, next, cursor: () => cursor, cancel: () => reader.cancel(), close: () => stop.abort() }
}

test('closing one waiting page keeps its peer live through event 10', async t => {
  const host = project(t)
  const a = await readActivity(host.client('Ada')), b = await readActivity(host.client('Bo'))
  const left = a.next(), right = b.next()
  await setImmediate()
  assert.deepEqual(host.counts(), { open: 2, waiting: 2, closes: 0 })
  await a.cancel()
  assert.equal(await left, null)
  assert.deepEqual(host.counts(), { open: 1, waiting: 1, closes: 1 })
  host.emit(ten)
  assert.deepEqual(await right, ten)
  assert.deepEqual(a.rows, host.direct().slice(0, 9))
  assert.deepEqual(b.rows, host.direct())
  b.close()
  assert.deepEqual(host.counts(), { open: 0, waiting: 0, closes: 2 })
  assert.equal(host.calls.github, 0)
})

test('ten pages reconnect across a missed event while an unrelated route fails', async t => {
  const host = project(t), fetch = host.client('Ada')
  const pages = await Promise.all(Array.from({ length: 10 }, () => readActivity(fetch)))
  for (const page of pages) assert.deepEqual(page.rows, host.direct())
  assert.equal(host.counts().open, 10)
  const ready = pages.slice(1).map(page => page.next())
  host.emit(ten)
  host.emit(ten)
  assert.equal((await fetch('/dashboard')).status, 502)
  assert.equal((await fetch('/activity', { method: 'POST' })).status, 404)
  for (const row of await Promise.all(ready)) assert.deepEqual(row, ten)
  assert.equal(pages[0].rows.length, 9)
  assert.deepEqual(await pages[0].next(), ten)
  for (const page of pages) page.close()
  assert.deepEqual(host.counts(), { open: 0, waiting: 0, closes: 10 })

  host.emit(eleven)
  const resumed = await Promise.all(pages.map(page => readActivity(fetch, page.cursor())))
  assert.equal(host.counts().open, 10)
  for (const [i, page] of resumed.entries()) {
    assert.deepEqual(await page.next(), eleven)
    assert.deepEqual([...pages[i].rows, ...page.rows], host.direct())
  }
  const pending = resumed.map(page => page.next())
  await setImmediate()
  assert.equal(host.counts().waiting, 10)
  for (const page of resumed) page.close()
  assert.deepEqual(await Promise.all(pending), Array(10).fill(null))
  assert.deepEqual(host.counts(), { open: 0, waiting: 0, closes: 20 })
  assert.deepEqual(host.calls, { saved: 10, github: 0, writeLoads: 0 })
})

test('cross-viewer resume is denied and revocation drops an outstanding read', async t => {
  const host = project(t)
  const a = await readActivity(host.client('Ada'))
  assert.equal((await host.client('Bo')(events(a.cursor()))).status, 403)
  const b = await readActivity(host.client('Bo'))
  const left = a.next(), right = b.next()
  await setImmediate()
  host.emit(ten)
  host.revoke('Ada')
  assert.equal(await left, null)
  assert.deepEqual(await right, ten)
  b.close()
  assert.deepEqual(host.counts(), { open: 0, waiting: 0, closes: 2 })
})

test('an expired cursor requests resync before opening another reader', async t => {
  const host = project(t), fetch = host.client('Ada')
  const page = await readActivity(fetch)
  page.close()
  for (let n = 10; n <= 22; n++) host.emit({ eventId: 'event-' + n, ref: 'run/' + n })
  const response = await fetch(events(page.cursor()))
  assert.equal(response.status, 409)
  assert.deepEqual(await response.json(), { error: 'resync' })
  assert.deepEqual(host.counts(), { open: 0, waiting: 0, closes: 1 })
})
