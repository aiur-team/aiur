import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freezeMeasurement, measure, readMeasurement, type Fact, type Query } from './measure.ts'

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

test('a merge recorded before the ticket existed is never a success and never removes the ticket', () => {
  const facts = [event('a', 'merged', 0), event('a', 'created', 2)]
  for (const [fromMs, untilMs] of [[0, 1], [0, 3], [1, 3], [50, 100]]) {
    for (const order of [facts, facts.toReversed()]) {
      const report = result(order, { fromMs, untilMs })
      assert.deepEqual(report.tickets.map(t => [t.subject, t.status, t.mergeMs, t.ageMs]), [['a', 'unknown', null, null]])
      assert.deepEqual([report.rows[0].eligible, report.rows[0].observed], [1, 0])
      assert.ok(report.gaps.includes('a: inconsistent endpoint order'))
      assert.equal(report.gaps.includes('a: created after the cutoff'), untilMs === 1)
      assert.ok(!report.gaps.includes('a: missing creation time'))
      assert.deepEqual(report.later, [])
    }
  }
})

test('a request alone may come before the ticket, which is named apart until its creation', () => {
  const facts = [event('a', 'requested', 90), event('a', 'created', 110), event('future', 'created', 120)]
  const early = result(facts)
  assert.deepEqual([early.tickets, early.unfinished, early.gaps, early.later], [[], [], [], ['a']])
  // Its request stays in evidence. Both creations are after the cutoff.
  assert.deepEqual(early.trail.map(ref => [ref.kind, ref.occurredMs]), [['requested', 90]])
  assert.equal(early.excluded, 2)
  assert.deepEqual(result(facts, { untilMs: 110 }).later, ['a'])
  const next = result(facts, { untilMs: 111 })
  assert.deepEqual([next.later, next.unfinished], [[], [{ subject: 'a', ageMs: 1 }]])
  // Without any creation record the ticket stays in the count with a gap.
  const missing = result(facts.slice(0, 1))
  assert.deepEqual([missing.later, missing.tickets[0].status, missing.gaps], [[], 'unknown', ['a: missing creation time']])
})

test('request and proof before a known creation give no duration, and without contrary evidence they still do', () => {
  const proof = [event('a', 'requested', 10), event('a', 'verified', 70)]
  for (const untilMs of [75, 100]) {
    const report = result([...proof, event('a', 'created', 80)], { untilMs })
    assert.deepEqual([report.tickets[0].status, report.rows[1].value, report.rows[1].eligible], ['unknown', null, 1])
  }
  const plain = result(proof)
  assert.deepEqual([plain.tickets[0].status, plain.rows[1].value], ['verified', 60])
  // A proof cannot answer a request that came later.
  const reversed = result([event('b', 'created', 0), event('b', 'verified', 20), event('b', 'requested', 60)])
  assert.deepEqual([reversed.tickets[0].status, reversed.tickets[0].verificationMs], ['unknown', null])
})

test('an end before creation, or a merge before its last part, cannot close later work', () => {
  for (const kind of ['cancelled', 'closed', 'verified'] as const) {
    const report = result([event('a', kind, 5), event('a', 'created', 20)], { fromMs: 50 })
    assert.deepEqual(report.tickets.map(t => [t.status, t.mergeEligible, t.verificationEligible]), [['unknown', true, true]], kind)
  }
  const parts = result([event('b', 'created', 0), event('b', 'merged', 40), event('b', 'intermediate', 60)], { fromMs: 50 })
  assert.deepEqual([parts.tickets[0].status, parts.rows[0].eligible, parts.rows[0].observed], ['unknown', 1, 0])
  // A proof before the merge or before its request leaves the verification outstanding.
  for (const kind of ['merged', 'requested'] as const) {
    const proof = result([event('e', 'created', 0), event('e', 'verified', 20), event('e', kind, 60)], { fromMs: 50 })
    assert.deepEqual([proof.rows[1].eligible, proof.rows[1].observed], [1, 0], kind)
  }
  // Two claims that are both impossible cannot remove it either.
  const twice = result([event('c', 'merged', 1), event('c', 'merged', 2), event('c', 'created', 20)], { fromMs: 50 })
  assert.deepEqual([twice.tickets[0]?.status, twice.rows[0].eligible], ['unknown', 1])
  // A failure before the ticket is still evidence, and later work can finish normally.
  const failed = result([event('d', 'failed', 10), event('d', 'created', 20), event('d', 'merged', 60)])
  assert.deepEqual([failed.tickets[0].failures, failed.tickets[0].mergeMs], [1, 40])
  assert.equal(result([event('d', 'failed', 10), event('d', 'created', 20)], { untilMs: 15 }).tickets[0].failures, 1)
})

