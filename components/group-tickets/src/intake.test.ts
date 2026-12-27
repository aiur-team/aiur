import assert from 'node:assert/strict'
import test from 'node:test'
import { sampleIntake, type IntakeSample, type IntakeState } from './intake.ts'

const minute = 60_000
const keys = (n: number) => Array.from({ length: n }, (_, i) => 'change-' + i)
const calm: IntakeSample = {
  target: 'P/R/main', revision: 'settings-4', atMs: 0, sampleMs: 15 * minute, horizonMs: 360 * minute,
  window: 13, arrivals: 2, landed: 2, complete: true, places: keys(2), conflicts: 0,
  oldestActionableMs: 0, baseIncident: false, progress: false,
}
const severe = { ...calm, places: keys(36), conflicts: 15, arrivals: 4 }
const at = (minutes: number, row: IntakeSample) => ({ ...row, atMs: minutes * minute })

function stalledTarget() {
  let state = sampleIntake(undefined, severe)
  for (let t = 15; t <= 180; t += 15) state = sampleIntake(state, at(t, severe))
  assert.equal(state.mode, 'stop')
  return state
}

test('the landing study stops one target at 180 minutes and requires a fresh pair of calm readings', () => {
  // Six landing intervals take 2160 / 13 minutes. The first sample after that is minute 180.
  let a: IntakeState | undefined
  let b: IntakeState | undefined
  for (let t = 0; t <= 180; t += 15) {
    a = sampleIntake(a, at(t, severe))
    b = sampleIntake(b, at(t, { ...calm, target: 'P/R/release' }))
    assert.equal(a.mode, t === 180 ? 'stop' : 'finish', String(t))
    assert.equal(b.mode, 'normal')
  }
  a = sampleIntake(a, at(195, { ...calm, complete: false, progress: true }))
  assert.equal(a.mode, 'stop')
  assert.equal(a.gap, true)
  a = sampleIntake(a, at(210, calm))
  assert.equal(a.mode, 'finish')
  assert.deepEqual(sampleIntake(a, at(210, calm)), a)
  assert.deepEqual(sampleIntake(a, at(195, severe)), a)
  assert.equal(sampleIntake(a, at(225, calm)).mode, 'normal')
})

test('an unusable reading cannot release a stop, even when labelled progress', () => {
  const stopped = stalledTarget()
  for (const invalid of [
    { complete: false }, { window: null }, { window: -1 }, { window: 1.5 }, { revision: '' },
    { sampleMs: 0 }, { horizonMs: 0 }, { sampleMs: calm.horizonMs + 1 }, { places: ['\ud800'] }, { arrivals: -1 }, { landed: NaN }, { oldestActionableMs: Infinity },
    { diagnosisUntilMs: NaN }, { conflicts: 3 }, { conflicts: -1 }, { places: [' '] }, { places: Array(1) },
  ]) {
    const gap = sampleIntake(stopped, at(195, { ...calm, progress: true, ...invalid }))
    assert.equal(gap.mode, 'stop', JSON.stringify(invalid))
    assert.equal(gap.gap, true)
    assert.deepEqual(gap.reasons, ['incomplete history'])
    assert.equal(gap.severeSinceMs, null)
  }
  const zero = sampleIntake(stopped, at(195, { ...calm, window: 0 }))
  assert.equal(zero.mode, 'stop')
  assert.equal(zero.window, 0)
  assert.deepEqual(zero.reasons, ['no fresh capacity'])
  assert.throws(() => sampleIntake(stopped, at(195, { ...calm, target: 'P/S/main' })), RangeError)
})

