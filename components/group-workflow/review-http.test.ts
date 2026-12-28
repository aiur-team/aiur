import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { read } from '../event-journal/cursor.ts'
import { appendFact } from '../event-journal/retained.ts'
import { publish, type Stream } from '../event-journal/topics.ts'
import { request, type Project, type Authority } from '../request/request-service/open.ts'
import { request as answers, type ResponseAuthority } from '../request/request-service/respond.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { mountHttp } from '../web-api-host/routes.ts'
import { gateReviewOperations, type GateReviewHost } from './review-http.ts'

const topic = { project: 'demo', origin: 'workflow', topic: 'gate-review' }
const selection = { run: 'run/1', ticket: 'repo/7' }
const query = new URLSearchParams(selection).toString()
const path = '/workflow/progress'
const snapshot = path + '?' + query
const events = (token: string) => path + '/events?' + query + '&cursor=' + encodeURIComponent(token)

function mounted(t: TestContext) {
  const cards: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const writer: Authority = { transact: (_, apply) => apply(cards, 'author', 1) }
  const signer: ResponseAuthority = { transact: (_, apply) => apply(cards, { kind: 'user', id: 'owner' }) }
  const gates = ['mock', 'prototype'].map((step, i) => ({
    step, ref: 'gate-' + i,
    review: { request_id: 'card-' + i, revision: 1, evidenceHash: 'proof-1', reviewer: 'owner',
      approvingChoice: 'yes', changesChoices: ['revise'] },
  }))
  function ask(i: number, revision: number) {
    const { step, review } = gates[i]
    const saved = request.open(writer, {
      request_id: review.request_id, key: 'ask/' + i + '/' + revision, revision, evidenceHash: 'proof-' + revision,
      question: 'Private material', options: ['yes', 'revise'], responder: { user: 'owner' }, blocking: true,
      requiredEffect: { step, reason: 'Private explanation' },
    })
    assert.ok(typeof saved !== 'string')
  }
  function answer(i: number, choice: string) {
    const { request_id, revision } = gates[i].review
    const saved = answers.respond(signer, { request_id, revision, choice, key: 'answer/' + i + '/' + revision })
    assert.ok(typeof saved !== 'string')
  }
  ask(0, 1)
  ask(1, 1)

  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const journal: Stream = { bindings: new Set(), append: fact => appendFact(fact, db, 4) }
  const window = { streamGeneration: '', oldest: 1, last: 0 }
  function emit(ref: string, eventId: string) {
    const saved = publish(journal, { ...topic, ref, eventId, digest: 'local/' + eventId, retain: true })
    assert.ok(typeof saved === 'object' && saved.streamGeneration && saved.sequence)
    if (saved.duplicate) return
    window.last = saved.sequence
    window.oldest = Math.max(1, saved.sequence - 3)
    window.streamGeneration = saved.streamGeneration
  }
  emit(gates[0].ref, 'e1')

  const grant = { viewer: 'Ada', project: topic.project, revision: 'grant-1' }
  const head = { ...selection, definition: 'approved-plan', version: 1, gates }
  const state = { resolves: 0, reads: 0, closes: 0, deny: false, allowFeed: true }
  const revoked = new AbortController()
  type Feed = NonNullable<GateReviewHost['feed']>
  const cursors = new Map<string, Parameters<Feed['issue']>[0]>()
  const feed: Feed = {
    window, revoked: revoked.signal,
    cursor: token => token ? cursors.get(token) ?? null : null,
    issue: cursor => {
      const token = 'cursor/' + (cursors.size + 1)
      cursors.set(token, cursor)
      return token
    },
    subscribe: (authorized, after, signal) => {
      let sequence = after.sequence
      return {
        close() { state.closes++ },
        async next() {
          const page = read({ ...topic, after: { streamGeneration: after.streamGeneration, sequence }, limit: 1 },
            db, source => !signal.aborted && authorized.project === source.project)
          if (typeof page === 'string' || 'gap' in page) return 'gap'
          const [fact] = page.events
          if (!fact) return null
          sequence = page.through
          return { ...fact, streamGeneration: page.streamGeneration, sequence }
        },
      }
    },
  }
  const requests: GateReviewHost['requests'] = { project: topic.project, transact: (_, apply) => {
    state.reads++
    return state.deny ? 'forbidden' : apply(cards, grant.viewer, 1)
  } }
  const installed = gateReviewOperations(scope => {
    state.resolves++
    return { requests, feed: state.allowFeed ? feed : undefined,
      current: () => revoked.signal.aborted ? null : { ...scope, ...grant, ...head,
        through: { streamGeneration: window.streamGeneration, sequence: window.last } },
    }
  })
  const handle = mountHttp({ installed, selected: ['workflow.progress', 'workflow.progress.events'], validateOperation,
    authorize: (request, route) => request.headers.has('x-denied') ? 'denied'
      : { ...grant, operation: route.operation, permission: route.permission },
  })
  const get = (suffix: string, init?: RequestInit) => handle(new Request('https://fixture.invalid/api/v1' + suffix, init))
  return { ask, answer, emit, gates, grant, head, state, revoked, feed, get, requests }
}

