import assert from 'node:assert/strict'
import test from 'node:test'
import { measureLanding, type LandingQuery } from './landing.ts'

const minute = 60_000, hour = minute * 60, day = 24 * hour
const scope = ['factory', 'game', 'game/repo/main'] as const
const other = ['factory', 'game', 'game/repo/staging'] as const
const yes = () => true
const start = 14 * day, atMs = start + 6 * hour

function history(n: number, costMs: number, days = 1) {
  const members = Array.from({ length: n }, (_, i) =>
    ({ key: 'merged-' + i, landedMs: start - 1, observedMs: start }))
  const jobs = members.map(({ key }) => ({ run: 'group/1/' + key, job: 'check', members: [key],
    outcome: 'passed' as const, occurredMs: start - 1, observedMs: start, runnerMs: costMs, queueMs: 0 }))
  return { scope, source: 'baseline-1', complete: true, members, jobs,
    daysMs: Array.from({ length: days }, (_, i) => start - day * (i + 1)) }
}

function query(n = 96, costMs = 240 * minute, allocation = 600 * minute): LandingQuery {
  return { scope, revision: 'settings-1', atMs, historyDays: 1, history: history(n, costMs),
    share: { scope, revision: 'settings-1', atMs, allocatedMsPerHour: allocation, poolMsPerHour: 1200 * minute },
    current: { scope, source: 'window-1', complete: true, fromMs: start, untilMs: atMs, pulls: [], outstanding: [] } }
}