test('rounded thresholds use unique places, including drafts, and current actionable age', () => {
  const atLimit = {
    ...calm, places: [...keys(13), 'change-0', 'change-12'], conflicts: 6, oldestActionableMs: calm.horizonMs,
  }
  const exact = sampleIntake(undefined, atLimit)
  assert.equal(exact.count, 13)
  assert.equal(exact.mode, 'normal')
  const over = { ...atLimit, places: keys(14), conflicts: 7, oldestActionableMs: calm.horizonMs + 1, baseIncident: true }
  assert.deepEqual(sampleIntake(undefined, over).reasons, ['above window', 'conflicts', 'base incident', 'overdue action'])
  const busy = { ...calm, places: keys(35), conflicts: 14 }
  assert.equal(sampleIntake(undefined, busy).severeSinceMs, null)
  assert.equal(sampleIntake(undefined, { ...busy, places: keys(36) }).severeSinceMs, 0)
  assert.equal(sampleIntake(undefined, { ...busy, conflicts: 15 }).severeSinceMs, 0)
  const one = sampleIntake(sampleIntake(undefined, over), at(15, { ...atLimit, conflicts: 4 }))
  assert.equal(one.calm, false)
  const two = sampleIntake(one, at(30, { ...atLimit, conflicts: 3 }))
  assert.equal(two.mode, 'finish')
  assert.equal(sampleIntake(two, at(45, { ...atLimit, conflicts: 3 })).mode, 'normal')
})

test('arrivals must lead for two consecutive samples with at least half the window occupied', () => {
  const ahead = { ...calm, arrivals: 3, places: keys(7) }
  const small = sampleIntake(undefined, { ...ahead, places: keys(6) })
  const one = sampleIntake(small, at(15, ahead))
  assert.equal(one.mode, 'normal')
  assert.equal(one.calm, false)
  const two = sampleIntake(one, at(30, ahead))
  assert.equal(two.mode, 'finish')
  assert.deepEqual(two.reasons, ['arrivals ahead'])
  assert.equal(sampleIntake(one, at(45, ahead)).mode, 'normal')
  const clear = sampleIntake(two, at(45, calm))
  assert.equal(sampleIntake(clear, at(60, ahead)).mode, 'finish')
  assert.equal(sampleIntake(clear, at(60, { ...calm, revision: 'settings-5' })).mode, 'finish')
  assert.equal(sampleIntake(clear, at(60, { ...calm, horizonMs: calm.horizonMs * 2 })).mode, 'finish')
  assert.equal(sampleIntake(clear, at(60, calm)).mode, 'normal')
})

test('either falling count restarts the stall, even above its initial level', () => {
  for (const field of ['places', 'conflicts']) {
    let state = sampleIntake(undefined, severe)
    for (let t = 15; t <= 360; t += 15) {
      const extra = t < 180 ? 4 : 3
      const row = field === 'places' ? { ...severe, places: keys(36 + extra) } : { ...severe, conflicts: 15 + extra }
      state = sampleIntake(state, at(t, row))
      assert.equal(state.mode, t === 360 ? 'stop' : 'finish', field + ' at ' + t)
      assert.equal(state.severeSinceMs, t < 180 ? 0 : 180 * minute)
    }
  }
})

test('the two-hour floor survives rolling landings, a pending diagnosis lasts only to its deadline', () => {
  const busy = { ...severe, window: 30, places: keys(81), sampleMs: 20 * minute }
  let state = sampleIntake(undefined, busy)
  for (let t = 20; t < 120; t += 20) {
    state = sampleIntake(state, at(t, busy))
    assert.equal(state.mode, 'finish')
  }
  assert.equal(sampleIntake(state, at(120, busy)).mode, 'stop')
  const diagnosis = { ...busy, diagnosisUntilMs: 140 * minute }
  state = sampleIntake(state, at(120, diagnosis))
  assert.equal(state.mode, 'finish')
  assert.ok(state.reasons.includes('diagnosis pending'))
  state = sampleIntake(state, at(140, diagnosis))
  assert.equal(state.mode, 'stop')
  assert.equal(sampleIntake(state, at(160, { ...busy, diagnosisUntilMs: 200 * minute })).mode, 'stop')
  const repaired = sampleIntake(state, at(160, { ...busy, progress: true }))
  assert.equal(repaired.mode, 'finish')
  assert.equal(repaired.severeSinceMs, 160 * minute)
  assert.equal(sampleIntake(repaired, at(180, busy)).mode, 'finish')
})

