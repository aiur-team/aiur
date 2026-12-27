import assert from 'node:assert/strict'
import test from 'node:test'
import { defineStudy, type StudyPlan } from './study.ts'
import { recordTrial, type Trial, type TrialSheet } from './trials.ts'
import { summarize } from './summary.ts'

// A paper register of four synthetic planned tasks. Only the first three were issued.
function worksheet(count = 3, limits: Partial<StudyPlan> = {}): TrialSheet {
  const study = defineStudy({
    question: 'Delivery before cutoff?', design: 'paired', specDigest: 'study-1', metric: 'verified',
    harnessDigest: 'checks', base: 'base', seed: 30, cutoffMs: 1000, maxFailures: 0,
    budgetMicros: 1000, stopRule: 'first failure',
    units: [
      { unitId: 'u1', pairId: 'A', assigned: 'warm', expectedBuildDigest: 'W1' },
      { unitId: 'u2', pairId: 'A', assigned: 'cold', expectedBuildDigest: 'C1' },
      { unitId: 'u3', pairId: 'B', assigned: 'warm', expectedBuildDigest: 'W2' },
      { unitId: 'u4', pairId: 'B', assigned: 'cold', expectedBuildDigest: 'C2' },
    ], ...limits,
  })
  assert.ok(typeof study === 'object')
  const issued = study.order.slice(0, count).map(unitId => ({
    ...study.plan.units.find(unit => unit.unitId === unitId)!,
    studyDigest: study.studyDigest, project: 'editor', id: 'i/' + unitId,
  }))
  return { study, issued, project: 'editor', trials: [], complete: true }
}

function pass(sheet: TrialSheet, index: number): Trial {
  const { id, unitId, assigned, expectedBuildDigest, studyDigest, project } = sheet.issued[index]
  return {
    id, unitId, studyDigest, project, trialId: 'run/' + unitId, source: 'direct',
    served: assigned, servedBuildDigest: expectedBuildDigest, result: 'pass', evidence: 'signed/' + unitId,
    elapsedMs: 500, costMicros: '0',
  }
}

test('running times are lower bounds until a final receipt supplies the clock', () => {
  const sheet = worksheet(1)
  const final = pass(sheet, 0)
  const running = (elapsedMs: number): Trial => ({
    ...final, result: 'missing', evidence: null, elapsedMs, costMicros: null,
  })
  const early = running(52), later = running(60)
  for (const trials of [[early, later], [later, early]]) {
    const saved = read({ ...sheet, trials })
    assert.equal(saved.units[0].censoredMs, 60)
    assert.equal(saved.missing, 1)
    for (const sequence of [[...trials, final], [final, ...trials], [early, final, later]]) {
      const outcome = read({ ...sheet, trials: sequence })
      assert.equal(outcome.units[0].elapsedMs, 500)
      assert.equal(outcome.verified, 1)
    }
  }
  const noClock = { ...final, elapsedMs: null }
  for (const trials of [[early, noClock], [noClock, early]]) {
    const saved = recordTrial({ ...sheet, trials })
    assert.ok(typeof saved === 'object')
    assert.equal(read(saved).verified, 0)
    assert.equal(saved.rows[0].elapsedMs, null)
    assert.equal(recordTrial(saved, { ...final, elapsedMs: 51 }), 'conflictingTrial')
    assert.equal(read({ ...sheet, trials: [...trials, final] }).verified, 1)
  }
  for (const trials of [[final, running(501)], [running(501), final], [final, { ...final, elapsedMs: 499 }]]) {
    assert.equal(summarize({ ...sheet, trials }), 'conflictingTrial')
  }
})

