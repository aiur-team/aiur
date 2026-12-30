import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { request, type Authority, type Project, type Question } from '../request/request-service/open.ts'
import { request as answers, type ResponseAuthority } from '../request/request-service/respond.ts'
import { publish, type Fact, type Stream } from '../event-journal/topics.ts'
import { appendFact } from '../event-journal/retained.ts'
import { read } from '../event-journal/cursor.ts'
import { dispatchScoped } from '../web-api-host/dispatch.ts'
import { streamAuthorized } from '../web-api-host/events.ts'
import { advance } from './graph.ts'
import { readGateReview, type GateReader } from './review.ts'

const gate = 'prototype'
const topic = { project: 'demo', origin: 'workflow', topic: 'gate-review' }
const notice = { ...topic, ref: 'gate-7' }

function fixture() {
  const plan = advance({ available: new Set(['creator']), steps: [
    { kind: 'decision', id: gate, by: { id: 'creator' }, instructions: 'Review mock', needs: [], retries: 0 },
  ] })
  assert.ok(!plan.error)
  const target = { project: topic.project, run: 'build', definition: plan.definition, step: gate }
  const link = { request_id: 'card-1', revision: 1, evidenceHash: 'draft-1', reviewer: 'creator',
    approvingChoice: 'yes', changesChoices: ['revise'] }
  const current = { ...target, version: 1, ref: notice.ref, grant: 'reader-1', review: link }
  const records: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const writer: Authority = { transact: (_, apply) => apply(records, 'author', 1) }
  const signer: ResponseAuthority = { transact: (_, apply) => apply(records, { kind: 'user', id: 'creator' }) }
  const reader: GateReader = { current: () => current, requests: {
    project: topic.project, transact: (_, apply) => apply(records, 'viewer', 2),
  } }
  function ask(revision: number, overrides: Partial<Question> = {}) {
    const saved = request.open(writer, {
      request_id: link.request_id, key: 'ask/' + revision, revision, evidenceHash: 'draft-' + revision,
      question: 'Private material', options: ['yes', 'revise', 'defer'], responder: { user: 'creator' },
      blocking: true, requiredEffect: { step: gate, reason: 'Private explanation' }, ...overrides,
    })
    assert.ok(typeof saved !== 'string')
  }
  function answer(choice: string) {
    const result = answers.respond(signer, { request_id: link.request_id, revision: link.revision,
      choice, key: 'answer/' + link.revision })
    assert.ok(typeof result !== 'string')
  }
  const view = (fact?: Fact) => readGateReview(target, reader, fact)
  return { ask, answer, records, current, reader, view, link }
}

function displayed(revision: number, verdict: string) {
  return { step: gate, review: { request_id: 'card-1', revision, verdict } }
}

test('only a current, authorized gate can expose a card or its decision', () => {
  const { view, current, reader, records, ask, answer, link } = fixture()
  assert.equal(view(), 'unavailable')
  ask(1)
  assert.deepEqual(view(), displayed(1, 'pending'))
  answer('yes')
  assert.deepEqual(view(), displayed(1, 'approved'))
  const saved = structuredClone(records)
  for (const drift of [{ reviewer: 'someone-else' }, { revision: 2 }, { evidenceHash: 'other' },
    { request_id: 'missing' }, { changesChoices: ['yes'] }]) {
    reader.current = () => ({ ...current, review: { ...link, ...drift } })
    assert.equal(view(), 'unavailable')
  }
  for (const drift of [{ project: 'other' }, { step: 'other' }, { definition: 'old' }, { run: 'other' },
    { stopped: true }, { review: undefined }]) {
    reader.current = () => ({ ...current, ...drift })
    assert.equal(view(), 'unavailable')
  }
  reader.current = () => current
  records.gaps.push('history interrupted')
  assert.equal(view(), 'unavailable')
  records.gaps.pop()
  const requests = reader.requests
  reader.requests = { ...requests, project: 'other' }
  assert.equal(view(), 'unavailable')
  reader.requests = requests
  const read = reader.requests.transact
  reader.requests.transact = () => 'forbidden'
  assert.equal(view(), 'forbidden')
  for (const change of [() => current.version++, () => current.grant = 'reader-2', () => reader.current = () => 'forbidden']) {
    reader.requests.transact = (permission, apply) => {
      const reply = read(permission, apply)
      change()
      return reply
    }
    assert.equal(view(), reader.current() === 'forbidden' ? 'forbidden' : 'unavailable')
  }
  reader.requests.transact = read
  assert.equal(view(), 'forbidden')
  assert.deepEqual(records, saved)
  reader.current = () => current
  ask(2)
  assert.equal(view(), 'unavailable')
  Object.assign(link, { revision: 2, evidenceHash: 'draft-2' })
  assert.deepEqual(view(), displayed(2, 'pending'))
  answer('defer')
  assert.equal(view(), 'unavailable')
})

test('the question must block this step and the answer must come from its designated reviewer', () => {
  for (const override of [
    { requiredEffect: { step: 'other', reason: 'Different step' } },
    { blocking: false, requiredEffect: undefined, provisionalOption: 'yes' },
  ]) {
    const { ask, view, answer } = fixture()
    ask(1, override)
    answer('yes')
    assert.equal(view(), 'unavailable')
  }

  const { ask, view, answer, link } = fixture()
  ask(1, { responder: { user: 'creator', executor: 'lead' } })
  link.reviewer = 'other'
  assert.equal(view(), 'unavailable')
  link.reviewer = 'lead'
  assert.deepEqual(view(), displayed(1, 'pending'))
  answer('yes')
  assert.equal(view(), 'unavailable')
})