function card(i: number, verdict: string, revision = 1) {
  return { step: i ? 'prototype' : 'mock', review: { request_id: 'card-' + i, revision, verdict } }
}

test('a host can explicitly mount the workflow snapshot and resume current verdicts through an opaque cursor', async t => {
  const { answer, ask, emit, gates, head, state, get } = mounted(t)
  const first = await get(snapshot)
  assert.equal(first.status, 200)
  assert.equal(first.headers.get('cache-control'), 'no-store')
  const saved = await first.json()
  assert.deepEqual(saved, { revision: '1', gates: [card(0, 'pending'), card(1, 'pending')], cursor: 'cursor/1' })
  answer(1, 'revise')
  emit(gates[1].ref, 'e2')
  emit(gates[1].ref, 'e2')
  head.version++
  const feed = await get(events(saved.cursor))
  assert.equal(feed.status, 200)
  assert.deepEqual(JSON.parse(await feed.text()), { cursor: 'cursor/2', eventId: 'e2', data: card(1, 'needs_changes') })
  assert.equal(state.closes, 1)

  ask(1, 2)
  head.version++
  const old = await (await get(snapshot)).json()
  assert.deepEqual(old.gates, [card(0, 'pending'), { step: 'prototype', review: 'unavailable' }])
  Object.assign(gates[1].review, { revision: 2, evidenceHash: 'proof-2' })
  answer(1, 'yes')
  head.version++
  const replay = await get(events(saved.cursor))
  assert.deepEqual(JSON.parse(await replay.text()).data, card(1, 'approved', 2))
  const latest = await (await get(snapshot)).json()
  assert.deepEqual(latest.gates, [card(0, 'pending'), card(1, 'approved', 2)])
  assert.equal(await (await get(events('cursor/2'))).text(), '')
  assert.equal(state.closes, 3)
})

test('only the explicitly selected and currently authorized ticket and run reach Request', async t => {
  const { state, head, get, grant, requests } = mounted(t)
  assert.equal((await get(snapshot, { headers: { 'x-denied': '1' } })).status, 403)
  assert.equal((await get(snapshot, { method: 'POST' })).status, 404)
  for (const suffix of [path, path + '?run=r', snapshot + '&run=r', snapshot + '&viewer=Ada', snapshot + '&cursor=c']) {
    assert.equal((await get(suffix)).status, 400)
  }
  assert.equal(state.resolves, 0)
  for (const suffix of [path + '?run=other&ticket=repo%2F7', path + '?run=run%2F1&ticket=elsewhere']) {
    assert.equal((await get(suffix)).status, 403)
  }
  head.gates[1].ref = head.gates[0].ref
  assert.equal((await get(snapshot)).status, 409)
  head.gates[1].ref = 'gate-1'
  assert.equal(state.reads, 0)
  state.deny = true
  assert.equal((await get(snapshot)).status, 403)
  state.deny = false
  state.allowFeed = false
  assert.equal((await get(events('cursor/1'))).status, 404)
  assert.deepEqual(await (await get(snapshot)).json(), { revision: '1', gates: [card(0, 'pending'), card(1, 'pending')] })
  const original = requests.transact
  requests.transact = (permission, apply) => {
    const result = original(permission, apply)
    grant.revision = 'grant-2'
    return result
  }
  const revoked = await get(snapshot)
  assert.equal(revoked.status, 403)
  assert.equal(await revoked.text(), '')
})

