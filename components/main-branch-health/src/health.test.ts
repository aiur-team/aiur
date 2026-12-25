import assert from 'node:assert/strict'
import test from 'node:test'
import { health, type Snapshot } from './health.ts'

// Simulated repository reader. The panel receives a saved, policy-scoped listing.
const A = { kind: 'check', context: 'A', producer: 'app-X' } as const
const B = { ...A, context: 'B' }
const snapshot = {
  repo: 'example/project', branch: 'main', tip: 'H', policyRev: 'rules-2',
  required: [A, B], complete: true, observedAtMs: 123,
}
const green = { ...A, sha: 'H', attempt: 'first', order: 1, result: 'success' }
const queued = { ...green, ...B, result: 'queued' }
const panel = (observations: Snapshot['observations'], complete = true) =>
  health({ ...snapshot, observations, complete })

test('queued, absent, incomplete and recovered checks have distinct explanations', () => {
  const waiting = panel([green, queued])
  assert.equal(waiting.verdict, 'pending')
  assert.deepEqual(waiting.reasons, ['check B (app-X) pending'])
  assert.equal(panel([green]).verdict, 'missing')
  assert.equal(panel([green], false).verdict, 'unknown')
  const both = [green, { ...queued, result: 'success' }]
  assert.equal(panel(both, false).verdict, 'unknown')
  assert.equal(panel(both).verdict, 'pass')
  assert.equal(panel([...both, { ...queued, attempt: 'retry', order: 2, result: 'failure' }]).verdict, 'fail')
})

test('previous green, PR and merge group cannot replace a pending or failed target', () => {
  const other = ['previous', 'pr', 'group'].map(sha =>
    ({ ...queued, sha, result: 'success', order: 4, attempt: 'fourth' }))
  for (const result of ['in_progress', 'failure']) {
    const current = { ...queued, order: 3, attempt: 'third', result }
    const rows = [green, current, ...other]
    const view = panel(rows)
    assert.equal(view.verdict, result === 'failure' ? 'fail' : 'pending')
    assert.deepEqual(panel(rows.reverse()), view)
    assert.equal(view.tip, 'H')
    assert.equal(view.policyRev, 'rules-2')
    assert.equal(view.observedAtMs, 123)
  }
  assert.equal(panel([green, ...other]).verdict, 'missing')
})

test('a rerun supersedes only its own producer, kind and context', () => {
  const failed = { ...green, attempt: 'again', order: 2, result: 'failure' }
  const sibling = { ...queued, result: 'success' }
  const rows = [failed, green, sibling, { ...green, producer: 'app-Y', order: 3 },
    { ...green, kind: 'status' as const, order: 4 }]
  assert.equal(panel(rows).verdict, 'fail')
  assert.deepEqual(panel(rows.reverse()).reasons, ['check A (app-X) fail'])
  const retry = { ...green, order: 3, attempt: 'retry' }
  assert.equal(panel([retry, ...rows]).verdict, 'pass')
  assert.equal(panel([retry, ...rows, { ...failed, ...B }]).verdict, 'fail')
  const status = { ...A, kind: 'status' as const }
  const input = { ...snapshot, required: [status] }
  assert.equal(health({ ...input, observations: [green] }).verdict, 'missing')
  assert.equal(health({ ...input, observations: [{ ...green, ...status }] }).verdict, 'pass')
})

test('duplicate rows agree, but conflicting or unordered attempts cannot prove success', () => {
  const pass = { ...queued, result: 'success' }
  assert.equal(panel([green, pass, pass]).verdict, 'pass')
  for (const change of [{ result: 'failure' }, { order: 2 },
    { attempt: 'other' }, { attempt: 'other', order: undefined }, { order: NaN }]) {
    const rows = [green, pass, { ...pass, ...change }]
    assert.equal(panel(rows).verdict, 'unknown')
    assert.deepEqual(panel(rows.reverse()), panel(rows))
  }
  assert.equal(panel([green, { ...pass, result: 'unrecognized' }]).verdict, 'unknown')
  assert.equal(panel([green, { ...pass, result: 'cancelled' }]).verdict, 'fail')
})

test('an unknown policy cannot produce a vacuous pass', () => {
  assert.equal(health({ ...snapshot, required: null, observations: [] }).verdict, 'policyUnknown')
  assert.equal(health({ ...snapshot, policyRev: '', observations: [] }).verdict, 'policyUnknown')
})