test('every creation claim counts at any cutoff, and a contested one starts no clock', () => {
  const claims = [event('a', 'created', 10), event('a', 'created', 120), event('a', 'merged', 50)]
  for (const untilMs of [100, 150]) {
    const report = result(claims, { untilMs })
    assert.equal(report.rows[0].observed, 0)
    assert.ok(report.gaps.includes('a: ambiguous created'))
  }
  // Both claims are after the cutoff, so the ticket did not exist under either.
  const both = [event('b', 'requested', 5), event('b', 'created', 110), event('b', 'created', 120)]
  assert.deepEqual(result(both).later, ['b'])
  assert.equal(result([...both, event('b', 'merged', 50)]).tickets[0].status, 'unknown')
  // A mirror of one creation is no second claim, and an unreadable time proves no later creation.
  const mirror = { ...event('c', 'created', 10), source: 'mirror' }
  assert.equal(result([event('c', 'created', 10), mirror, event('c', 'merged', 30)]).rows[0].value, 20)
  for (const damaged of [event('d', 'created', NaN), { ...event('d', 'created', 110), observedMs: 5 }]) {
    const report = result([event('d', 'requested', 5), damaged])
    assert.deepEqual([report.later, report.tickets[0].status], [[], 'unknown'])
  }
})

test('an end claimed inside and after the window is disputed, and claims only after it change nothing', () => {
  const created = event('a', 'created', 0), requested = event('a', 'requested', 0)
  for (const [kind, status] of [['merged', 'merged'], ['verified', 'verified'], ['cancelled', 'cancelled'], ['closed', 'unverified']] as const) {
    const facts = [created, requested, event('a', kind, 60)]
    const one = result(facts).tickets[0]
    assert.equal(one.status, status)
    // Whichever claim is true, this record does not say what happened before 100.
    const report = result([...facts, event('a', kind, 110)]), [ticket] = report.tickets
    assert.deepEqual(result([...facts, event('a', kind, 100)]).tickets, report.tickets)
    assert.deepEqual([ticket.status, ticket.mergeMs, ticket.verificationMs, ticket.ageMs], ['unknown', null, null, null], kind)
    assert.deepEqual([report.gaps.includes('a: ambiguous ' + kind), report.unfinished], [true, []])
    // Both claims leave the window open. The boundary itself is after it.
    const late = result([created, requested, event('a', kind, 100), event('a', kind, 110)])
    assert.deepEqual([late.tickets[0].status, late.tickets[0].ageMs, late.gaps], ['open', 100, []], kind)
  }
  // A mirror of the same time is no second claim, and other ends keep their own evidence.
  const mirror = { ...event('a', 'merged', 60), source: 'mirror' }
  assert.equal(result([created, event('a', 'merged', 60), mirror]).rows[0].value, 60)
  const proof = result([created, requested, event('a', 'verified', 50), event('a', 'closed', 60), event('a', 'closed', 110)])
  assert.equal(proof.rows[1].value, 50)
  // The request starts the other clock, so its dispute withholds only that duration.
  const twice = result([created, requested, event('a', 'requested', 110), event('a', 'merged', 60), event('a', 'verified', 70)])
  assert.deepEqual(twice.rows.map(row => row.value), [60, null])
})

test('a merge claimed before and after a window keeps its ticket in the count of that window', () => {
  const facts = [event('a', 'created', 0), event('a', 'merged', 40), event('a', 'closed', 40)]
  assert.deepEqual(result(facts, { fromMs: 50 }).tickets, [])
  const report = result([...facts, event('a', 'merged', 110)], { fromMs: 50 })
  assert.deepEqual(report.rows.map(row => [row.eligible, row.observed]), [[1, 0], [1, 0]])
  assert.deepEqual(report.unfinished, [])
})