test('never mix two workflow revisions in one snapshot, even on a last-moment update', async t => {
  const { requests, get, head } = mounted(t)
  const original = requests.transact
  requests.transact = (permission, apply) => {
    const result = original(permission, apply)
    head.version++
    return result
  }
  const response = await get(snapshot)
  assert.equal(response.status, 409)
  assert.deepEqual(await response.json(), { error: 'resync' })
})

test('a replay token is bound to the viewer, grant, run and approved definition', async t => {
  const { get, grant, head, state, emit, gates } = mounted(t)
  const { cursor } = await (await get(snapshot)).json()
  for (const change of [{ viewer: 'Bo' }, { revision: 'grant-2' }]) {
    const before = { ...grant }
    Object.assign(grant, change)
    assert.equal((await get(events(cursor))).status, 403)
    Object.assign(grant, before)
  }
  head.run = 'run/2'
  assert.equal((await get(events(cursor).replace('run%2F1', 'run%2F2'))).status, 403)
  head.run = selection.run
  head.definition = 'other'
  assert.equal((await get(events(cursor))).status, 403)
  head.definition = 'approved-plan'
  for (let i = 2; i <= 6; i++) emit(gates[0].ref, 'e' + i)
  assert.equal((await get(events(cursor))).status, 409)
  assert.equal(state.closes, 0)
  assert.equal(state.reads, 2)
})

test('an unknown gate requires resync and a revoked pending delivery closes without data', async t => {
  const { get, state, emit, gates, revoked, feed } = mounted(t)
  const original = await (await get(snapshot)).json()
  emit('other-gate', 'e2')
  const unrelated = await get(events(original.cursor))
  assert.deepEqual(JSON.parse(await unrelated.text()), { error: 'resync' })
  assert.equal(state.reads, 2)
  const fresh = await (await get(snapshot)).json()
  emit(gates[0].ref, 'e3')
  const next = feed.subscribe
  feed.subscribe = (...args) => {
    const input = next(...args)
    return { ...input, async next() {
      const result = await input.next()
      revoked.abort()
      return result
    } }
  }
  assert.equal(await (await get(events(fresh.cursor))).text(), '')
  assert.equal(state.closes, 2)
  assert.equal(state.reads, 4)
})

test('recheck the pinned view before handing off a cursor, including pending Request edits', async t => {
  const { get, gates, emit, head, feed, answer } = mounted(t)
  const { cursor } = await (await get(snapshot)).json()
  emit(gates[0].ref, 'e2')
  const saved = feed.issue
  feed.issue = input => {
    const token = saved(input)
    answer(0, 'revise')
    head.version++
    return token
  }
  const updated = await get(events(cursor))
  assert.deepEqual(JSON.parse(await updated.text()), { error: 'resync' })
})

test('a queued revision change invalidates a snapshot before dispatch hands it off', async t => {
  const { feed, head, get } = mounted(t)
  const issue = feed.issue
  feed.issue = input => {
    queueMicrotask(() => head.version++)
    return issue(input)
  }
  const stale = await get(snapshot)
  assert.equal(stale.status, 409)
  assert.deepEqual(await stale.json(), { error: 'resync' })
})

test('moving the selected run to a different ticket closes an already authorized stream', async t => {
  const { get, head, emit, gates, state } = mounted(t)
  const { cursor } = await (await get(snapshot)).json()
  emit(gates[0].ref, 'e2')
  const opened = await get(events(cursor))
  assert.equal(opened.status, 200)
  head.ticket = 'elsewhere'
  assert.equal(await opened.text(), '')
  assert.equal(state.closes, 1)
  assert.equal(state.reads, 2)
})
