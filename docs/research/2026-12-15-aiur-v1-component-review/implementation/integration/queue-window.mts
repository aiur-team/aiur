// Offline sensitivity study. Cumulative prefixes, one target, ordered results.
// A prefix consumes one whole build reservation until all earlier results resolve.
// Early failures spend fewer minutes but cannot identify a culprit out of order.
import assert from 'node:assert/strict'
import { arrivals } from './queue-trace.mts'

type Policy = 'fixed' | 'adaptive'
type Work = {id: number, at: number, bad: boolean}
type Job = Work & {start: number, end: number}
type Scenario = {times: number[], seconds: number, jobs: number, available: number}

export function replay({times, seconds, jobs, available}: Scenario, policy: Policy,
                       failures: number[] = [], early: number[] = []) {
  const cap = Math.floor(available / jobs)
  assert(cap >= 1 && Number.isInteger(jobs) && jobs > 0 && seconds > 0)
  assert(times.length && times.every((t,i) => t >= 0 && (!i || times[i-1] <= t)))
  const bad = new Set(failures), quick = new Set(early)
  assert(bad.size === failures.length && failures.every(i => Object.hasOwn(times, i)))
  assert(quick.size === early.length && early.every(i => bad.has(i)))
  const pending: Work[] = times.map((at,id) => ({id, at, bad: bad.has(id)}))
  const active: Job[] = [], delays: number[] = []
  const landed = new Set<number>()
  let clock = 0, starts = 0, red = 0, invalidated = 0, spent = 0, discarded = 0
  let window = policy === 'fixed' ? cap : Math.min(2, cap)
  while (landed.size < times.length) {
    const next = active.length < window ? pending[0]?.at : undefined
    clock = Math.max(clock, Math.min(next ?? Infinity, active[0]?.end ?? Infinity))
    assert(Number.isFinite(clock))
    while (active[0]?.end <= clock) {
      const first = active.shift()!
      spent += first.end - first.start
      if (first.bad) {
        red++
        if (policy === 'adaptive') window = Math.max(1, Math.floor(window / 2))
        // A changed prefix invalidates its entire suffix, including completed checks.
        for (const job of active.splice(0)) {
          const lost = Math.min(clock, job.end) - job.start
          spent += lost
          discarded += lost
          invalidated++
          pending.push(job)
        }
        pending.push({id: first.id, at: clock + 1200, bad: false})
        pending.sort((a,b) => a.at - b.at || a.id - b.id)
      } else {
        assert(!landed.has(first.id))
        landed.add(first.id)
        delays.push((clock - times[first.id]) / 60)
        if (policy === 'adaptive') window = Math.min(cap, window + 1)
      }
    }
    while (active.length < window && pending[0]?.at <= clock) {
      const entry = pending.shift()!
      const duration = entry.bad && quick.has(entry.id) ? Math.min(seconds, 300) : seconds
      active.push({...entry, start: clock, end: clock + duration})
      starts++
    }
    assert(active.length * jobs <= available)
    assert.equal(active.length + pending.length + landed.size, times.length)
  }
  assert.equal(red, bad.size)
  assert.equal(starts, landed.size + red + invalidated)
  assert.equal(spent - discarded, (landed.size + red) * seconds - quick.size * Math.max(0, seconds - 300))
  delays.sort((a,b) => a-b)
  return {p90: delays[Math.ceil(delays.length * .9) - 1], discarded: discarded * jobs / 60,
    cost: spent * jobs / 60 / landed.size, starts, invalidated, red, landed: landed.size}
}

const range = (n: number) => Array.from({length: n}, (_,i) => i)
function choices(ids: number[], n: number): number[][] {
  if (!n) return [[]]
  return ids.flatMap((id,i) => choices(ids.slice(i+1), n-1).map(group => [id, ...group]))
}
const small = {times: arrivals, seconds: 1800, jobs: 1, available: 4}
const burst = {seconds: 3180, jobs: 3, available: 18,
  times: [...range(60).map(i => i*600), ...range(30).map(i => 7200 + i*120)].sort((a,b) => a-b)}
const clustered = range(86).map(i => range(5).map(j => i+j))
const spaced = range(10).map(i => range(5).map(j => i+20*j))
const pairs = choices(range(21), 2)

export function compare(scenario: Scenario, groups: number[][], earlyCount: number) {
  const cases = groups.flatMap(group => choices(group, earlyCount).map(early =>
    (['fixed','adaptive'] as const).map(policy => replay(scenario, policy, group, early))))
  function means(key: 'p90'|'cost'|'discarded') {
    return [0,1].map(i => +(cases.reduce((sum,pair) => sum + pair[i][key], 0) / cases.length).toFixed(1))
  }
  return {cases: cases.length, p90: means('p90'), cost: means('cost'), discarded: means('discarded'),
    bothBetter: cases.filter(([a,b]) => b.cost < a.cost && b.p90 < a.p90).length}
}

if (import.meta.main) {
  console.log('Mean p90, runner-minutes per landing and discarded runner-minutes. Fixed first, adaptive second.')
  for (const [name, scenario, groups, k] of [
    ['21 additions', small, pairs, 1], ['Burst, spaced', burst, spaced, 3], ['Burst, cluster', burst, clustered, 3]
  ] as const) {
    for (const early of [0,k]) console.log(name, early, 'early', JSON.stringify(compare(scenario, groups, early)))
  }
  console.log('Burst, all green', JSON.stringify(compare(burst, [[]], 0)))
}
