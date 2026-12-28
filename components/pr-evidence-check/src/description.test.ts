import assert from 'node:assert/strict'
import test from 'node:test'
import { latestChecks, type CheckRun } from './checks.ts'
import { verify, type Inspection, type Receipt, type DescriptionRequest } from './verify.ts'
import { requestDescriptionCheck, type RefreshHost } from './refresh.ts'

const pull = { repo: 'owner/factory', pr: 8, head: 'H', scopeHash: 'scope', policyRev: 'R' }
const tests = { kind: 'check', context: 'test', producer: 'ci', scope: 'commit' } as const
const body = { kind: 'check', context: 'description', producer: 'ci', scope: 'pr',
  checkRef: 'rules-1', descriptionRev: 'D2' } as const
const passed = { ...tests, repo: pull.repo, sha: pull.head, attempt: 'test', result: 'success' }
const checked = { ...pull, ...body, sha: pull.head, attempt: 'second', order: 2, result: 'success' }
const late = { ...checked, descriptionRev: 'D1', attempt: 'first', order: 1 }
const snapshot = (rows: Receipt[]): Inspection => ({
  ...pull, checksComplete: true, required: [tests, body], evidence: [passed, ...rows],
})
const testName = '["check","test","ci"]', bodyName = '["check","description","ci"]'

test('editing a description on the same head invalidates only its own check', () => {
  const before = verify(snapshot([late, late]))
  assert.ok(typeof before === 'object')
  assert.deepEqual(before.satisfied, [testName])
  assert.deepEqual(before.stale, [bodyName])
})

function review(input: Inspection) {
  const result = verify(input)
  assert.notEqual(result, 'invalidEvidence')
  assert.ok(typeof result === 'object')
  return result
}

function refreshOf(input: Inspection) {
  const action = review(input).descriptions?.[0]
  assert.ok(action?.kind === 'refresh')
  return action.request
}

test('description evidence survives page collection, but conflicting copies cannot authorize a write', () => {
  const rule = { context: body.context, producer: body.producer, pr: pull.pr }
  const pages = (runs: CheckRun[]) => latestChecks({
    repo: pull.repo, head: pull.head, required: [rule], pages: [{ runs }],
  })
  const rows = pages([checked])
  assert.ok(typeof rows === 'object')
  const current = review(snapshot(rows[0].receipts))
  assert.deepEqual(current.satisfied, [testName, bodyName])
  assert.equal(current.descriptions?.[0].kind, 'checked')
  const conflict = { ...checked, descriptionRev: 'D1' }
  assert.equal(verify(snapshot([checked, conflict])), 'invalidEvidence')
  const other = pages([checked, conflict])
  assert.ok(typeof other === 'object')
  assert.equal(other[0].unknown, 'contradictory attempt')
})

test('only an identified miss or stale receipt calls for a fresh check', () => {
  assert.deepEqual(refreshOf(snapshot([])), refreshOf(snapshot([late])))
  for (const result of ['queued', 'pending', 'in_progress', 'cancelled', 'failure', 'timed_out']) {
    const report = review(snapshot([late, { ...checked, result }, late]))
    assert.deepEqual(report.satisfied, [testName])
    assert.deepEqual(report[result === 'failure' ? 'failed' : 'unknown'], [bodyName])
    assert.equal(report.descriptions, undefined)
  }
  const unreadable = { ...snapshot([late]), checksComplete: false }
  assert.equal(review(unreadable).descriptions, undefined)
  for (const rule of [{ ...body, checkRef: undefined }, { ...body, descriptionRev: null }]) {
    const result = review({ ...snapshot([checked]), required: [tests, rule] })
    assert.deepEqual(result.unknown, [bodyName])
    assert.deepEqual(result.satisfied, [testName])
    assert.equal(result.descriptions, undefined)
  }
  assert.equal(review(snapshot([{ ...checked, descriptionRev: undefined }])).descriptions, undefined)
  for (const rule of [{ ...body, scope: 'commit' }, { ...body, kind: 'artifact' }] as const)
    assert.equal(verify({ ...snapshot([]), required: [rule] }), 'invalidEvidence')
})

