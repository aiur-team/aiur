import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measure, type Fact, type Query } from './measure.ts'

const scope = ['factory', 'aiur', 'v1'] as const
const merge = { id: 'delivery-speed/creation_to_final_merge', version: 1 }
const verified = { id: 'delivery-speed/request_to_verification', version: 1 }
const base = { scope, fromMs: 0, untilMs: 100, evidenceDigest: 'E1', definitions: [merge, verified] }
const allow = () => true
const event = (subject: string, kind: Exclude<Fact['kind'], 'sample'>, at: number): Fact =>
  ({ scope, subject, kind, occurredMs: at, observedMs: at, source: subject + '/' + kind + '/' + at })

function result(facts: Fact[], options: Partial<Query> = {}) {
  const report = measure({ ...base, facts, ...options }, allow)
  if (typeof report === 'string') throw Error(report)
  return report
}

test('pin the export, count the closing merge once, and keep verification and open age separate', () => {
  const facts = [event('a', 'requested', 0), event('a', 'created', 0), event('b', 'created', 10),
    event('a', 'intermediate', 20), event('a', 'merged', 70), event('a', 'verified', 90)]
  const first = result(facts)
  assert.deepEqual(first.rows, [
    { ...merge, unit: 'ms', eligible: 2, observed: 1, value: 70 },
    { ...verified, unit: 'ms', eligible: 2, observed: 1, value: 90 },
  ])
  assert.deepEqual(first.unfinished, [{ subject: 'b', ageMs: 90 }])
  const late = { ...event('b', 'merged', 80), observedMs: 120 }
  const updated = result([...facts, late], { evidenceDigest: 'E2' })
  assert.equal(updated.tickets[1].mergeMs, 70)
  assert.equal(updated.tickets[1].verificationMs, null)
  assert.deepEqual(updated.unfinished, [])
  assert.notEqual(updated.cohortDigest, first.cohortDigest)
  assert.deepEqual(result(facts), first)
})

test('cancellation and missing proof never become verified, merged or still waiting', () => {
  const report = result([event('a', 'created', 0), event('a', 'requested', 0), event('a', 'verified', 90),
    event('b', 'created', 0), event('b', 'cancelled', 12), event('c', 'created', 10), event('c', 'closed', 80)])
  assert.deepEqual(report.tickets.map(t => t.status), ['verified', 'cancelled', 'unverified'])
  assert.deepEqual(report.rows.map(({ eligible, observed, value }) => [eligible, observed, value]),
    [[3, 0, null], [3, 1, 90]])
  assert.deepEqual(report.unfinished, [])
})

test('authorization precedes data access and a single mismatched scope refuses the whole read', () => {
  const query = { ...base, get facts(): Fact[] { throw Error('must not read') } }
  assert.equal(measure(query, () => false), 'forbidden')
  assert.equal(measure(query, () => { throw Error('offline') }), 'forbidden')
  const created = event('ticket', 'created', 0)
  assert.equal(measure({ ...base, facts: [created, { ...created, scope: ['factory', 'other', 'v1'] }] }, allow), 'forbidden')
  assert.equal(measure({ ...base, facts: [], definitions: [{ ...merge, version: 2 }] }, allow), 'unsupported-version')
  assert.equal(measure({ ...base, facts: [], untilMs: 0 }, allow), 'invalid-window')
})

test('the trail needs no metrics, preserves source order and never returns an attached payload', () => {
  const created = event('a', 'created', 10)
  const facts = [event('a', 'failed', 30), { ...created, private: 'not a reference' }, created]
  const report = result(facts, { definitions: [] })
  assert.deepEqual(report.rows, [])
  assert.deepEqual(report.trail.map(ref => ref.source), [facts[0].source, created.source])
  assert.ok(!JSON.stringify(report).includes('not a reference'))
  assert.equal(report.tickets[0].failures, 1)
})

