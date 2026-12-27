import assert from 'node:assert/strict'
import test from 'node:test'
import { defineStudy, type PlannedUnit } from './study.ts'
import { recordTrial, type Trial, type TrialSheet } from './trials.ts'

// Synthetic receipts only. A task may have a different build from another task in the same arm.
function worksheet(units: readonly PlannedUnit[] = [
  { unitId: 'a', assigned: 'warm', expectedBuildDigest: 'W1' },
  { unitId: 'b', assigned: 'cold', expectedBuildDigest: 'C1' },
  { unitId: 'c', assigned: 'warm', expectedBuildDigest: 'W2' },
]): TrialSheet {
  const study = defineStudy({
    question: 'How often do we deliver?', design: 'multi-arm', specDigest: 'worksheet',
    metric: 'delivery', harnessDigest: 'check', base: 'base', seed: 30, cutoffMs: 1000,
    maxFailures: 0, budgetMicros: 1000, stopRule: 'first failure', units,
  })
  assert.ok(typeof study === 'object')
  const issued = units.map(unit => ({ ...unit, id: 'i/' + unit.unitId, studyDigest: study.studyDigest, project: 'demo' }))
  return { study, project: 'demo', issued, complete: true, trials: [] }
}

function observation(sheet: TrialSheet, index: number): Trial {
  const { id, studyDigest, project, unitId, assigned, expectedBuildDigest } = sheet.issued[index]
  return {
    id, project, unitId, studyDigest, trialId: 'T/' + unitId, source: 'direct',
    result: 'pass', served: assigned, servedBuildDigest: expectedBuildDigest,
    evidence: 'verifier/' + unitId, elapsedMs: 40, costMicros: null,
  }
}

