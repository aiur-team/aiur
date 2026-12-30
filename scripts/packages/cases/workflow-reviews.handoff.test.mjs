import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { read } from '@aiur/event-journal/cursor'
import { appendFact } from '@aiur/event-journal/retained'
import { publish } from '@aiur/event-journal/topics'
import { readGateReview } from '@aiur/group-workflow/review'
import { gateReviewOperations } from '@aiur/group-workflow/review-http'
import { request } from '@aiur/request-service/open'
import { request as answers } from '@aiur/request-service/respond'
import { validateOperation } from '@aiur/shared-contracts/declaration'
import { mountHttp } from '@aiur/web-api-host/routes'

test('a reconnect reads the current review for a missed gate decision and retires the old grant', async t => {
  const cards = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const author = { transact: (_, apply) => apply(cards, 'designer', 1) }
  const signer = { transact: (_, apply) => apply(cards, { kind: 'user', id: 'creator' }) }
  const topic = { project: 'demo', origin: 'workflow', topic: 'gate-review' }
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const journal = { bindings: new Set(), append: fact => appendFact(fact, db, 8) }
  const cursors = new Map()
  const gate = { step: 'Prototype', ref: 'gate-7', review: {
    request_id: 'layout', revision: 1, evidenceHash: 'private-v1', reviewer: 'creator',
    approvingChoice: 'accept', changesChoices: ['revise'],
  } }
  let version = 1, through

  function ask(revision) {
    return request.open(author, {
      request_id: 'layout', revision, key: 'open-' + revision, evidenceHash: 'private-v' + revision,
      question: 'Private design', options: ['accept', 'revise'], responder: { user: 'creator' },
      blocking: true, requiredEffect: { step: 'Prototype', reason: 'Check the layout' },
    })
  }

  // One authorized run. The host maps a committed Request notification to an opaque gate reference.
  function relay(receipt, eventId) {
    const notice = cards.notifications.get(receipt.receipt)
    assert.deepEqual(notice, { request_id: gate.review.request_id, revision: receipt.revision, receipt: receipt.receipt })
    const digest = createHash('sha256').update(JSON.stringify(notice)).digest('hex')
    const saved = publish(journal, { ...topic, eventId, ref: gate.ref, digest, retain: true })
    assert.equal(saved.failed, 0)
    if (!saved.duplicate) through = { streamGeneration: saved.streamGeneration, sequence: saved.sequence }
    return saved.duplicate
  }

  function connect({ revision, revoked }) {
    const access = { project: topic.project, viewer: 'operator', revision }
    const installed = gateReviewOperations(scope => ({
      current: () => revoked.signal.aborted ? null : {
        ...scope, ticket: 'repo/7', run: 'design', definition: 'plan-1', version, gates: [gate], through,
      },
      requests: { project: access.project, transact: (_, apply) => revoked.signal.aborted
        ? 'forbidden' : apply(cards, access.viewer, 2) },
      feed: {
        revoked: revoked.signal,
        window: { streamGeneration: through.streamGeneration, oldest: 1, last: through.sequence },
        cursor: token => cursors.get(token) ?? null,
        issue(position) {
          const token = 'cursor/' + (cursors.size + 1)
          cursors.set(token, position)
          return token
        },
        subscribe(grant, after, signal) {
          let position = after
          return {
            close() {},
            async next() {
              const page = read({ ...topic, after: position, limit: 1 }, db,
                source => !signal.aborted && source.project === grant.project)
              if (typeof page === 'string' || 'gap' in page) return 'gap'
              if (!page.events.length) return null
              position = { streamGeneration: page.streamGeneration, sequence: page.through }
              return { ...page.events[0], ...position }
            },
          }
        },
      },
    }))
    const handle = mountHttp({
      installed, validateOperation, selected: ['workflow.progress', 'workflow.progress.events'],
      authorize: (_, route) => ({ ...access, operation: route.operation, permission: route.permission }),
    })
    const base = 'https://fixture.invalid/api/v1/workflow/progress'
    const query = '?ticket=repo%2F7&run=design'
    return {
      snapshot: () => handle(new Request(base + query)),
      replay: token => handle(new Request(base + '/events' + query + '&cursor=' + encodeURIComponent(token))),
    }
  }

  async function snapshot(client) {
    const response = await client.snapshot()
    assert.equal(response.status, 200)
    return response.json()
  }

  async function frames(response) {
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/x-ndjson')
    return (await response.text()).split('\n').filter(Boolean).map(line => JSON.parse(line))
  }

  const grant = { revision: 'read-1', revoked: new AbortController() }
  assert.equal(relay(ask(1), 'e1'), false)
  const first = await snapshot(connect(grant))
  const pending = { step: 'Prototype', review: { request_id: 'layout', revision: 1, verdict: 'pending' } }
  assert.deepEqual(first, { revision: '1', gates: [pending], cursor: 'cursor/1' })

  const change = { request_id: 'layout', revision: 1, key: 'decision-1', choice: 'revise' }
  const decision = answers.respond(signer, change)
  assert.equal(decision.choice, 'revise')
  assert.equal(relay(decision, 'e2'), false)
  assert.equal(relay(answers.respond(signer, change), 'e2'), true)
  version++
  const client = connect(grant)
  const revise = { step: 'Prototype', review: { request_id: 'layout', revision: 1, verdict: 'needs_changes' } }
  const received = await frames(await client.replay(first.cursor))
  assert.deepEqual(received, [{ eventId: 'e2', cursor: 'cursor/2', data: revise }])
  const afterDecision = received[0].cursor
  assert.deepEqual(await frames(await client.replay(afterDecision)), [])

  assert.equal(relay(ask(2), 'e3'), false)
  version++
  const unavailable = { step: 'Prototype', review: 'unavailable' }
  assert.deepEqual(await frames(await client.replay(afterDecision)), [
    { eventId: 'e3', cursor: 'cursor/3', data: unavailable },
  ])
  assert.deepEqual(await snapshot(client), { revision: '3', gates: [unavailable], cursor: 'cursor/4' })

  Object.assign(gate.review, { revision: 2, evidenceHash: 'private-v2' })
  const approved = answers.respond(signer, { request_id: 'layout', revision: 2, key: 'decision-2', choice: 'accept' })
  assert.equal(relay(approved, 'e4'), false)
  version++
  const before = structuredClone(cards)
  const latest = { step: 'Prototype', review: { request_id: 'layout', revision: 2, verdict: 'approved' } }
  // The caller lost the replacement response. Even that older notice must resolve the current card.
  const resumed = connect(grant)
  const updates = await frames(await resumed.replay(afterDecision))
  assert.deepEqual(updates, [
    { eventId: 'e3', cursor: 'cursor/5', data: latest },
    { eventId: 'e4', cursor: 'cursor/6', data: latest },
  ])
  assert.deepEqual(await snapshot(resumed), { revision: '4', gates: [latest], cursor: 'cursor/7' })
  assert.deepEqual(await frames(await resumed.replay(updates[1].cursor)), [])

  const interrupted = await resumed.replay(afterDecision)
  grant.revoked.abort()
  assert.deepEqual(await frames(interrupted), [])
  assert.equal((await client.snapshot()).status, 403)
  assert.equal((await resumed.snapshot()).status, 403)
  const replacement = connect({ revision: 'read-2', revoked: new AbortController() })
  const refused = await replacement.replay(afterDecision)
  assert.equal(refused.status, 403)
  assert.equal(await refused.text(), '')
  assert.equal(cursors.size, 7)
  assert.deepEqual(await snapshot(replacement), { revision: '4', gates: [latest], cursor: 'cursor/8' })
  assert.deepEqual(cards, before)
  checkWholeReview()
})