test('keep invalid chronology, conflicting records, missing joins and exclusions visible', () => {
  const start = event('c', 'created', 1)
  const report = result([event('b', 'created', 40), event('b', 'merged', 20), start,
    { ...start, occurredMs: 12 }, event('a', 'merged', 30), event('b', 'verified', 120)])
  assert.equal(report.rows[0].observed, 0)
  assert.ok(report.gaps.length >= 3)
  assert.equal(report.excluded, 1)
  assert.deepEqual(report.unfinished, [])
})

test('count two failures in ten editor loads once and keep product, version and project isolated', () => {
  const app = ['product', 'editor', 'game', 'v2'] as const
  const metric = { id: 'load/failure', version: 1, unit: 'flag' } as const
  const facts: Fact[] = Array.from({ length: 10 }, (_, i) => ({
    scope: app, source: 'log/' + i, subject: 'load/' + i, occurredMs: i, observedMs: i + 1,
    kind: 'sample', ...metric, value: i < 2 ? 1 : 0,
  }))
  const options = { scope: app, definitions: [metric] }
  const report = result([...facts, facts[0]], options)
  assert.deepEqual(report.rows, [{ ...metric, eligible: 10, observed: 10, value: 0.2 }])
  assert.deepEqual(report.tickets, [])
  for (const foreign of [scope, ['product', 'editor', 'other', 'v2'], ['product', 'editor', 'game', 'v1'],
    ['product', 'other', 'game', 'v2']] as const) {
    assert.equal(measure({ ...base, ...options, facts: [...facts, { ...facts[0], scope: foreign }] }, allow), 'forbidden')
  }
})

test('record a performance baseline without changing the denominator when results are missing', () => {
  const metric = { id: 'runner/recovery', version: 1, unit: 'ms' } as const
  const facts: Fact[] = [100, 120, null].map((value, i) => ({
    scope, kind: 'sample', subject: 'case/' + i, source: 'run/' + i, occurredMs: 30, observedMs: 31, ...metric, value,
  }))
  const report = result(facts, { definitions: [metric] })
  assert.deepEqual(report.rows, [{ ...metric, eligible: 3, observed: 2, value: 110 }])
  assert.ok(report.gaps.length)
  const v2 = result(facts, { definitions: [{ ...metric, version: 2 }] })
  assert.equal(v2.rows[0].value, null)
  assert.notEqual(report.cohortDigest, v2.cohortDigest)
})

test('a missing request time or two closing claims cannot erase other measured endpoints', () => {
  const report = result([event('x', 'created', 3), event('x', 'merged', 9), event('x', 'verified', 15),
    event('y', 'created', 10), event('y', 'merged', 11), event('y', 'merged', 12)])
  assert.equal(report.rows[0].value, 6)
  assert.equal(report.rows[1].value, null)
  assert.equal(report.tickets[1].status, 'unknown')
  assert.deepEqual(report.unfinished, [])
  assert.equal(report.gaps.length, 2)
})

test('one observation per subject and metric, with conflicting values withheld', () => {
  const metric = { id: 'recovery', unit: 'ms', version: 1 } as const
  const one = { scope, source: 'runner', subject: 'attempt', kind: 'sample', ...metric,
    occurredMs: 1, observedMs: 2, value: 1 } as const
  const duplicate = { ...one, source: 'mirror' }
  assert.equal(result([one, duplicate], { definitions: [metric] }).rows[0].eligible, 1)
  const conflict = result([one, { ...duplicate, value: 2 }], { definitions: [metric] })
  assert.equal(conflict.rows[0].value, null)
  assert.equal(conflict.rows[0].eligible, 1)
  assert.ok(conflict.gaps.length)
})

test('a disputed closing event is not proof of an open ticket', () => {
  const merged = event('x', 'merged', 20)
  const report = result([event('x', 'created', 0), merged, { ...merged, occurredMs: 21 }])
  assert.equal(report.rows[0].value, null)
  assert.deepEqual(report.unfinished, [])
  assert.ok(report.gaps.length)
})