function append(sheet: TrialSheet, row: Trial) {
  const result = recordTrial(sheet, row)
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('warm assignment survives cold fallback, mirrored report and a later conflicting build', () => {
  const sheet = worksheet()
  const fallback = { ...observation(sheet, 0), served: 'cold', servedBuildDigest: 'C1' }
  const once = append(sheet, fallback)
  assert.equal(once.rows.length, 1)
  const [row] = once.rows
  assert.equal(row.assigned, 'warm')
  assert.equal(row.served, 'cold')
  assert.equal(row.expectedBuildDigest, 'W1')
  assert.equal(row.servedBuildDigest, 'C1')
  assert.equal(row.exposure, 'mismatched')
  const twice = append(once, fallback)
  assert.deepEqual(twice, once)
  assert.equal(recordTrial(twice, { ...fallback, servedBuildDigest: 'W1' }), 'conflictingTrial')
  assert.deepEqual(once.trials, [fallback])
})

test('a cost receipt fills one unknown and leaves the original observation intact on replay', () => {
  const sheet = worksheet()
  const original = observation(sheet, 0)
  const once = append(sheet, original)
  const receipt = { ...original, result: 'missing', served: null, servedBuildDigest: null,
    elapsedMs: null, evidence: null, costMicros: '500' } as const
  const withCost = append(once, receipt)
  assert.deepEqual(withCost.trials, [original, receipt])
  assert.deepEqual(withCost.rows, [{ ...once.rows[0], costMicros: '500' }])
  assert.deepEqual(append(append(withCost, receipt), original), withCost)
  assert.equal(recordTrial(withCost, { ...receipt, costMicros: '0' }), 'conflictingTrial')
  assert.equal(once.rows[0].costMicros, null)
})

test('a voice reservation is not playback even if a provider and build have been selected', () => {
  const sheet = worksheet()
  const reserved: Trial = { ...observation(sheet, 0), source: 'voice', result: 'missing', firstAudioMs: null,
    evidence: null, elapsedMs: null }
  const open = append(sheet, reserved)
  assert.equal(open.rows[0].exposure, 'unknown')
  assert.equal(open.rows[0].result, 'missing')
  const played = append(open, { ...reserved, firstAudioMs: 0 })
  assert.equal(played.rows[0].exposure, 'matched')
  assert.equal(played.trials[0].firstAudioMs, null)
  assert.equal(recordTrial(played, { ...reserved, firstAudioMs: 5 }), 'conflictingTrial')
  assert.equal(recordTrial(sheet, { ...reserved, firstAudioMs: undefined }), 'invalid')
})

test('a second route to the same guide or a missing receipt leaves the skill benefit inconclusive', () => {
  const ruleDigest = 'guide:7e3f'
  const sheet = worksheet([ruleDigest, 'control'].map(assigned => ({
    unitId: 'task/' + assigned, assigned, expectedBuildDigest: 'same-build',
  })))
  const treatment = append(sheet, observation(sheet, 0))
  const control = observation(sheet, 1)
  for (const served of [ruleDigest, null]) {
    const saved = append(treatment, { ...control, served })
    assert.deepEqual(saved.rows.map(row => row.assigned), [ruleDigest, 'control'])
    assert.equal(saved.rows[1].result, 'pass')
    assert.equal(saved.rows[1].exposure, served ? 'mismatched' : 'unknown')
    assert.equal(saved.exposureCheck, 'inconclusive')
  }
  assert.equal(append(treatment, control).exposureCheck, 'matched')
})

test('each task pins its own build, even in the same arm, and a run never serves two units', () => {
  const sheet = worksheet()
  const first = observation(sheet, 0), other = observation(sheet, 2)
  const saved = append(sheet, first)
  assert.equal(append(saved, { ...other, servedBuildDigest: 'W1' }).rows[1].exposure, 'mismatched')
  assert.equal(append(saved, { ...other, servedBuildDigest: null }).rows[1].exposure, 'unknown')
  assert.equal(append(saved, other).rows[1].exposure, 'matched')
  assert.equal(recordTrial(saved, { ...other, trialId: first.trialId }), 'conflictingTrial')
  assert.equal(recordTrial(saved, { ...first, trialId: 'replacement' }), 'conflictingTrial')
  assert.equal(recordTrial(saved, { ...first, unitId: 'b' }), 'conflictingTrial')
  assert.equal(recordTrial(saved, { ...first, source: 'editor' }), 'conflictingTrial')
  assert.equal(recordTrial({ ...saved, issued: [sheet.issued[0]] }, other), 'notIssued')
})

test('editor start and crash replays each count once, a missing finish remains open, projects stay separate', () => {
  const sheet = worksheet()
  const start: Trial = { ...observation(sheet, 0), source: 'editor', result: 'missing', evidence: null, elapsedMs: null }
  const crash = { ...start, result: 'fail', elapsedMs: 0, evidence: 'launcher/crash' } as const
  const second = { ...observation(sheet, 1), source: 'editor', result: 'missing', elapsedMs: null, evidence: null } as const
  const saved = recordTrial({ ...sheet, issued: [...sheet.issued, sheet.issued[0]], trials: [start, start, crash, second, crash] })
  assert.ok(typeof saved === 'object')
  assert.equal(saved.issued.length, 3)
  assert.deepEqual(saved.trials, [start, crash, second])
  assert.deepEqual(saved.rows.map(row => row.result), ['fail', 'missing'])
  assert.equal(recordTrial(saved, { ...crash, project: 'elsewhere' }), 'mismatchedSpec')
  assert.equal(recordTrial(saved, { ...crash, result: 'pass' }), 'conflictingTrial')
})

test('reopening refuses changed plans, foreign receipts, edited assignments and reused issue IDs', () => {
  const sheet = worksheet()
  const first = observation(sheet, 0)
  const saved = append(sheet, first)
  const { study, issued } = saved
  for (const patch of [
    { studyDigest: 'other' }, { plan: { ...study.plan, cutoffMs: 500 } }, { order: [...study.order].reverse() },
  ]) assert.equal(recordTrial({ ...saved, study: { ...study, ...patch } }), 'mismatchedSpec')
  for (const patch of [
    { project: 'other' }, { assigned: 'cold' }, { expectedBuildDigest: 'C1' },
    { studyDigest: 'other' }, { pairId: 'injected' }, { unitId: 'unplanned' },
  ]) assert.equal(recordTrial({ ...saved, issued: [{ ...issued[0], ...patch }] }), 'mismatchedSpec')
  assert.equal(recordTrial(saved, { ...first, studyDigest: 'foreign' }), 'mismatchedSpec')
  assert.equal(recordTrial({ ...saved, issued: [issued[0], { ...issued[1], id: issued[0].id }] }), 'conflictingTrial')
  assert.equal(recordTrial({ ...saved, issued: [issued[0], { ...issued[0], id: 'again' }] }), 'conflictingTrial')
  assert.deepEqual(recordTrial(JSON.parse(JSON.stringify(saved))), saved)
})

test('LAND-23: three late landings retain their creation cohort and two unfinished new runs stay visible', () => {
  const sheet = worksheet(['old', 'old', 'old', 'new', 'new'].map((assigned, i) => ({
    unitId: String(i), assigned, expectedBuildDigest: assigned + '-build',
  })))
  const trials = sheet.issued.map((_, i) => {
    const row = observation(sheet, i)
    return i < 3 ? { ...row, evidence: 'post-switch/' + i } :
      { ...row, elapsedMs: 25, result: 'missing' as const, evidence: null }
  })
  const saved = recordTrial({ ...sheet, trials })
  assert.ok(typeof saved === 'object')
  assert.deepEqual(saved.rows.filter(row => row.result === 'pass').map(row => row.servedBuildDigest),
    ['old-build', 'old-build', 'old-build'])
  assert.deepEqual(saved.rows.filter(row => row.assigned === 'new').map(row => row.elapsedMs), [25, 25])
})

test('malformed and executable records fail closed without losing earlier evidence', () => {
  const sheet = worksheet()
  const row = observation(sheet, 0)
  const saved = append(sheet, row)
  assert.ok([saved, saved.issued, saved.issued[0], saved.trials, saved.trials[0], saved.rows, saved.rows[0]].every(Object.isFrozen))
  for (const change of [
    { trialId: ' ' }, { result: 'won' }, { served: undefined }, { evidence: '' }, { servedBuildDigest: '' },
    { elapsedMs: NaN }, { elapsedMs: Infinity }, { elapsedMs: -1 }, { costMicros: '01' }, { costMicros: '-5' },
    { costMicros: '0.1' }, { costMicros: 0 }, { assigned: 'cold' }, { source: 'other' },
  ]) assert.equal(recordTrial(sheet, { ...row, ...change } as Trial), 'invalid')
  let calls = 0
  const getter = { get() { calls++; return 'another' }, enumerable: true }
  assert.equal(recordTrial(sheet, Object.defineProperty({ ...row }, 'id', getter)), 'invalid')
  assert.equal(recordTrial({ ...sheet, trials: Object.defineProperty([row], 0, getter) }), 'invalid')
  assert.equal(recordTrial({ ...sheet, issued: Object.defineProperty([...sheet.issued], 0, getter) }), 'invalid')
  assert.equal(recordTrial({ ...sheet, trials: Array(1) }), 'invalid')
  assert.equal(calls, 0)
  assert.deepEqual(saved.trials, [row])
})

test('every pair of partial receipts either fills the same known facts or conflicts', () => {
  const sheet = worksheet()
  const row = { ...observation(sheet, 0), costMicros: '0' }
  // Six facts are independently present or absent in each of two deliveries.
  const partial = (mask: number): Trial => ({
    ...row, served: mask & 1 ? 'warm' : null, servedBuildDigest: mask & 2 ? 'W1' : null,
    result: mask & 4 ? 'pass' : 'missing', evidence: mask & 8 ? 'verifier/a' : null,
    elapsedMs: mask & 16 ? 40 : null, costMicros: mask & 32 ? '0' : null,
  })
  for (let left = 0; left < 64; left++) for (let right = 0; right < 64; right++) {
    const result = recordTrial({ ...sheet, trials: [partial(left), partial(right)] })
    assert.ok(typeof result === 'object')
    assert.equal(result.trials.length, (right & ~left) === 0 ? 1 : 2)
    assert.equal(result.rows.length, 1)
    const expected = partial(left | right)
    const finalClock = (left & 20) === 20 || (right & 20) === 20
    const elapsedMs = expected.result === 'missing' || finalClock ? expected.elapsedMs : null
    assert.deepEqual(result.rows[0], { ...sheet.issued[0], ...expected, elapsedMs,
      exposure: ((left | right) & 3) === 3 ? 'matched' : 'unknown' })
  }
  for (const change of [
    { served: 'cold' }, { servedBuildDigest: 'C1' }, { result: 'timeout' as const }, { evidence: 'other' },
    { elapsedMs: 41 }, { costMicros: '1' },
  ]) assert.equal(recordTrial({ ...sheet, trials: [row, { ...row, ...change }] }), 'conflictingTrial')
})