test('a dispute across the cutoff ignores order and copies, and leaves parts and other tickets alone', () => {
  const claim = event('a', 'merged', 110)
  const facts = [event('a', 'created', 0), event('a', 'intermediate', 20), event('a', 'merged', 60), claim,
    event('b', 'created', 0), event('b', 'intermediate', 20), event('b', 'merged', 70), event('b', 'intermediate', 110),
    event('b', 'failed', 30), event('b', 'failed', 110)]
  const report = result(facts)
  // Parts and failures are separate events, so one after the window disputes and counts nothing.
  assert.deepEqual(report.tickets.map(({ subject, status, mergeMs }) => [subject, status, mergeMs]), [['a', 'unknown', null], ['b', 'merged', 70]])
  assert.deepEqual([report.gaps, report.tickets[1].failures], [['a: ambiguous merged'], 1])
  assert.deepEqual(result([...facts, { ...claim, observedMs: 130 }]).tickets, report.tickets)
  const turned = result(facts.toReversed())
  assert.deepEqual([turned.tickets.toReversed(), turned.gaps], [report.tickets, report.gaps])
  // Once the window holds both claims the answer is still the same.
  assert.equal(result(facts, { untilMs: 150 }).tickets[0].status, 'unknown')
  assert.equal(measure({ ...base, facts: [...facts, { ...claim, scope: ['factory', 'other', 'v1'] }] }, allow), 'forbidden')
})

test('another valid end decides beside a disputed one, a proof before a merge and a merge before a close', () => {
  const rows = [['merged', 'verified', 'verified'], ['closed', 'verified', 'verified'], ['verified', 'merged', 'merged'],
    ['closed', 'merged', 'merged'], ['merged', 'closed', 'unverified'], ['merged', 'cancelled', 'cancelled']] as const
  for (const [disputed, valid, status] of rows) {
    const report = result([event('a', 'created', 0), event('a', disputed, 60), event('a', disputed, 110), event('a', valid, 70)])
    assert.equal(report.tickets[0].status, status, disputed + ' beside ' + valid)
    assert.ok(report.gaps.includes('a: ambiguous ' + disputed))
  }
})

test('an end with an unusable time never leaves its ticket open, and a damaged later claim still disputes', () => {
  const created = event('a', 'created', 0)
  // A time in nanoseconds is a number after the cutoff, but not a time.
  for (const at of [Number.MAX_SAFE_INTEGER + 1, 1.8e18, Infinity, 110.5]) {
    const report = result([created, event('a', 'merged', at)])
    assert.deepEqual([report.tickets[0].status, report.unfinished, report.gaps], ['unknown', [], ['invalid source or time']], String(at))
  }
  const early = { ...event('a', 'merged', 110), observedMs: 5 }
  const report = result([created, event('a', 'merged', 60), early])
  assert.deepEqual([report.tickets[0].status, report.tickets[0].mergeMs], ['unknown', null])
  // Alone it is still a time after the window.
  assert.equal(result([created, early]).tickets[0].status, 'open')
})

function freeze(facts: Fact[], knownAtMs = 100, options: Partial<Query> = {}) {
  const saved = freezeMeasurement({ ...base, facts, knownAtMs, ...options }, allow)
  assert.ok(typeof saved === 'object', String(saved))
  return saved
}

