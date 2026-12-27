import test from 'node:test'
import assert from 'node:assert/strict'
import { assess } from '../../group-testing/src/assess.ts'
import { caseFor, inspect, type Capture, type Plan } from '../src/evidence.ts'

const plan: Plan = {
  project: 'studio', subject: 'inventory', digest: 'game-r3', operation: 'move', environment: 'node-24',
  rule: 'A transfer preserves the item count', method: 'typescript', checker: 'node-24.22.3',
  assumptions: 'Both accounts exist', bounds: 'Each starts with zero or one', cases: 4,
  outside: 'Larger amounts and concurrent writers', harness: 'inventory-suite-r2', producer: 'trusted-check',
}
const violation = { input: 'one to zero', expected: 'one', actual: 'two' }
function good(p = plan): Capture {
  return {
    row: { id: caseFor(p), observationId: 'report-1', digest: p.digest, result: 'pass',
      attempt: 'first', producer: p.producer, evidence: 'capture-1' },
    complete: true, reachable: true, challenged: true, checked: p.cases,
  }
}

test('the same case feeds Tests and the read-only view. A model cannot cover the running code', () => {
  const capture = good()
  const required = [caseFor(plan)]
  const result = assess({ digest: plan.digest, required, observations: [capture.row] })
  assert.ok(result !== 'invalid_evidence')
  assert.deepEqual(result.passed, required)
  const outcome = inspect(plan, [capture])
  assert.equal(outcome.status, 'passed')
  assert.equal(outcome.kind, 'bounded')
  assert.equal(outcome.checked, 4)
  assert.equal(outcome.rule, plan.rule)
  assert.equal(outcome.outside, plan.outside)
  const model: Plan = { ...plan, method: 'model', checker: 'TLC pinned', cases: undefined }
  const other = good(model)
  assert.equal(inspect(plan, [other]).status, 'unverified')
  assert.equal(inspect(model, [other]).kind, 'model')
  assert.equal(inspect({ ...plan, method: 'bash' }, [capture]).status, 'unverified')
  assert.equal(caseFor({ ...plan, method: 'bash' }).kind, 'fixture')
  assert.equal(caseFor({ ...model, method: 'kani' }).kind, 'bounded')
  assert.equal(caseFor({ ...model, method: 'theorem' }).kind, 'theorem')
})

test('every approved input binds the check. Stale results reveal no private examples', () => {
  const capture = good()
  capture.failure = { ...violation, input: 'private-example' }
  capture.row.result = 'fail'
  assert.deepEqual(inspect(plan, [capture]).failure, capture.failure)
  for (const field of Object.keys(plan) as (keyof Plan)[]) {
    const changed = { ...plan, [field]: field === 'cases' ? 5 : field === 'method' ? 'rust' : 'elsewhere' }
    const view = inspect(changed, [capture])
    assert.equal(view.status, 'unverified', field)
    assert.doesNotMatch(JSON.stringify(view), /private-example/, field)
  }
  const fake = { ...capture, row: { ...capture.row, producer: 'stranger' } }
  assert.equal(inspect(plan, [fake]).status, 'unverified')
  assert.equal(inspect(plan, [fake]).failure, undefined)
  for (const invalid of [{ bounds: ' ' }, { cases: 0 }, { cases: NaN }, { method: 'lint' }, { cases: undefined }]) {
    assert.throws(() => caseFor({ ...plan, ...invalid } as Plan), /invalid/)
  }
})

test('conflicting captures stay visible as uncertainty and a known failure is never green', () => {
  const a = good(), b = good()
  b.row.result = 'fail'
  b.failure = violation
  assert.equal(inspect(plan, [b]).status, 'failed')
  assert.equal(inspect(plan, [b, a]).status, 'unverified')
  assert.equal(inspect(plan, [a, { ...a, complete: false }]).status, 'unverified')
  b.row.observationId = 'report-2'
  assert.equal(inspect(plan, [a, b]).status, 'unverified')
  b.row.order = 1
  a.row.order = 2
  a.row.attempt = 'retry'
  a.row.evidence = 'capture-2'
  assert.equal(inspect(plan, [a, b]).status, 'passed')
  assert.equal(inspect(plan, [a, b]).failure, undefined)
  assert.equal(inspect(plan, [a, a]).status, 'passed')
  assert.equal(inspect(plan, []).status, 'unverified')
})