test('interruptions break the stall and invalid configuration cannot prove recovery', () => {
  let recent = sampleIntake(undefined, severe)
  for (let t = 15; t <= 165; t += 15) recent = sampleIntake(recent, at(t, severe))
  for (const change of [{ progress: true }, { revision: 'settings-5' }, { sampleMs: 10 * minute }]) {
    const row = sampleIntake(recent, at(180, { ...severe, ...change }))
    assert.equal(row.mode, 'finish')
    assert.equal(row.severeSinceMs, 180 * minute)
  }
  const gap = sampleIntake(recent, at(180, { ...severe, complete: false }))
  assert.equal(sampleIntake(gap, at(195, severe)).severeSinceMs, 195 * minute)
  assert.equal(sampleIntake(recent, at(195, severe)).severeSinceMs, 195 * minute)
  const stop = sampleIntake(recent, at(180, severe))
  for (const invalid of [
    { calmRatio: .5 }, { severeActiveRatio: NaN }, { severeConflictRatio: .1 },
    { minimumStallMs: -1 }, { landingIntervals: .5 },
  ]) {
    const result = sampleIntake(stop, at(195, calm), invalid)
    assert.equal(result.mode, 'stop')
    assert.equal(result.gap, true)
  }
})

// Independent table over a period too short for a second prolonged stall.
// "one" means finish with exactly one usable calm sample.
const unchanged = { stop: 'stop', finish: 'finish', one: 'one', normal: 'normal' } as const
const interrupted = { ...unchanged, one: 'finish' } as const
const events = [
  ['clear', 1, calm, { stop: 'one', finish: 'one', one: 'normal', normal: 'normal' }],
  ['repeat', 0, calm, unchanged],
  ['older', -1, calm, unchanged],
  ['gap', 1, { ...calm, complete: false }, interrupted],
  ['unknown', 1, { ...calm, window: null }, interrupted],
  ['skipped', 2, calm, { stop: 'one', finish: 'one', one: 'one', normal: 'normal' }],
  ['severe', 1, severe, { stop: 'stop', finish: 'finish', one: 'finish', normal: 'finish' }],
  ['repaired', 1, { ...severe, progress: true }, { stop: 'finish', finish: 'finish', one: 'finish', normal: 'finish' }],
] as const

function compareRecovery(step: (prior: IntakeState, row: IntakeSample) => IntakeState) {
  type Case = { state: IntakeState, expected: keyof typeof unchanged, trace: string[] }
  let cases: Case[] = [{ state: stalledTarget(), expected: 'stop', trace: [] }]
  let checked = 0
  for (let length = 1; length <= 4; length++) {
    const next: Case[] = []
    for (const prior of cases) {
      for (const [name, intervals, row, table] of events) {
        const atMs = prior.state.atMs + intervals * calm.sampleMs
        const state = step(prior.state, { ...row, atMs })
        const expected = table[prior.expected]
        const actual = state.mode === 'finish' && state.calm ? 'one' : state.mode
        const trace = [...prior.trace, name]
        if (actual !== expected) return { trace, expected, actual }
        next.push({ state, expected, trace })
        checked++
      }
    }
    cases = next
  }
  return { checked }
}

test('bounded recovery from stop for every sequence of one through four events', () => {
  assert.deepEqual(compareRecovery(sampleIntake), { checked: 4680 })
})

test('negative control catches a caller giving a replayed calm reading a fresh date', () => {
  const failure = compareRecovery((prior, row) => {
    if (prior.mode === 'finish' && prior.atMs === row.atMs) {
      return sampleIntake(prior, { ...row, atMs: row.atMs + row.sampleMs })
    }
    return sampleIntake(prior, row)
  })
  assert.deepEqual(failure, { trace: ['clear', 'repeat'], expected: 'one', actual: 'normal' })
})