function checkWholeReview() {
  const gate = { project: 'demo', run: 'build', definition: 'definition', step: 'prototype' }
  const state = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const requests = { project: gate.project, transact: (_, decide) => decide(state, 'author', 1) }
  const access = { project: gate.project, transact: (_, decide) => decide(state, { kind: 'user', id: 'creator' }) }
  const no = { likes: [], dislikes: [{ id: 'one' }], reviewAgain: false }
  const yes = { likes: [{ id: 'two', note: 'More contrast' }], dislikes: [], reviewAgain: false }
  const trials = [[no, 'pending'], [{ ...no, verdict: 'revise' }, 'needs_changes'],
    [yes, 'pending'], [{ ...yes, verdict: 'approve' }, 'approved']]
  let previous
  for (const [i, [answer, verdict]] of trials.entries()) {
    const revision = i + 1, id = { request_id: 'layout', revision }, evidenceHash = 'image-' + revision
    const opened = request.open(requests, {
      ...id, key: 'ask-' + i, question: 'Choose', options: [], evidenceHash, responder: { user: 'creator' },
      review: { mode: 'multiple', cards: [{ id: 'one', label: 'A' }, { id: 'two', label: 'B' }] },
      blocking: true, requiredEffect: { step: gate.step, reason: 'Design' },
    })
    assert.equal(typeof opened, 'object')
    if (previous) assert.equal(readGateReview(gate, previous), 'unavailable')
    const { optionsHash } = request.read(requests, id.request_id)
    const review = { ...id, optionsHash, evidenceHash, reviewer: 'creator' }
    const owner = { requests, current: () => ({ ...gate, version: revision, grant: 'visible', ref: 'gate', review }) }
    assert.equal(readGateReview(gate, owner).review.verdict, 'pending')
    const input = { ...id, optionsHash, key: 'submit-' + i, review: answer }
    const command = answers.review(access, input)
    assert.equal(typeof command, 'object')
    assert.deepEqual(answers.review(access, input), command)
    assert.deepEqual(readGateReview(gate, owner), { step: gate.step, review: { ...id, verdict } })
    assert.equal(readGateReview(gate, { ...owner, current: () => 'forbidden' }), 'forbidden')
    previous = owner
  }
  assert.equal(state.notifications.size, 8)
}
