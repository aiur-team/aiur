import assert from 'node:assert/strict'
import test from 'node:test'
import { decide, type Snapshot } from './decide.ts'

const ticket: Snapshot = {
  ref: 'R/1', revision: 'r1', generation: 'g1', scope: 'R', atMs: 10,
  evidence: {
    complete: true, closed: false, confirmedLaunch: false, attempt: 'none',
    owner: 'free', ready: true, automatic: true, granted: true, competingOffer: false,
    labels: [], steps: [{ id: 'build' }], children: [], prs: [], proof: null,
  },
}
const project = (changes: Partial<Snapshot['evidence']>) =>
  decide({ ...ticket, evidence: { ...ticket.evidence, ...changes } })
const active = { confirmedLaunch: true, owner: 'self', attempt: 'waiting' } as const

test('optional feedback, a start offer and a queued launch all leave the ticket open', () => {
  const layout = { id: 'layout', required: false, answered: false }
  const optional = project({ steps: [{ id: 'build', requests: [layout] }] })
  assert.equal(optional.action, 'start')
  assert.equal(optional.phase, 'open')
  const required = project({ steps: [{ id: 'build', requests: [{ ...layout, required: true }] }] })
  assert.equal(required.phase, 'open')
  assert.equal(required.action, 'none')
  assert.deepEqual(required.blockers, [{ step: 'build', reason: 'request:layout' }])
  for (const change of [{ automatic: false }, { competingOffer: true }, { ready: false },
    { granted: false }, { owner: 'other' }, { attempt: 'queued' }, { attempt: 'unknown' },
    { labels: ['aiur:paused'] }, { complete: false }] as const) {
    const result = project(change)
    assert.equal(result.phase, 'open')
    assert.equal(result.action, 'none')
  }
})

test('manual holds survive time and independent releases', () => {
  const dep = { id: 'native', delivered: false }
  const question = { id: 'approval', required: true, answered: false }
  const step = { id: 'integration', prerequisites: [dep], requests: [question] }
  const held = { ...ticket.evidence, ...active, labels: ['aiur:paused', 'aiur:blocked'], steps: [step] }
  for (const atMs of [10, 999999]) {
    const view = decide({ ...ticket, atMs, evidence: held })
    assert.equal(view.phase, 'in_progress')
    assert.equal(view.action, 'none')
    assert.deepEqual(view.pauses, [{ reason: 'aiur:paused' }])
    assert.deepEqual(view.blockers.map(c => c.reason), ['aiur:blocked', 'prerequisite:native', 'request:approval'])
  }
  const released = project({ ...held, labels: ['aiur:blocked'],
    steps: [{ ...step, requests: [{ ...question, answered: true }] }] })
  assert.deepEqual(released.blockers.map(c => c.reason), ['aiur:blocked', 'prerequisite:native'])
  assert.equal(project({ steps: [{ id: 'test', prerequisites: [{ ...dep, delivered: null }] }] }).eligible, null)
})

test('a blocked integration does not hold the independent fixture', () => {
  const integration = { id: 'integration', deferred: 'waiting for device' }
  const view = project({ ...active, steps: [integration, { id: 'fixture' }] })
  assert.deepEqual(view.runnable, ['fixture'])
  assert.equal(view.action, 'attach')
  assert.equal(project({ ...active, steps: [integration] }).action, 'none')
})

test('pending review stays active and only a current actionable finding permits repair', () => {
  const pr = { id: 'PR1', head: 'h', base: 'b', state: 'review' } as const
  const waiting = project({ ...active, prs: [pr] })
  assert.equal(waiting.phase, 'in_progress')
  assert.equal(waiting.action, 'none')
  const finding = { revision: 'f1', head: 'h', base: 'b', actionable: true, handled: false }
  const repair = { ...active, prs: [{ ...pr, finding }] }
  assert.equal(project(repair).action, 'repair')
  const key = project(repair).key
  assert.ok(key)
  assert.equal(project(repair).key, key)
  assert.notEqual(decide({ ...ticket, generation: 'g2', evidence: { ...ticket.evidence, ...repair } }).key, key)
  assert.equal(project({ ...repair, labels: ['aiur:paused'] }).action, 'none')
  for (const change of [{ handled: true }, { actionable: false }, { head: 'old' }]) {
    assert.equal(project({ ...active, prs: [{ ...pr, finding: { ...finding, ...change } }] }).action, 'none')
  }
})