function read(sheet: TrialSheet) {
  const result = summarize(sheet)
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('one verified delivery of three issued after host loss, a timeout stops assignment and the fourth plan stays out', () => {
  const sheet = worksheet()
  const first = recordTrial(sheet, pass(sheet, 0))
  assert.ok(typeof first === 'object')
  const timeout = { ...pass(sheet, 1), result: 'timeout' as const, evidence: null, elapsedMs: 1000 }
  const second = recordTrial(first, timeout)
  assert.ok(typeof second === 'object')
  const saved = JSON.stringify(second)
  const result = read(JSON.parse(saved))
  assert.deepEqual([result.planned, result.assigned, result.reported, result.exposed], [4, 3, 2, 2])
  assert.deepEqual([result.assigned, result.verified, result.timedOut, result.missing, result.failed], [3, 1, 1, 1, 0])
  assert.equal(result.completionRate, 1 / 3)
  assert.equal(result.stopped, true)
  assert.equal(result.unknownCost, 1)
  assert.deepEqual(result.units.map(unit => unit.unitId), ['u1', 'u2', 'u3'])
  assert.deepEqual(result.units.map(unit => unit.durationMs), [500, null, null])
  assert.deepEqual(result.units.map(unit => unit.censoredMs), [null, 1000, null])
  assert.deepEqual(read({ ...second, trials: [timeout, pass(sheet, 0), timeout] }), result)
  assert.equal(JSON.stringify(second), saved)
})

test('zero is known, a timeout is censored, and different and unobserved builds stay distinct', () => {
  const sheet = worksheet(4)
  const trials: Trial[] = [
    { ...pass(sheet, 0), elapsedMs: 1000 },
    { ...pass(sheet, 1), result: 'timeout', elapsedMs: 1050, evidence: null,
      served: null, servedBuildDigest: null, costMicros: null },
    { ...pass(sheet, 2), servedBuildDigest: 'W1', costMicros: '25' },
    { ...pass(sheet, 3), servedBuildDigest: null, costMicros: '50' },
  ]
  const result = read({ ...sheet, trials })
  assert.deepEqual([result.assigned, result.verified, result.unverified, result.incomplete], [4, 1, 2, 3])
  assert.deepEqual([result.mismatchedExposure, result.unknownExposure, result.unknownCost], [1, 2, 1])
  assert.equal(result.exposed, 2)
  assert.equal(result.knownCostMicros, '75')
  assert.deepEqual(result.units.map(u => u.elapsedMs), [1000, 1050, 500, 500])
  assert.deepEqual(result.units.map(u => u.censoredMs), [null, 1000, null, null])
  assert.deepEqual(result.units.map(u => u.durationMs), [1000, null, null, null])
  assert.equal(result.exposureCheck, 'inconclusive')
})

test('missing start coverage withholds editor rates, observed starts retain crashes and missing finishes', () => {
  const sheet = worksheet(3)
  const ready = { ...pass(sheet, 0), source: 'editor' } as const
  const onlySuccessful = read({ ...sheet, issued: sheet.issued.slice(0, 1), trials: [ready], complete: false })
  assert.equal(onlySuccessful.verified, 1)
  assert.equal(onlySuccessful.failureRate, null)
  assert.equal(onlySuccessful.completionRate, null)
  assert.equal(onlySuccessful.held, true)
  const start = { ...pass(sheet, 1), source: 'editor', result: 'missing', elapsedMs: null, evidence: null } as const
  const crash = { ...start, result: 'fail', elapsedMs: 0 } as const
  const observed = [ready, start, start, crash, crash]
  const all = read({ ...sheet, trials: observed })
  assert.deepEqual([all.assigned, all.failed, all.missing, all.verified], [3, 1, 1, 1])
  assert.deepEqual(all.units.map(u => u.source), ['editor', 'editor', null])
  assert.equal(all.failureRate, null)
  assert.equal(all.stopped, true)
  const recovered = read({ ...sheet, trials: [...observed, { ...pass(sheet, 2), source: 'editor' }] })
  assert.equal(recovered.failureRate, 1 / 3)
  assert.equal(recovered.completionRate, 2 / 3)
  const none = read(worksheet(0))
  assert.equal(none.completionRate, null)
  assert.equal(none.failureRate, null)
})

test('LAND-09 and OPS-28: a mirrored retry, outstanding work and a closed PR without proof', () => {
  const sheet = worksheet(4)
  const delivered = { ...pass(sheet, 0), evidence: 'owner/reviewed-three-times', costMicros: '500' }
  const pending = { ...pass(sheet, 1), evidence: null, result: 'missing', elapsedMs: 52 } as const
  const closed = { ...pass(sheet, 2), evidence: null }
  const report = read({ ...sheet, trials: [delivered, pending, closed, delivered] })
  assert.equal(report.assigned, 4)
  assert.deepEqual(report.units.map(u => u.status), ['verified', 'missing', 'unverified', 'missing'])
  assert.deepEqual(report.units.map(u => u.censoredMs), [null, 52, null, null])
  assert.equal(report.knownCostMicros, '500')
  assert.equal(report.unknownCost, 1)
  assert.equal(report.held, true)
  assert.equal(report.stopped, false)
})

test('replay after late receipts, exact decimal spend, stopped and held are distinct', () => {
  const sheet = worksheet(1, { budgetMicros: 500 })
  const original = { ...pass(sheet, 0), costMicros: null, elapsedMs: null }
  const before = read({ ...sheet, trials: [original] })
  assert.equal(before.held, true)
  assert.equal(before.stopped, false)
  assert.equal(before.unknownCost, 1)
  assert.equal(before.unverified, 1)
  const cost = { ...original, costMicros: '500' }
  assert.equal(read({ ...sheet, trials: [original, cost] }).held, true)
  const finished = read({ ...sheet, trials: [original, cost, cost, { ...cost, elapsedMs: 0 }] })
  assert.equal(finished.verified, 1)
  assert.equal(finished.unknownCost, 0)
  assert.equal(finished.knownCostMicros, '500')
  assert.equal(finished.stopped, false)
  assert.equal(finished.held, false)
  const costly = worksheet(2, { budgetMicros: Number.MAX_SAFE_INTEGER })
  const over = read({ ...costly, trials: [
    { ...pass(costly, 0), costMicros: '9007199254740991' }, { ...pass(costly, 1), costMicros: '2' },
  ] })
  assert.equal(over.knownCostMicros, '9007199254740993')
  assert.equal(over.stopped, true)
})

test('the summary rejects mixed studies, changed assignments and conflicting identities even with a cached result', () => {
  const sheet = worksheet()
  const row = pass(sheet, 0)
  const saved = recordTrial(sheet, row)
  assert.ok(typeof saved === 'object')
  const other = worksheet(3, { maxFailures: 3 })
  assert.equal(summarize({ ...saved, trials: [row, pass(other, 1)] }), 'mismatchedSpec')
  assert.equal(summarize({ ...saved, study: other.study }), 'mismatchedSpec')
  assert.equal(summarize({ ...saved, issued: [{ ...sheet.issued[0], assigned: 'cold' }] }), 'mismatchedSpec')
  assert.equal(summarize({ ...saved, trials: [row, { ...row, servedBuildDigest: 'another' }] }), 'conflictingTrial')
  assert.equal(summarize({ ...saved, trials: [row, { ...pass(sheet, 1), trialId: row.trialId }] }), 'conflictingTrial')
  assert.equal(summarize({ ...saved, issued: [] }), 'notIssued')
  assert.equal(read({ ...saved, trials: [] }).verified, 0)
})

test('a pass requires independent evidence, exposure and time, and only failures above the allowance stop', () => {
  const sheet = worksheet(2, { maxFailures: 1 })
  const failed = { ...pass(sheet, 0), result: 'fail' as const }
  const approved = pass(sheet, 1)
  const cases: [Partial<Trial>, string, boolean, number | null][] = [
    [{ elapsedMs: 0 }, 'verified', false, 0],
    [{ elapsedMs: 1000 }, 'verified', false, 1000],
    [{ elapsedMs: 1001 }, 'failed', true, null],
    [{ elapsedMs: null }, 'unverified', false, null],
    [{ evidence: null }, 'unverified', false, null],
    [{ served: null }, 'unverified', false, null],
    [{ served: 'warm' }, 'unverified', false, null],
    [{ servedBuildDigest: 'C2' }, 'unverified', false, null],
    [{ servedBuildDigest: null }, 'unverified', false, null],
    [{ result: 'timeout', elapsedMs: null }, 'timedOut', true, null],
    [{ result: 'fail' }, 'failed', true, null],
    [{ result: 'missing' }, 'missing', false, null],
    [{ source: 'voice', firstAudioMs: null }, 'unverified', false, null],
  ]
  for (const [change, status, stopped, duration] of cases) {
    const report = read({ ...sheet, trials: [failed, { ...approved, ...change }] })
    const unit = report.units[1]
    assert.deepEqual([unit.status, report.stopped, unit.durationMs], [status, stopped, duration])
    if (change.elapsedMs === null) assert.deepEqual([unit.elapsedMs, unit.censoredMs], [null, null])
    assert.equal(report.verified + report.unverified + report.missing + report.failed + report.timedOut, 2)
  }
})