function report(input: LandingQuery) {
  const result = measureLanding(input, yes)
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('a six-hour window is limited by both confirmed PRs and allocated runner time', () => {
  const measured = report(query())
  assert.deepEqual([measured.window, measured.sampleMs, measured.horizonMs, measured.complete], [15, 15 * minute, 6 * hour, true])
  assert.equal(report(query(96, 240 * minute, 300 * minute)).window, 7)
  assert.equal(report(query(52)).window, 13)
  assert.equal(report(query(96, 240 * minute, 0)).window, 0)
  assert.equal(report(query(0)).window, 0)
  assert.equal(report(query(1)).window, 0)
  assert.equal(report({ ...query(), historyDays: undefined, history: history(96 * 7, 240 * minute, 7) }).window, 15)
})

test('a batch, a rebuild and its jobs count once each, including cancellation lag but excluding queue time', () => {
  const q = query(4)
  const h = q.history!, members = h.members.map(m => m.key)
  const job = { ...h.jobs[0], members, runnerMs: 9 * hour, queueMs: day }
  const jobs = [job, { ...job, job: 'lint', outcome: 'failed' as const }, { ...job, run: 'group/2', outcome: 'cancelled' as const },
    { ...job, run: 'group/3', outcome: 'superseded' as const }, { ...job, run: 'group/4', outcome: 'passed' as const }]
  const data = { ...h, jobs: [...jobs, ...jobs.toReversed()], members: [...h.members, ...h.members] }
  const result = report({ ...q, history: data })
  assert.deepEqual(result, report({ ...q, history: { ...h, jobs: jobs.toReversed() } }))
  assert.equal(result.baseline?.members, 4)
  assert.equal(result.baseline?.runs, 4)
  assert.equal(result.baseline?.jobs, 5)
  assert.equal(result.baseline?.runnerMs, 45 * hour)
  assert.equal(result.baseline?.queueMs, 5 * day)
  assert.equal(result.baseline?.discardedMs, 18 * hour)
  assert.equal(result.baseline?.runnerMsPerMember, 45 * hour / 4)
  assert.equal(result.window, 1)
  const conflict = { ...job, runnerMs: 0 }
  assert.equal(measureLanding({ ...q, history: { ...h, jobs: [...jobs, conflict] } }, yes), 'invalid-evidence')
})

test('count openings, landings and other closures separately and keep unfinished work visible', () => {
  const q = query(), at = { openedMs: start, observedMs: atMs }
  const open = { ...at, key: 'draft' }
  const merged = { key: 'm', openedMs: start - 1, observedMs: atMs, end: { kind: 'landed' as const, atMs: start } }
  const closed = { ...at, key: 'c', end: { kind: 'closed' as const, atMs: atMs - 1 } }
  const job = { ...q.history!.jobs[0], run: 'active', members: ['draft'], observedMs: atMs, occurredMs: start, outcome: 'running' as const }
  const current = { ...q.current, pulls: [open, closed, merged, open, merged], outstanding: [job, job] }
  const result = report({ ...q, current })
  assert.deepEqual([result.arrivals, result.landed, result.closed, result.places], [2, 1, 1, ['draft']])
  assert.equal(result.outstanding.runnerMs, job.runnerMs)
  assert.equal(result.window, 15)
  assert.equal(measureLanding({ ...q, current: { ...current, pulls: [open, { ...closed, key: open.key }] } }, yes), 'invalid-evidence')
})

test('unknown history, unmatched demand and missing grants never become spare capacity', () => {
  const q = query(2), h = q.history!, job = h.jobs[0]
  for (const patch of [
    { history: null }, { history: { ...h, complete: false } }, { historyDays: 2 }, { share: null },
    { history: { ...h, jobs: [job] } }, { history: { ...h, jobs: [{ ...job, runnerMs: null }, h.jobs[1]] } },
    { history: { ...h, jobs: h.jobs.map(j => ({ ...j, runnerMs: 0 })) } },
    { share: { ...q.share!, allocatedMsPerHour: 1201 * minute } }, { share: { ...q.share!, atMs: atMs - 1 } },
    { share: { ...q.share!, revision: 'older' } }, { current: { ...q.current, complete: false } },
    { current: { ...q.current, fromMs: start + 1 } },
  ]) {
    const result = report({ ...q, ...patch })
    assert.equal(result.window, null, JSON.stringify(patch))
    assert.equal(result.complete, false)
    assert.ok(result.gaps.length)
  }
})

test('a frozen healthy baseline belongs to one target and lasts through its incident', () => {
  const q = query()
  const later = { ...q, atMs: atMs + day, share: { ...q.share!, atMs: atMs + day },
    current: { ...q.current, fromMs: start + day, untilMs: atMs + day } }
  assert.equal(report(later).window, null)
  const frozen = report({ ...later, incidentSinceMs: start + hour })
  assert.equal(frozen.window, 15)
  assert.deepEqual(frozen.baseline, report(q).baseline)
  for (const field of ['history', 'share', 'current'] as const) {
    assert.equal(measureLanding({ ...q, [field]: { ...q[field], scope: other } }, yes), 'forbidden')
  }
  let calls = 0
  assert.equal(measureLanding(q, () => ++calls === 1), 'forbidden')
})

test('the last day of activity can be observed later, but never beyond the frozen cutoff', () => {
  const q = query(4), h = q.history!
  const history = { ...h, members: h.members.map(m => ({ ...m, observedMs: start + 1 })) }
  assert.equal(report({ ...q, history }).window, 1)
  assert.equal(measureLanding({ ...q, history, incidentSinceMs: start }, yes), 'invalid-evidence')
})

test('runner time after a closure stays visible without occupying another PR place', () => {
  const q = query(4)
  const pull = { key: 'closing', openedMs: start, observedMs: atMs, end: { kind: 'closed' as const, atMs: start + 5 } }
  const job = { run: 'group/active', job: 'slow', members: [pull.key], observedMs: atMs, occurredMs: start + 55,
    outcome: 'cancelled' as const, runnerMs: 55, queueMs: 500 }
  const current = { ...q.current, pulls: [pull], outstanding: [job] }
  const reportAfterStop = report({ ...q, current })
  assert.deepEqual(reportAfterStop.places, [])
  assert.equal(reportAfterStop.outstanding.discardedMs, 55)
  assert.equal(reportAfterStop.closed, 1)
  const duplicate = { ...job, run: q.history!.jobs[0].run, job: q.history!.jobs[0].job }
  assert.equal(measureLanding({ ...q, current: { ...current, outstanding: [duplicate] } }, yes), 'invalid-evidence')
})

test('a confirmed member cannot count as open, and projects with identical branch keys stay separate', () => {
  const q = query()
  const pull = { key: q.history!.members[0].key, openedMs: start - 5, observedMs: atMs }
  assert.equal(measureLanding({ ...q, current: { ...q.current, pulls: [pull] } }, yes), 'invalid-evidence')
  const alias = ['factory', 'editor', scope[2]] as const
  const other = report({ ...q, scope: alias, history: { ...q.history!, scope: alias },
    current: { ...q.current, scope: alias }, share: { ...q.share!, scope: alias } })
  assert.notEqual(other.target, report(q).target)
})

test('a headcount or a landing count alone overstates the window when CI is scarce', () => {
  const result = report(query())
  assert.equal(result.landingsPerHour, 4)
  assert.equal(result.ciMembersPerHour, 2.5)
  assert.equal(result.window, 15)
  assert.notEqual(result.window, result.landingsPerHour * result.horizonMs / hour)
})

test('charge a mixed failed batch and its base control once without counting either as a landing', () => {
  const q = query(96, 120 * minute), h = q.history!, key = h.members[0].key
  assert.equal(report(q).window, 24)
  const batch = { ...h.jobs[0], run: 'batch', members: [key, 'draft', 'outside'], outcome: 'failed' as const,
    runnerMs: 80 * 96 * minute, queueMs: null }
  const control = { ...batch, run: 'control', members: [], controlFor: key, runnerMs: 40 * 96 * minute }
  const history = { ...h, jobs: [...h.jobs, batch, control, { ...batch, members: ['outside', key, 'draft'] }] }
  const current = { ...q.current, pulls: [{ key: 'draft', openedMs: start, observedMs: atMs }] }
  const result = report({ ...q, history, current })
  assert.equal(result.window, 15)
  assert.equal(result.baseline?.runnerMsPerMember, 240 * minute)
  assert.equal(result.baseline?.jobs, 98)
  assert.equal(result.baseline?.queueMs, null)
  assert.equal(result.baseline?.missingQueue, 2)
  assert.equal(result.baseline?.members, 96)
  assert.deepEqual(result.places, ['draft'])
  for (const bad of [{ ...control, controlFor: undefined }, { ...control, controlFor: 'outside' },
    { ...batch, members: ['outside'] }, { ...batch, members: [key, ''] }, { ...batch, controlFor: key }]) {
    assert.equal(measureLanding({ ...q, history: { ...h, jobs: [...h.jobs, bad] } }, yes), 'invalid-evidence')
  }
  assert.equal(report({ ...q, history: { ...h, jobs: [...h.jobs.slice(1), control] } }).window, null)
})

test('after an incident the latest healthy days need fresh coverage through the skipped day', () => {
  const q = query(), at = q.atMs + day
  const later = { ...q, atMs: at, share: { ...q.share!, atMs: at },
    current: { ...q.current, fromMs: start + day, untilMs: at } }
  assert.equal(report(later).window, null)
  assert.equal(report(later).baseline?.throughMs, start)
  const history = { ...q.history!, throughMs: start + day }
  assert.equal(report({ ...later, history }).window, 15)
  assert.equal(measureLanding({ ...q, history }, yes), 'invalid-evidence')
})

test('bounded: whole capacity equals the number of places satisfying both inequalities', () => {
  let cases = 0
  for (const n of [0, 1, 4, 5, 12, 24, 52]) for (const hours of [1, 3, 6, 12])
    for (const cost of [1, 3, 7, 53]) for (const allocated of [0, 1, 10, 70]) {
      const q = query(n, cost * minute, allocated * minute)
      let expected = 0
      while ((expected + 1) * 24 <= n * hours && (expected + 1) * cost <= allocated * hours) expected++
      const current = { ...q.current, fromMs: atMs - hours * hour }
      assert.equal(report({ ...q, horizonHours: hours, current }).window, expected)
      cases++
    }
  assert.equal(cases, 448)
})