test('an authorized snapshot and a replayed notification both read the latest card', async t => {
  const { ask, answer, current, view, link } = fixture()
  ask(1)
  const route = { owner: 'workflow', operation: 'workflow.progress', major: 1, method: 'GET', effect: 'read',
    version: 'v1', path: '/progress', permission: 'activity:read', projection: ['step', 'review'] }
  const scope = { project: topic.project, viewer: 'reader', revision: 'grant1', operation: route.operation, permission: route.permission }
  const url = 'https://fixture.invalid/api/v1/progress'
  async function snapshot() {
    const response = await dispatchScoped({ scope, route, project: scope.project, ticket: '7',
      request: new Request(url), current: () => ({ ...scope, ticket: '7' }),
      load: () => () => {
        const fields = view()
        assert.ok(typeof fields !== 'string')
        return { revision: String(current.version), fields }
      } })
    assert.equal(response.status, 200)
    return response.json()
  }
  assert.deepEqual(await snapshot(), { revision: '1', ...displayed(1, 'pending') })
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const journal: Stream = { bindings: new Set(), append: fact => appendFact(fact, db, 5) }
  const post = (eventId: string) => publish(journal, { ...notice, eventId, digest: 'digest/' + eventId, retain: true })
  answer('revise')
  const first = post('e1')
  assert.ok(typeof first !== 'string' && first.sequence === 1)
  const retry = post('e1')
  assert.ok(typeof retry !== 'string' && retry.duplicate)
  const page = read({ ...topic, limit: 5, after: null }, db, () => true)
  assert.ok(typeof page !== 'string' && 'events' in page)
  assert.equal(page.events.length, 1)
  const [fact] = page.events
  assert.deepEqual(view(fact), displayed(1, 'needs_changes'))
  for (const drift of [{ project: 'other' }, { origin: 'other' }, { topic: 'other' }, { ref: 'other' }]) {
    assert.equal(view({ ...fact, ...drift }), 'unavailable')
  }
  assert.doesNotMatch(JSON.stringify(page), /card-1|revise|Private|creator|draft-1/)
  ask(2)
  assert.equal(view(fact), 'unavailable')
  Object.assign(link, { revision: 2, evidenceHash: 'draft-2' })
  current.version++
  answer('yes')
  const grant = { ...scope, query: 'workflow/7' }
  let sent = false, closed = false
  const stream = streamAuthorized({ request: new Request(url), route, scope, project: scope.project, query: grant.query,
    current: () => grant, revoked: new AbortController().signal,
    window: { streamGeneration: page.streamGeneration, oldest: 1, last: page.through },
    cursor: () => ({ ...grant, streamGeneration: page.streamGeneration, sequence: 0 }), issue: () => 'cursor1',
    subscribe: () => ({
      close() { closed = true },
      async next() {
        if (sent) return null
        sent = true
        const fields = view(fact)
        if (typeof fields === 'string') return 'gap'
        return { project: scope.project, query: grant.query, eventId: fact.eventId,
          streamGeneration: page.streamGeneration, sequence: 1, fields }
      },
    }),
  })
  assert.deepEqual(JSON.parse(await stream.text()), { cursor: 'cursor1', eventId: 'e1', data: displayed(2, 'approved') })
  assert.ok(closed)
  assert.deepEqual(await snapshot(), { revision: '2', ...displayed(2, 'approved') })
})

test('only an explicit current review with a positive selection projects approval', () => {
  const target = { project: 'demo', run: 'run', definition: 'work', step: 'prototype' }
  const positive = { likes: [{ id: 'one' }], dislikes: [], reviewAgain: false }
  const blank = { likes: [], dislikes: [], reviewAgain: false }
  for (const [review, expected] of [
    [blank, 'pending'], [{ ...blank, notes: 'Later' }, 'pending'], [positive, 'pending'],
    [{ ...blank, dislikes: [{ id: 'one' }], verdict: 'revise' }, 'needs_changes'],
    [{ ...positive, reviewAgain: true }, 'pending'], [{ ...positive, verdict: 'approve' }, 'approved'],
  ] as const) {
    const state: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
    const reader: Authority & { project: string } = {
      project: target.project, transact: (_, apply) => apply(state, 'author', 10),
    }
    const ask = (revision: number) => request.open(reader, {
      request_id: 'pick', key: 'ask-' + revision, revision, question: 'Keep this?', options: [], evidenceHash: 'img',
      responder: { user: 'creator' }, blocking: true, requiredEffect: { step: target.step, reason: 'Approval' },
      review: { mode: 'multiple', cards: [{ id: 'one', label: 'First' }, { id: 'two', label: 'Next' }] },
    })
    assert.equal(typeof ask(1), 'object')
    const card = request.read(reader, 'pick')
    assert.ok(typeof card === 'object')
    const id = { request_id: 'pick', revision: 1, optionsHash: card.optionsHash }
    const link = { ...id, evidenceHash: 'img', reviewer: 'creator' }
    const current = { ...target, version: 1, grant: 'access', ref: 'gate', review: link }
    const view = () => readGateReview(target, { requests: reader, current: () => current })
    const saved = answers.review({
      project: target.project, transact: (_, apply) => apply(state, { kind: 'user', id: 'creator' }),
    }, { ...id, key: 'decision', review })
    assert.ok(typeof saved === 'object')
    assert.deepEqual(view(), { step: target.step, review: { request_id: 'pick', revision: 1, verdict: expected } })
    link.optionsHash = 'earlier labels'
    assert.equal(view(), 'unavailable')
    link.optionsHash = card.optionsHash
    link.reviewer = 'other'
    assert.equal(view(), 'unavailable')
    link.reviewer = 'creator'
    assert.equal(typeof ask(2), 'object')
    assert.equal(view(), 'unavailable')
  }
})