test('only complete delivery proof permits closure, native close may lack proof', () => {
  const done = { ...active, attempt: 'stopped', steps: [], proof: 'merged',
    prs: [{ id: 'PR1', head: 'h', base: 'b', state: 'merged' }], children: [true] } as const
  assert.equal(project(done).action, 'close')
  assert.equal(project({ ...done, children: [true, false] }).action, 'none')
  assert.equal(project({ ...done, complete: false }).action, 'none')
  assert.equal(project({ ...done, closed: true, children: [true, null] }).delivered, null)
  assert.equal(project({ closed: true }).phase, 'closed')
  assert.equal(project({ closed: true }).delivered, null)
  assert.equal(project({ closed: true, proof: 'cancelled' }).delivered, false)
})

test('intake advice counts a draft and its reservation once and requires sustained recovery', () => {
  const intake = {
    target: 'R/main', revision: 'v1', previous: 'finish', places: ['a', 'a'], window: 1,
    conflicts: 0, complete: true, calmSamples: 1, stalled: false, progress: true,
    baseIncident: false, overdue: false, arrivalsAheadTwice: false,
  } as const
  const severe = { ...intake, places: ['a', 'b', 'c', 'd'], stalled: true, progress: false }
  assert.equal(project({ intake: severe }).intake?.mode, 'stop')
  assert.equal(project({ intake: { ...severe, previous: 'stop', progress: true } }).intake?.mode, 'finish')
  assert.equal(project({ intake }).intake?.mode, 'finish')
  assert.equal(project({ intake: { ...intake, calmSamples: 2 } }).intake?.mode, 'normal')
  assert.equal(project({ intake: { ...intake, previous: 'stop', complete: false } }).intake?.mode, 'stop')
})

test('a known ticket hold wins over missing evidence without erasing the gap', () => {
  const result = project({ labels: ['aiur:paused'], complete: false })
  assert.equal(result.eligible, false)
  assert.equal(result.coverage.complete, false)
  assert.equal(result.action, 'none')
})

test('checks wait for the current writer and do not start another attempt', () => {
  const pr = { id: 'PR1', head: 'h', base: 'b', state: 'checks' } as const
  assert.equal(project({ ...active, prs: [pr] }).action, 'none')
  const ready = { ...pr, state: 'readyForReview' } as const
  assert.equal(project({ ...active, prs: [ready] }).action, 'requestReview')
  assert.equal(project({ ...active, prs: [ready], owner: 'other' }).action, 'none')
})

test('a new ticket revision keeps the key of the same operation', () => {
  const pr = { id: 'PR1', head: 'h', base: 'b', state: 'readyForReview' } as const
  const finding = { revision: 'f1', head: 'h', base: 'b', actionable: true, handled: false }
  for (const [action, changes] of [['start', {}], ['requestReview', { ...active, prs: [pr] }],
    ['repair', { ...active, prs: [{ ...pr, finding }] }]] as const) {
    const evidence = { ...ticket.evidence, ...changes }
    const first = decide({ ...ticket, evidence })
    assert.equal(first.action, action)
    assert.ok(first.key)
    assert.equal(decide({ ...ticket, revision: 'r2', evidence }).key, first.key)
  }
})

test('an open finding on the current head prevents another review request', () => {
  const finding = { revision: 'f1', head: 'h', base: 'b', actionable: true, handled: false }
  const pr = { id: 'PR1', head: 'h', base: 'b', state: 'readyForReview', finding } as const
  assert.equal(project({ ...active, attempt: 'running', prs: [pr] }).action, 'none')
  assert.equal(project({ ...active, prs: [{ ...pr, base: 'b2' }] }).action, 'none')
  assert.equal(project({ ...active, prs: [{ ...pr, head: 'h2' }] }).action, 'requestReview')
  assert.equal(project({ ...active, prs: [{ ...pr, finding: { ...finding, handled: true } }] }).action, 'requestReview')
})

test('time ends a timed wait but no manual hold', () => {
  const evidence = { ...ticket.evidence, steps: [{ id: 'build', deferred: 'retry later', deferredUntilMs: 100 }] }
  assert.equal(decide({ ...ticket, atMs: 99, evidence }).action, 'none')
  assert.equal(decide({ ...ticket, atMs: 100, evidence }).action, 'start')
  const held = decide({ ...ticket, atMs: 100, evidence: { ...evidence, labels: ['aiur:paused', 'aiur:blocked'] } })
  assert.equal(held.action, 'none')
  assert.deepEqual(held.pauses, [{ reason: 'aiur:paused' }])
  assert.deepEqual(held.blockers, [{ reason: 'aiur:blocked' }])
})
