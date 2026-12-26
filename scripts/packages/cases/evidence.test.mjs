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
  const checked = checkTable(table, grantRevision =>
    readProofs({ ...scope, grantRevision }, { scope, proofs: [] }) === null ? 'hidden' : 'shown')
  const id = caseFor(plan)
  const live = { operation: 'readProofs', environment: 'node', kind: 'live' }
  const report = assess({ digest: plan.digest, required: [id, live], observations: [checked.row] })
  assert.deepEqual(report, { passed: [id], failed: [], unverified: [live], history: [checked.row] })
  assert.equal(inspect(plan, [checked]).status, 'passed')
  assert.equal(inspect({ ...plan, digest: 'reader-v2' }, [checked]).status, 'unverified')
  const fault = inspect(plan, [checkTable(table, ignoreChange)])
  assert.equal(fault.status, 'failed')
  assert.deepEqual(fault.failure, { input: 'changed', expected: 'hidden', actual: 'shown' })
})