test('conflicting reports of an earlier attempt remain disputed after a new CI run', () => {
  const older = good(), conflict = good(), latest = good()
  Object.assign(older.row, { attempt: 'job-A/1', order: 1 })
  Object.assign(conflict.row, { observationId: 'report-2', attempt: 'job-A/1', order: 1, result: 'fail' })
  Object.assign(latest.row, { observationId: 'report-3', attempt: 'job-B/1', order: 2, evidence: 'capture-3' })
  const selected = { observationId: 'report-3', attempt: 'job-B/1' }
  for (const captures of [[older, conflict, latest], [latest, conflict, older], [conflict, latest, older]]) {
    assert.equal(inspect(plan, captures).status, 'unverified')
    assert.equal(inspect(plan, captures, { view: 'pr', selected }).status, 'unverified')
  }
  assert.equal(inspect(plan, [older, older, latest]).status, 'passed')
  assert.equal(inspect(plan, [conflict, latest]).status, 'passed')
})

test('bounded: 256 combinations of scope, outcome, completion, witness, challenge, count and report', () => {
  let passes = 0, failures = 0, unknowns = 0
  const bit = [true, false]
  for (const result of ['pass','fail','unknown','skipped'] as const)
  for (const valid of bit) for (const complete of bit) for (const reachable of bit) for (const challenged of bit)
  for (const count of bit) for (const evidence of bit) {
    const capture = good()
    capture.row.result = result
    if (result === 'fail') capture.failure = violation
    if (!valid) capture.row.digest = 'older'
    if (!evidence) capture.row.evidence = ''
    const view = inspect(plan, [{ ...capture, complete, reachable, challenged, checked: count ? 4 : 2 }])
    const expected = valid && evidence && result === 'fail' ? 'failed' :
      valid && evidence && result === 'pass' && complete && reachable && challenged && count ? 'passed' : 'unverified'
    assert.equal(view.status, expected, JSON.stringify({ result, valid, complete, reachable, challenged, count, evidence }))
    if (view.status === 'passed') passes++
    else if (view.status === 'failed') failures++
    else unknowns++
  }
  assert.deepEqual([passes, failures, unknowns], [1,16,239])
})

test('a smaller rerun cannot expose an old pass as evidence for the current PR', () => {
  const previous = good(), smaller = good({ ...plan, cases: 2, bounds: 'First input only' })
  previous.row.order = 1
  smaller.row = { ...smaller.row, attempt: 'next', observationId: 'second', order: 2 }
  const rows = [previous, smaller]
  assert.equal(inspect(plan, rows).status, 'unverified')
  assert.equal(inspect(plan, [previous]).view, 'history')
  for (const selected of [null, { attempt: 'first', observationId: 'other-run' }, { attempt: 'next', observationId: 'second' }]) {
    for (const captures of [rows, rows.toReversed()]) {
      const latest = inspect(plan, captures, { view: 'pr', selected })
      assert.equal(latest.view, 'pr')
      assert.equal(latest.status, 'unverified')
      assert.equal(latest.failure, undefined)
    }
  }
  const repaired = good()
  repaired.row = { ...repaired.row, attempt: 'repair', observationId: 'third', order: 3 }
  const report = inspect(plan, [...rows, repaired], { view: 'pr', selected: { attempt: 'repair', observationId: 'third' } })
  assert.equal(report.status, 'passed')
  assert.equal(inspect(plan, [previous, repaired], { view: 'pr', selected: { attempt: 'first', observationId: 'report-1' } }).status, 'unverified')
  assert.equal(inspect(plan, [previous, { ...smaller, row: { ...smaller.row, producer: 'stranger' } }]).status, 'passed')
})

