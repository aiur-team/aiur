import assert from 'node:assert/strict'
import test from 'node:test'
import { latestChecks } from '../../pr-evidence-check/src/checks.ts'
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

type Row = Snapshot['observations'][number]
const lost = undefined as never
/** Both rules, with and without a trigger, in both row orders. */
function both(rows: Row[], named: string, native = named, why = JSON.stringify(rows)) {
  for (const list of [rows, rows.toReversed()]) {
    assert.equal(branch(list).verdict, named, 'named trigger: ' + why)
    assert.equal(health({ ...snapshot, required: [A], observations: list }).verdict, native, 'no trigger: ' + why)
  }
}

test('a negative order is unknown here too', () => {
  both([{ ...passed, order: -1 }], 'unknown')
  both([passed, { ...passed, attempt: 'next', order: -2, result: 'failure' }], 'unknown')
})

test('one attempt reported on two commits cannot establish a pass', () => {
  // Another attempt on another commit says nothing.
  both([passed, { ...passed, sha: 'G' }], 'unknown')
  both([passed, { ...passed, sha: 'G', trigger: lost }], 'unknown')
  both([passed, { ...passed, sha: 'G', attempt: 'next', order: 9, result: 'failure' }], 'pass')
})

test('a newer run that lost its commit, producer or name could be ours', () => {
  // An older one could not change the answer.
  for (const gone of [{ sha: lost }, { producer: lost }, { context: lost }]) {
    both([passed, { ...passed, ...gone, attempt: 'next', order: 2, result: 'failure' }], 'unknown')
    both([{ ...passed, order: 2 }, { ...passed, ...gone, attempt: 'early', order: 1, result: 'failure' }], 'pass')
  }
})

test('a run without its full trigger keeps the answer unknown, whatever its result or order', () => {
  for (const trigger of [lost, {}, { event: 'merge_group', ref: push.ref }, { ...push, workflow: ' ' }, { workflow: 'ci-2' }] as never[]) {
    for (const result of ['success', 'failure', 'queued', 'unrecognized']) for (const order of [1, 3, undefined]) {
      const row = { ...passed, attempt: 'other', order, result, trigger }
      assert.equal(branch([{ ...passed, order: 2 }, row]).verdict, 'unknown')
      assert.equal(branch([row, { ...passed, order: 2 }]).verdict, 'unknown')
      // It cannot be a run of this check on this commit.
      for (const elsewhere of [{ sha: 'G' }, { context: 'B' }, { producer: 'app-Y' }, { kind: 'status' as const }])
        assert.equal(branch([{ ...passed, order: 2 }, { ...row, ...elsewhere }]).verdict, 'pass')
    }
  }
  // It lost its commit, producer or name as well, so it could be one.
  for (const gone of [{ sha: lost }, { producer: lost }, { context: ' ' }])
    assert.equal(branch([{ ...passed, order: 2 }, { ...passed, ...gone, attempt: 'other', order: 1, trigger: lost }]).verdict, 'unknown')
  // Only a complete other trigger is somebody else's run.
  assert.equal(branch([passed, { ...queue, result: 'failure' }]).verdict, 'pass')
})

test('one attempt with two other triggers hides no run of this check', () => {
  // The rule names neither of them. Still, nobody can tell which run this attempt was.
  const schedule = { ...push, event: 'schedule' }
  for (const attempt of ['second', ' ']) for (const result of ['success', 'failure']) {
    const twice = [queue.trigger, schedule].map(trigger => ({ ...passed, attempt, order: 2, result, trigger }))
    for (const rows of [twice, [passed, ...twice], [...twice, passed], [twice[0], passed, twice[1]]])
      for (const list of [rows, rows.toReversed()]) assert.equal(branch(list).verdict, 'unknown')
    // One run with one full other trigger is left out, also without an attempt ID. That was so before PR Evidence was asked.
    assert.equal(branch([passed, twice[0]]).verdict, 'pass')
    assert.equal(branch([passed, twice[0], { ...twice[1], attempt: 'third' }]).verdict, 'pass')
  }
})

