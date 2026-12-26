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
  assert.ok(v2.gaps.length)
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

test('keep old work, measure completions in [from, until) and never count the boundary twice', () => {
  const facts = [event('a', 'created', 10), event('b', 'created', 10), event('b', 'merged', 70),
    event('c', 'created', 1), event('c', 'merged', 49), event('d', 'created', 40), event('d', 'merged', 100)]
  const first = result(facts, { fromMs: 50 })
  assert.deepEqual(first.unfinished, [{ subject: 'a', ageMs: 90 }, { subject: 'd', ageMs: 60 }])
  assert.deepEqual(first.rows[0], { ...merge, unit: 'ms', eligible: 3, observed: 1, value: 60 })
  const next = result(facts, { fromMs: 100, untilMs: 150 })
  assert.deepEqual(next.rows[0], { ...merge, unit: 'ms', eligible: 2, observed: 1, value: 60 })
})

test('a conflict across the cutoff and a broken timestamp cannot shrink the denominator', () => {
  const closing = event('a', 'merged', 90)
  const facts = [event('a', 'created', 1), closing, { ...closing, occurredMs: 120, observedMs: 120 },
    event('b', 'created', NaN)]
  const report = result(facts)
  assert.equal(report.rows[0].eligible, 2)
  assert.equal(report.rows[0].observed, 0)
  assert.deepEqual(report.unfinished, [])
  assert.notEqual(report.cohortDigest, result(facts.slice(0, 2)).cohortDigest)
})

test('disputed and missing measurements count as eligible but never as successful', () => {
  const metric = { id: 'recovery', unit: 'ms', version: 1 } as const
  const sample = { scope, source: 'run/1', subject: 'a', kind: 'sample', ...metric,
    occurredMs: 10, observedMs: 10, value: 100 } as const
  const facts = [event('a', 'created', 10), sample, { ...sample, value: 20 },
    { ...sample, source: 'run/2', subject: 'b', observedMs: 0 }]
  const report = result(facts, { definitions: [metric, merge] })
  assert.deepEqual(report.rows[0], { ...metric, eligible: 2, observed: 0, value: null })
  assert.deepEqual(report.unfinished, [{ subject: 'a', ageMs: 90 }])
})

test('only the disputed endpoint becomes unknown, including reversed verification', () => {
  const report = result([event('a', 'created', 10), event('a', 'requested', 1), event('a', 'requested', 2),
    event('a', 'merged', 90), event('a', 'verified', 80), event('b', 'created', 5),
    event('b', 'requested', 2), event('b', 'requested', 3)])
  assert.equal(report.tickets[0].mergeMs, 80)
  assert.equal(report.tickets[0].verificationMs, null)
  assert.deepEqual(report.unfinished, [{ subject: 'b', ageMs: 95 }])
  assert.ok(report.gaps.length)
})

test('count a mirrored failure once and keep corrections, gaps and excluded evidence identifiable', () => {
  const failure = { ...event('t', 'failed', 20), event: 'attempt/5', correction: 'log/previous' }
  const facts = [event('t', 'created', 1), failure, { ...failure, source: 'copy/5' },
    event('t', 'merged', 60), event('t', 'intermediate', 70)]
  const report = result(facts)
  assert.equal(report.tickets[0].failures, 1)
  assert.equal(report.trail[1].correction, 'log/previous')
  assert.equal(report.tickets[0].mergeMs, null)
  assert.ok(report.gaps.length)
  assert.notEqual(result([...facts, event('t', 'verified', 140)]).cohortDigest,
    result([...facts, event('t', 'verified', 150)]).cohortDigest)
})

test('carry a pending verification across windows without recording the merge twice', () => {
  const facts = [event('a', 'requested', 0), event('a', 'created', 10), event('a', 'merged', 40),
    event('b', 'created', 10), event('b', 'closed', 45)]
  const pending = result(facts, { fromMs: 50 })
  assert.deepEqual(pending.rows.map(row => [row.eligible, row.observed]), [[0, 0], [1, 0]])
  assert.deepEqual(pending.unfinished, [])
  const verified = result([...facts, event('a', 'verified', 70)], { fromMs: 50 })
  assert.deepEqual(verified.rows.map(row => [row.eligible, row.observed, row.value]), [[0, 0, null], [1, 1, 70]])
  assert.deepEqual(verified.unfinished, [])
  const noCreation = result([event('z', 'requested', 10), event('z', 'verified', 70)])
  assert.equal(noCreation.rows[1].value, 60)
})

test('a dispute wholly outside the window cannot alter membership, even on a later reread', () => {
  const metric = { id: 'elapsed', unit: 'ms', version: 1 } as const
  const old = { scope, source: 'run', subject: 'x', kind: 'sample', ...metric, occurredMs: 10, observedMs: 10, value: 30 } as const
  const later = event('t', 'merged', 120)
  const finished = event('b', 'verified', 20)
  const report = result([old, { ...old, value: 60 }, event('t', 'created', 5), later,
    { ...later, occurredMs: 130, observedMs: 130 }, event('b', 'created', 0), finished,
    { ...finished, occurredMs: 30, observedMs: 30 }], { definitions: [merge, verified, metric], fromMs: 50 })
  assert.deepEqual(report.rows.map(row => [row.eligible, row.observed]), [[1, 0], [1, 0], [0, 0]])
  assert.deepEqual(report.unfinished, [{ subject: 't', ageMs: 95 }])
  const sample = result([old, { ...old, observedMs: 70 }], { definitions: [metric] })
  assert.deepEqual(sample.rows, [{ ...metric, eligible: 1, observed: 1, value: 30 }])
})

test('two selected sample versions do not count one another as missing', () => {
  const metric = { id: 'elapsed', unit: 'ms', version: 1 } as const
  const a = { scope, source: 's1', subject: 'x', kind: 'sample', ...metric, occurredMs: 1, observedMs: 1, value: 20 } as const
  const report = result([a, { ...a, source: 's2', version: 2, value: 30 }],
    { definitions: [metric, { ...metric, version: 2 }] })
  assert.deepEqual(report.rows.map(row => row.value), [20, 30])
  assert.deepEqual(report.gaps, [])
})

test('a native close at merge cannot hide a requested verification or a later landing', () => {
  const facts = [event('a', 'requested', 0), event('a', 'created', 10), event('a', 'closed', 40)]
  const report = (...more: typeof facts) => result([...facts, ...more], { fromMs: 50 }).rows
    .map(row => [row.eligible, row.observed, row.value])
  assert.deepEqual(report(), [[0, 0, null], [0, 0, null]])
  assert.deepEqual(report(event('a', 'merged', 40)), [[0, 0, null], [1, 0, null]])
  assert.deepEqual(report(event('a', 'merged', 40), event('a', 'verified', 70)), [[0, 0, null], [1, 1, 70]])
  assert.deepEqual(report(event('a', 'merged', 60)), [[1, 1, 50], [1, 0, null]])
  assert.deepEqual(report(event('a', 'verified', 60)), [[0, 0, null], [1, 1, 60]])
  // A missing creation time on an unrelated old ticket is outside this report.
  assert.deepEqual(result([...facts, event('x', 'closed', 40)], { fromMs: 50 }).gaps, [])
})