test('a changed subject, check or attempt invalidates the exact protected write reference', () => {
  const proof = (input: Inspection) => {
    const answer = review(input).descriptions?.[0]
    assert.ok(answer?.kind === 'checked')
    return answer.proofRef
  }
  const accepted = proof(snapshot([checked]))
  assert.equal(proof(snapshot([checked, late, checked])), accepted)
  assert.notEqual(proof(snapshot([{ ...checked, attempt: 'third' }])), accepted)
  const first = refreshOf(snapshot([late])).key
  for (const change of [{ repo: 'other' }, { pr: 9 }, { head: 'J' }, { policyRev: 'R2' }, { scopeHash: 's2' },
    { context: 'other' }, { producer: 'other' }, { checkRef: 'rules-2' }, { descriptionRev: 'D3' }]) {
    const changed = { ...snapshot([]), ...change, required: [{ ...body, ...change }] }
    assert.notEqual(refreshOf(changed).key, first)
    const evidence = [{ ...checked, ...change, sha: changed.head }]
    assert.notEqual(proof({ ...changed, evidence }), accepted)
  }
})

test('an active check on this description survives a newer rerun of stale text across pages', () => {
  const newer = { ...late, order: 3, attempt: 'late rerun' }
  const rule = { context: body.context, producer: body.producer, pr: pull.pr }
  const listed = (row: Receipt) => {
    const checks = latestChecks({ repo: pull.repo, head: pull.head, required: [rule],
      pages: [{ runs: [newer], next: 'next' }, { cursor: 'next', runs: [row] }] })
    assert.ok(typeof checks === 'object')
    assert.equal(checks[0].latest?.attempt, newer.attempt)
    return checks[0].receipts
  }
  for (const result of ['queued', 'in_progress', 'pending', 'running', 'waiting', 'requested']) {
    const active = { ...checked, result }
    const rows = listed(active)
    assert.deepEqual(rows.map(row => row.result), ['success', result])
    const report = review(snapshot(rows))
    assert.deepEqual(report, review(snapshot([newer, active])))
    assert.deepEqual(report.stale, [bodyName])
    assert.deepEqual(report.satisfied, [testName])
    assert.equal(report.descriptions, undefined)
    assert.equal(review(snapshot([active])).reasons?.[0].reason, 'pending')
  }
  const expected = refreshOf(snapshot([late]))
  for (const other of [{ pr: 9 }, { producer: 'another' }, { sha: 'prior' }, { result: 'cancelled' },
    { result: 'failure' }, { result: 'success' }, { result: 'new_status' }]) {
    const row = { ...checked, result: 'waiting', ...other }
    assert.deepEqual(refreshOf(snapshot(listed(row))), expected)
    assert.deepEqual(refreshOf(snapshot([newer, row])), expected)
  }
  assert.equal(review(snapshot([{ ...checked, result: 'new_status' }])).reasons?.[0].reason, 'unverified result')
})

test('the host rechecks authority and the snapshot under the lock, including after an unknown commit', () => {
  const request = refreshOf(snapshot([late]))
  const journal = new Map<string, DescriptionRequest>()
  let authorized = false, live = snapshot([late]), fail = false
  const host: RefreshHost = { transact(target, reserve) {
    assert.deepEqual(target, { repo: pull.repo, pr: pull.pr })
    const result = reserve({ authorized, live, journal })
    if (fail) throw Error('lost reply')
    return result
  } }
  assert.equal(requestDescriptionCheck(request, host), 'withheld')
  authorized = true
  for (const newer of [
    snapshot([checked]), snapshot([{ ...checked, result: 'queued' }]), snapshot([{ ...checked, result: 'failure' }]),
    { ...snapshot([late]), checksComplete: false }, { ...snapshot([late]), required: [{ ...body, descriptionRev: 'D3' }] },
    { ...snapshot([late]), required: [tests] }, { ...snapshot([late]), policyRev: 'new' },
  ]) {
    live = newer
    assert.equal(requestDescriptionCheck(request, host), 'withheld')
  }
  live = snapshot([late])
  assert.equal(requestDescriptionCheck({ ...request, pr: 0 }, host), 'withheld')
  assert.equal(requestDescriptionCheck(null as never, host), 'withheld')
  assert.equal(journal.size, 0)
  fail = true
  assert.equal(requestDescriptionCheck(request, host), 'unknown')
  fail = false
  assert.equal(requestDescriptionCheck(request, host), 'recorded')
  assert.deepEqual([...journal.values()], [request])
  journal.set(request.key, { ...request, descriptionRev: 'D1' })
  assert.equal(requestDescriptionCheck(request, host), 'unknown')
})