test('the trigger of a run plays no part if the rule names none', () => {
  for (const trigger of [queue.trigger, lost]) {
    both([passed, { ...passed, trigger }], 'unknown', 'pass')
    both([passed, { ...passed, trigger, result: 'failure' }], 'unknown')
  }
  both([passed, { ...queue, result: 'failure' }], 'pass', 'fail')
  // Here a failed push is older than a passed queue run, because one order counts for both.
  both([{ ...passed, order: 3, result: 'failure' }, { ...queue, order: 9 }], 'fail', 'pass')
  // Details that Branch Health does not know cannot split one run into two.
  both([passed, { ...passed, checkRef: 'copy', pr: 7 } as Row], 'pass')
})

test('each rule is read alone, so no rule, a doubled rule and two rules on one commit stay apart', () => {
  const read = (required: Snapshot['required'], observations: Row[]) => health({ ...snapshot, required, observations })
  assert.equal(read([], []).verdict, 'pass')
  assert.equal(read([target, target], [passed]).verdict, 'pass')
  const queued = { ...A, trigger: queue.trigger }, failed = { ...queue, result: 'failure' }
  assert.equal(read([target, queued], [passed, queue]).verdict, 'pass')
  assert.deepEqual(read([target, queued], [passed, failed]).reasons, ['check A (app-X ci-1 merge_group refs/heads/main) fail'])
  // The second rule names no trigger and reads both runs.
  assert.deepEqual(read([target, A], [passed, failed]).reasons, ['check A (app-X) fail'])
})

test('a host that gives the rerun number as order gets a wrong green', () => {
  // Limit: run 9 is newer than run 8, but nothing in these rows says so.
  const run8 = { ...passed, attempt: 'run 8', order: 2 }, run9 = { ...passed, attempt: 'run 9', order: 1, result: 'failure' }
  both([run8, run9], 'pass')
  both([{ ...run8, order: 82 }, { ...run9, order: 91 }], 'fail')
})

test('Branch Health and PR Evidence agree on every complete history of up to three runs', () => {
  const verdicts: Record<string, string> = { success: 'pass', failure: 'fail', queued: 'pending' }
  const runs = [1, 2, 3].flatMap(order => Object.keys(verdicts).flatMap(result => [push, queue.trigger].map(trigger => ({ ...A, sha: 'H', order, result, trigger }))))
  const orders = [[[0]], [[0, 1], [1, 0]], [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]]
  let compared = 0
  function compare(history: Row[]) {
    const ours = history.filter(row => row.trigger!.event === 'push').sort((a, b) => b.order! - a.order!)
    const expected = !ours.length ? 'missing' : new Set(ours.map(row => row.order)).size < ours.length ? 'unknown' : verdicts[ours[0].result]
    for (const order of orders[history.length - 1]) {
      const rows = order.map(i => history[i])
      const checks = latestChecks({ repo: snapshot.repo, head: 'H', required: [{ context: 'A', producer: 'app-X', trigger: push }],
        pages: [{ runs: rows.map(({ kind: _, ...row }) => ({ ...row, repo: snapshot.repo })) }] })
      assert.ok(checks !== 'invalidEvidence')
      const [{ unknown, latest }] = checks
      const other = unknown ? 'unknown' : latest ? verdicts[latest.result] : 'missing'
      if (branch(rows).verdict !== expected || other !== expected) assert.deepEqual([branch(rows).verdict, other], [expected, expected], JSON.stringify(rows))
      compared++
    }
  }
  for (const a of runs) {
    compare([{ ...a, attempt: 'a' }])
    for (const b of runs) {
      compare([{ ...a, attempt: 'a' }, { ...b, attempt: 'b' }])
      for (const c of runs) compare([{ ...a, attempt: 'a' }, { ...b, attempt: 'b' }, { ...c, attempt: 'c' }])
    }
  }
  assert.equal(compared, 18 + 2 * 18 ** 2 + 6 * 18 ** 3)
})