function reopen({ receipt, data }: ReturnType<typeof freeze>) {
  const result = readMeasurement(receipt, data, allow)
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('an old delivery report keeps its open ticket when a closing PR is learned later', () => {
  const facts = [event('b', 'created', 10), event('b', 'intermediate', 35)]
  const first = freeze(facts)
  const saved = JSON.parse(JSON.stringify(first))
  facts.push({ ...event('b', 'merged', 80), observedMs: 120 })
  assert.equal(freezeMeasurement({ ...base, facts, knownAtMs: 100 }, allow), 'incompatible-export')
  const latest = freeze(facts, 120, { evidenceDigest: 'E2' })
  const old = reopen(saved), updated = reopen(latest)
  assert.deepEqual([old.scope, old.fromMs, old.untilMs, old.knownAtMs, old.evidenceDigest], [scope, 0, 100, 100, 'E1'])
  assert.deepEqual(old.report.unfinished, [{ subject: 'b', ageMs: 90 }])
  assert.deepEqual([updated.untilMs, updated.knownAtMs, updated.evidenceDigest], [100, 120, 'E2'])
  assert.deepEqual([updated.report.tickets[0].mergeMs, updated.report.unfinished], [70, []])
  assert.equal(updated.report.cohortDigest, result(facts, { evidenceDigest: 'E2' }).cohortDigest)
  assert.deepEqual(reopen(first), old)
  assert.notEqual(freeze(facts, 121, { evidenceDigest: 'E2' }).receipt.digest, latest.receipt.digest)
})

test('a corrected experiment observation belongs to the supplied export only', () => {
  const app = ['product', 'editor', 'game', 'v2'] as const
  const metric = { id: 'latency', unit: 'ms', version: 1 } as const
  const sample = { scope: app, subject: 'load', kind: 'sample', ...metric, source: 'first',
    occurredMs: 90, observedMs: 95, value: 9, private: 'not a reference' } as const
  const corrected = { ...sample, source: 'second', correction: 'first', observedMs: 110, value: 12 }
  const options = { scope: app, definitions: [metric] }
  const old = freeze([sample], 100, options)
  assert.ok(!old.data.includes('not a reference'))
  assert.equal(freezeMeasurement({ ...base, ...options, knownAtMs: 100, facts: [corrected] }, allow), 'incompatible-export')
  const later = freeze([corrected], 110, { ...options, evidenceDigest: 'E2' })
  assert.deepEqual(reopen(later).report.rows, [{ ...metric, eligible: 1, observed: 1, value: 12 }])
  const copy = reopen(old)
  copy.report.rows[0].value = 100
  assert.equal(reopen(old).report.rows[0].value, 9)
  assert.equal(readMeasurement(old.receipt, old.data, s => s[0] === 'product' && s[3] === 'v1'), 'forbidden')
})

test('the observation cutoff covers the full window and all supplied evidence, including mirrors', () => {
  const created = event('t', 'created', 0)
  for (const knownAtMs of [99, 100.5, Infinity, NaN]) {
    assert.equal(freezeMeasurement({ ...base, knownAtMs, facts: [] }, allow), 'invalid-window')
  }
  for (const observedMs of [101, -1, NaN, Infinity]) {
    assert.equal(freezeMeasurement({ ...base, knownAtMs: 100,
      facts: [created, { ...created, observedMs }] }, allow), 'incompatible-export')
  }
  assert.equal(freezeMeasurement({ ...base, knownAtMs: 100, definitions: [{ ...merge, version: 2 }], facts: [] }, allow), 'unsupported-version')
  const report = reopen(freeze([created, event('t', 'merged', 100)]))
  assert.deepEqual(report.report.unfinished, [{ subject: 't', ageMs: 100 }])
})

test('every read rechecks scope and matches the original receipt without recollecting facts', () => {
  const created = event('ticket', 'created', 5)
  let reads = 0, allowed = true
  const grant = () => allowed
  const query = { ...base, knownAtMs: 100, get facts() { reads++; return [created] } }
  assert.equal(freezeMeasurement(query, () => false), 'forbidden')
  assert.equal(reads, 0)
  const first = freezeMeasurement(query, grant)
  assert.ok(typeof first === 'object')
  const { receipt, data } = first, another = freeze([event('other', 'created', 3)])
  for (let i = 0; i < 20; i++) assert.deepEqual(reopen(first).report.unfinished, [{ subject: 'ticket', ageMs: 95 }])
  assert.equal(reads, 1)
  assert.equal(readMeasurement(receipt, another.data, grant), 'invalid-report')
  assert.equal(readMeasurement(receipt, data + ' ', grant), 'invalid-report')
  for (const change of [{ scope: ['factory', 'different', 'v1'] as const }, { knownAtMs: 101 }, { fromMs: 1 },
    { untilMs: 99 }, { evidenceDigest: 'E2' }]) {
    assert.equal(readMeasurement({ ...receipt, ...change }, data, grant), 'invalid-report')
  }
  allowed = false
  assert.equal(readMeasurement(receipt, data, grant), 'forbidden')
  assert.equal(readMeasurement(receipt, 'broken', () => { throw Error('unavailable') }), 'forbidden')
  const foreign = { ...created, observedMs: 101, scope: ['factory', 'different', 'v1'] as const }
  assert.equal(freezeMeasurement({ ...base, knownAtMs: 100, facts: [created, foreign] }, allow), 'forbidden')
})

test('freezing reads only declared fields and cannot stamp a different observation time', () => {
  let reads = 0
  const first = { ...event('t', 'created', 1), get observedMs() { reads++; return reads === 1 ? 100 : 101 },
    get attachment(): never { throw Error('must not open attachments') } }
  const report = reopen(freeze([first]))
  assert.equal(reads, 1)
  assert.equal(report.report.trail[0].observedMs, 100)
  const foreign = { ...event('t', 'created', 1), scope: ['factory', 'other', 'repo'] as const,
    get observedMs(): never { throw Error('must not read another project') } }
  assert.equal(freezeMeasurement({ ...base, knownAtMs: 100, facts: [foreign] }, allow), 'forbidden')
})