test('PR review preserves an earlier dispute when the approved scope changes', () => {
  const old = good({ ...plan, cases: 3, bounds: 'Three starting balances' }), latest = good()
  Object.assign(old.row, { attempt: 'job/1', order: 1 })
  Object.assign(latest.row, { attempt: 'job/2', order: 2, observationId: 'latest', evidence: 'new' })
  const selection = { view: 'pr' as const, selected: latest.row }
  const project = (...reports: Capture[]) => inspect(plan, reports, selection)
  for (const result of ['pass', 'fail'] as const) {
    const rival = { ...old, row: { ...old.row, result, observationId: 'other', evidence: 'second upload' } }
    for (const [a, b] of [[old, rival], [rival, old]]) {
      for (const rows of [[a, b, latest], [a, latest, b], [latest, a, b]]) {
        assert.equal(project(...rows).status, 'unverified')
      }
    }
    assert.equal(project(rival, latest).status, 'passed')
    assert.equal(project(old, structuredClone(old), latest).status, 'passed')
    const separate = caseFor({ ...plan, cases: 2, bounds: 'Two starting balances' })
    for (const change of [{ producer: 'different' }, { digest: 'other revision' }, { id: separate }, { attempt: 'another/1' }]) {
      assert.equal(project(old, { ...rival, row: { ...rival.row, ...change } }, latest).status, 'passed')
    }
  }
  for (const bad of [{ attempt: '' }, { order: -1 }]) {
    assert.equal(project({ ...old, row: { ...old.row, ...bad } }, latest).status, 'unverified')
  }
})

test('one observation ID cannot describe two rules, even if one capture matches', () => {
  const a = good(), b = good({ ...plan, bounds: 'a different domain' })
  assert.equal(inspect(plan, [a, b]).status, 'unverified')
})

test('PR selection requires both the observation ID and the exact attempt', () => {
  const capture = { ...good(), advisory: 'For the selected run only' }
  const { observationId, attempt } = capture.row
  assert.equal(inspect(plan, [capture], { view: 'pr', selected: { observationId, attempt } }).status, 'passed')
  for (const selected of [{ observationId, attempt: 'another' }, { observationId: 'other', attempt }]) {
    const result = inspect(plan, [capture], { view: 'pr', selected })
    assert.equal(result.status, 'unverified')
    assert.equal(result.advisory, undefined)
  }
})

test('independent operations and environments cannot invalidate the selected job', () => {
  const current = good()
  for (const field of ['operation', 'environment'] as const) {
    const unrelated = good({ ...plan, [field]: 'other' })
    unrelated.row.observationId = 'parallel'
    unrelated.row.result = 'fail'
    unrelated.failure = violation
    for (const rows of [[current, unrelated], [unrelated, current]]) {
      for (const selection of [{ view: 'history' }, { view: 'pr', selected: current.row }] as const) {
        assert.deepEqual(inspect(plan, rows, selection), inspect(plan, [current], selection), field)
      }
    }
  }
})

test('positive evidence cannot carry a counterexample or an invalid optional count', () => {
  const reported = inspect(plan, [{ ...good(), failure: violation }])
  assert.equal(reported.status, 'unverified')
  assert.equal(reported.failure, undefined)
  for (const failure of [null, false, '']) {
    const malformed = { ...good(), failure } as unknown as Capture
    assert.equal(inspect(plan, [malformed]).status, 'unverified')
  }
  const model: Plan = { ...plan, method: 'model', cases: undefined }
  const capture = good(model)
  assert.equal(inspect(model, [capture]).status, 'passed')
  assert.equal(inspect(model, [{ ...capture, checked: 7 }]).checked, 7)
  for (const checked of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(inspect(model, [{ ...capture, checked }]).status, 'unverified', String(checked))
  }
})

test('producer filtering never hides two different reports with one observation ID', () => {
  const a = good(), b = good()
  b.row.producer = 'second-job'
  b.row.result = 'fail'
  for (const pair of [[a,b],[b,a]]) {
    assert.equal(inspect(plan, pair).status, 'unverified')
    assert.equal(inspect(plan, pair, { view: 'pr', selected: a.row }).status, 'unverified')
  }
  b.row.observationId = 'independent'
  assert.equal(inspect(plan, [a,b], { view: 'pr', selected: a.row }).status, 'passed')
})

test('a trusted advisory stays visible and an unresolved premise prevents success', () => {
  const note = 'Unreachable formatting guard'
  const withNote = { ...good(), advisory: note }
  const viewed = inspect(plan, [withNote])
  assert.deepEqual([viewed.status, viewed.advisory], ['passed',note])
  const gap = { ...withNote, warning: 'No evidence for an assumption' }
  assert.equal(inspect(plan, [gap]).status, 'unverified')
  assert.equal(inspect(plan, [gap]).warning, gap.warning)
  assert.equal(inspect(plan, [{ ...gap, warning: '' }]).status, 'unverified')
  assert.equal(inspect(plan, [{ ...gap, row: { ...gap.row, result: 'fail' } }]).status, 'failed')
  const other = inspect({ ...plan, checker: 'other' }, [withNote])
  assert.equal(other.advisory, undefined)
})
