import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { readChecks } from './checks.ts'
import { checkGoal, freezeGoal } from './timing.ts'

const file = 'components/one/features.test.mts'
const old = 'a'.repeat(40), next = 'b'.repeat(40)
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
function capture(id: number, ms: number, goal?: string, change: {
  cache?: string, file?: string, parallelism?: number, revision?: string, at?: number, skipped?: boolean,
  extra?: boolean, tests?: number, dirty?: boolean,
} = {}) {
  const runner = sha('runner')
  const runtime = { parallelism: change.parallelism ?? 4, cache: change.cache ?? 'warm',
    node: process.version, platform: 'linux', arch: 'x64', concurrency: 4, timeout: 90000 }
  const entries = [[file, sha(change.file ?? 'work')]]
  if (change.extra) entries.push(['components/other/test.test.mts', sha('more')])
  const files = entries.length, startedMs = change.at ?? (goal ? 5000 : 0) + id * 500, endedMs = startedMs + ms
  const hashes = entries.map(e => JSON.stringify(e))
  const workload = sha(runner + hashes.join(''))
  const run = String(id).padStart(36, '0')
  const tests = change.tests ?? 2, skipped = change.skipped ? 1 : 0
  const counts = { passed: tests - skipped, failed: 0, cancelled: 0, todo: 0, skipped }
  const start = { format: 1, revision: change.revision ?? (goal ? next : old), clean: !change.dirty, files,
    runner, run, startedMs, runtime, workload, goal: goal ? sha(goal) : null }
  return readChecks([...hashes.map(h => 'selected ' + h), 'baseline ' + JSON.stringify(start),
    ...entries.map(([path]) => 'result ' + JSON.stringify({ ...counts, path, tests, observedMs: endedMs, durationMs: ms / 2 })),
    'components ' + JSON.stringify({ ...counts, passed: counts.passed * files, skipped: counts.skipped * files, success: true,
      run, files, clean: true, endedMs, durationMs: ms, missing: [] })].join('\n'))
}

const before = [capture(1, 100), capture(2, 110)]
const plan = (subject = 'suite') => freezeGoal(before, { subject, percent: 10, createdMs: 4000, untilMs: 10000 })

test('Freeze a ten percent reduction before editing. Every observation has to clear it.', () => {
  const goal = plan()
  const check = (a: number, b: number) => checkGoal(goal, before, [capture(3, a, goal), capture(4, b, goal)])
  const met = check(80, 90)
  assert.equal(met.outcome, 'met')
  assert.equal(met.minimumReductionPct, 10) // slowest candidate 90 vs fastest baseline 100
  assert.equal(check(100, 103).outcome, 'missed')
  assert.equal(check(70, 110).outcome, 'inconclusive')
})

test('Missing, duplicated, wrong, late, dirty or incomplete evidence cannot satisfy a goal', () => {
  const goal = plan()
  const after = capture(3, 60, goal)
  const check = (...more: ReturnType<typeof readChecks>[]) => checkGoal(goal, before, [after, ...more]).outcome
  for (const change of [{ skipped: true }, { dirty: true }, { file: 'different' }, { tests: 1 },
    { at: 3000 }, { at: 9999 }, { revision: old }, { cache: 'cold' }, { parallelism: 8 }, { extra: true }]) {
    assert.equal(check(capture(4, 50, goal, change)), 'inconclusive')
  }
  assert.equal(check(), 'inconclusive')
  assert.equal(check(after), 'inconclusive')
  assert.equal(check(capture(4, 40, goal, { at: after.startedMs })), 'inconclusive')
  assert.equal(check(capture(4, 40, goal, { cache: 'unknown' })), 'inconclusive')
  assert.equal(check(capture(4, 40, goal + ' ')), 'inconclusive')
  assert.equal(checkGoal(goal, [before[0], capture(2, 115)], [after, capture(4, 50, goal)]).outcome, 'inconclusive')
  assert.throws(() => freezeGoal([before[0]], { subject: file, percent: 10, createdMs: 4000, untilMs: 10000 }))
})

test('A preselected file can stay comparable when an unrelated test joins the suite', () => {
  const goal = plan(file)
  const amended = [3, 4].map(i => capture(i, 80, goal, { extra: true }))
  assert.equal(checkGoal(goal, before, amended).outcome, 'met')
  const skipped = capture(4, 40, goal, { extra: true, skipped: true })
  assert.equal(checkGoal(goal, before, [amended[0], skipped]).outcome, 'inconclusive')
})

test('Two matching candidate logs must still match the reference workload and use a new revision', () => {
  const goal = plan()
  for (const change of [{ revision: old }, { cache: 'cold' }, { parallelism: 8 }, { file: 'different' },
    { tests: 1 }, { extra: true }]) {
    const runs = [3, 4].map(id => capture(id, 50, goal, change))
    assert.equal(checkGoal(goal, before, runs).outcome, 'inconclusive', JSON.stringify(change))
  }
  const last = capture(4, 60, goal)
  for (const first of [capture(3, 60, goal, { at: 3000 }), capture(2, 60, goal)])
    assert.equal(checkGoal(goal, before, [first, last]).outcome, 'inconclusive')
})

test('Count every after-run, require at least as many as before and bound baseline age', () => {
  const control = [...before, capture(3, 108)]
  const target = { subject: 'suite', percent: 10, createdMs: 4000, untilMs: 10000 }
  const goal = freezeGoal(control, target)
  const check = (...ms: number[]) => checkGoal(goal, control, ms.map((t, i) => capture(i + 4, t, goal)))
  assert.equal(check(80, 85).outcome, 'inconclusive')
  const met = check(80, 85, 90, 70)
  assert.equal(met.outcome, 'met')
  assert.deepEqual(met.runs, { before: 3, after: 4 })
  assert.equal(check(80, 85, 90, 120).outcome, 'inconclusive')
  assert.throws(() => freezeGoal(control, { ...target, createdMs: 7000 }))
})

test('Timing one file cannot hide lost coverage elsewhere', () => {
  const control = [1, 2].map(id => capture(id, 100, undefined, { extra: true }))
  const goal = freezeGoal(control, { subject: file, percent: 10, createdMs: 4000, untilMs: 10000 })
  const runs = [3, 4].map(id => capture(id, 50, goal))
  assert.equal(checkGoal(goal, control, runs).outcome, 'inconclusive')
})
