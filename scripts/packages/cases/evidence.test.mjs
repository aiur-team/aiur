import assert from 'node:assert/strict'
import test from 'node:test'
import { assess } from '@aiur/group-testing/assess'
import { caseFor, inspect } from '@aiur/verify/evidence'
import { readProofs } from '@aiur/verify/page'
import { checkTable } from '@aiur/verify/table'

test('Tests and Verify accept a checked reader and expose a stale grant', () => {
  const scope = { actor: 'me', account: 'studio', project: 'game', repository: 'studio/game', grantRevision: 'r1' }
  const plan = {
    project: 'game', subject: 'Verify', operation: 'readProofs', environment: 'node', digest: 'reader-v1',
    rule: 'Require the saved grant', method: 'typescript', checker: process.version, producer: 'consumer',
    harness: 'grant-table', assumptions: 'Empty saved report', bounds: 'Three revisions', cases: 3, outside: 'UI',
  }
  const ignoreChange = revision => revision ? 'shown' : 'hidden'
  const table = {
    plan, positive: 'current', trace: { observationId: 'one', attempt: 'first', evidence: 'reader-table' },
    rows: [
      { label: 'current', input: 'r1', expected: 'shown' },
      { label: 'changed', input: 'r2', expected: 'hidden' },
      { label: 'empty', input: '', expected: 'hidden' },
    ],
    control: { label: 'changed', wrong: 'shown', run: ignoreChange },
  }
  const read = grantRevision =>
    readProofs({ ...scope, grantRevision }, { scope, proofs: [] }) === null ? 'hidden' : 'shown'
  const checked = checkTable(table, read)
  const id = caseFor(plan)
  const live = { operation: 'readProofs', environment: 'node', kind: 'live' }
  const report = assess({ digest: plan.digest, required: [id, live], observations: [checked.row] })
  assert.deepEqual(report, { passed: [id], failed: [], unverified: [live], history: [checked.row] })
  assert.equal(inspect(plan, [checked]).status, 'passed')
  assert.equal(inspect({ ...plan, digest: 'reader-v2' }, [checked]).status, 'unverified')
  const fault = inspect(plan, [checkTable(table, ignoreChange)])
  assert.equal(fault.status, 'failed')
  assert.deepEqual(fault.failure, { input: 'changed', expected: 'hidden', actual: 'shown' })

  const judge = captures => assess({ digest: plan.digest, required: [id, live], observations: captures.map(({ row }) => row) })
  const verify = captures => { const { status, reason } = inspect(plan, captures); return [status, reason] }
  const attempt = (trace, run, digest = plan.digest) => checkTable({ ...table, plan: { ...plan, digest }, trace }, run)
  const first = { observationId: 'two', attempt: 'second', evidence: 'failed-table' }
  const unordered = attempt(first, ignoreChange), failure = attempt({ ...first, order: 1 }, ignoreChange)
  const retry = attempt({ observationId: 'three', attempt: 'third', evidence: 'retry-table', order: 2 }, read)
  assert.deepEqual([unordered, failure, retry].map(({ row }) => row.result), ['fail', 'fail', 'pass'])
  // Nobody knows which attempt came last, so neither arrival order may decide.
  for (const runs of [[unordered, retry], [retry, unordered]]) {
    assert.deepEqual(judge(runs), { passed: [], failed: [], unverified: [id, live], history: runs.map(({ row }) => row) })
    assert.deepEqual(verify(runs), ['unverified', 'No conclusive result'])
  }
  // The order settles it. A second delivery adds nothing, and the failure stays visible.
  for (const runs of [[failure, retry, structuredClone(failure)], [retry, failure, structuredClone(failure)]]) {
    assert.deepEqual(judge(runs), { passed: [id], failed: [], unverified: [live], history: runs.slice(0, 2).map(({ row }) => row) })
    assert.equal(inspect(plan, runs).status, 'passed')
  }

  // One report with two answers spoils the batch, although it is about an earlier digest.
  const earlier = { observationId: 'zero', attempt: 'early', evidence: 'early-table' }
  const old = attempt(earlier, read, 'reader-v0'), disputed = attempt(earlier, ignoreChange, 'reader-v0')
  assert.deepEqual([old, disputed].map(({ row }) => row.result), ['pass', 'fail'])
  assert.deepEqual(judge([old, structuredClone(old), checked]), report)
  assert.equal(inspect(plan, [old, structuredClone(old), checked]).status, 'passed')
  for (const runs of [[old, disputed, checked], [disputed, checked, old]]) {
    assert.equal(judge(runs), 'invalid_evidence')
    assert.deepEqual(verify(runs), ['unverified', 'Conflicting copies of one report'])
  }
})
