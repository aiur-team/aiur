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

const push = { workflow: 'ci-1', event: 'push', ref: 'refs/heads/main' }
const target = { ...A, trigger: push }
const passed = { ...green, trigger: push }
const queue = { ...green, trigger: { ...push, event: 'merge_group' }, order: 10, attempt: 'queue' }
const branch = (observations: Snapshot['observations']) => health({ ...snapshot, required: [target], observations })

test('a reused commit needs the required workflow, event and ref before ordering reruns', () => {
  const failed = { ...passed, result: 'failure' }
  const pending = { ...passed, result: 'queued' }
  const retry = { ...passed, attempt: 'retry', order: 2 }
  for (const other of [queue, { ...queue, trigger: { ...push, event: 'pull_request' } },
    { ...queue, trigger: { ...push, workflow: 'ci-2' } },
    { ...queue, trigger: { ...push, ref: 'refs/heads/Main' } }]) {
    assert.equal(branch([other]).verdict, 'missing')
    for (const [current, expected] of [[[pending], 'pending'], [[failed], 'fail'], [[passed], 'pass'],
      [[failed, retry], 'pass'], [[failed, { ...retry, order: undefined }], 'unknown']] as const) {
      assert.equal(branch([other, ...current]).verdict, expected)
      assert.equal(branch([other, ...current].reverse()).verdict, expected)
    }
  }
  const dual = health({ ...snapshot, required: [target, { ...A, trigger: queue.trigger }], observations: [passed] })
  assert.equal(dual.verdict, 'missing')
  assert.match(dual.reasons[0], /merge_group/)
})

test('a missing workflow identity cannot qualify a target or silently hide a newer run', () => {
  for (const trigger of [undefined, { ...push, workflow: ' ' }, { ...push, event: '' }, { ...push, ref: '' }]) {
    const unknown = { ...queue, trigger }
    assert.equal(branch([unknown]).verdict, 'unknown')
    assert.equal(branch([unknown, passed]).verdict, 'unknown')
    assert.equal(branch([passed, { ...unknown, producer: 'unrelated' }]).verdict, 'pass')
    if (trigger) {
      assert.equal(health({ ...snapshot, required: [{ ...A, trigger }], observations: [passed] }).verdict, 'policyUnknown')
    }
  }
  assert.equal(health({ ...snapshot, required: [{ ...target, kind: 'status' }], observations: [] }).verdict, 'policyUnknown')
  assert.equal(health({ ...snapshot, required: [A], observations: [queue] }).verdict, 'pass')
  assert.equal(health({ ...snapshot, required: [target], observations: [passed], complete: false }).verdict, 'unknown')
})

test('one attempt with conflicting trigger identities cannot establish a pass', () => {
  const alias = { ...queue, attempt: passed.attempt }
  assert.equal(branch([passed, alias]).verdict, 'unknown')
  assert.equal(branch([alias, passed]).verdict, 'unknown')
  assert.equal(branch([passed, { ...passed, trigger: { ref: push.ref, event: push.event, workflow: push.workflow } }]).verdict, 'pass')
  const tag = { ...passed, trigger: { ...push, ref: 'refs/tags/main' } }
  assert.equal(branch([tag]).verdict, 'missing')
})
