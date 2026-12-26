import assert from 'node:assert/strict'
import test from 'node:test'

// Experiment Statistics. A model of its decisions, not a check of shipped code.
// Sources: components/BO-61.md, reviews V1-61-A to V1-61-C and the V1-61-C row
// of methods.json.
// Domains: 9,330 samples of up to five units at three times, finished or cut
// off; 15,625 studies of two groups of three assigned units; 46,656
// assignments and 216 designs; 4,681 lists of records for three units; 343 families of three p-values; 512 designs; 8,192
// pairs of a saved and a fresh result.
export const contract = {
  owner: 'BO-61',
  scope: 'When two independent groups may be compared, what their medians are, and whether a saved result still matches.',
  assumptions: [
    'The experiment owner recorded every assigned unit, the cutoff, the method and all comparisons before the results were seen (BO-05).',
    'Units are independent, and a run is not cut off because it was going badly.',
    'The interval comes from a method that was checked against an independent calculator. This model only decides how it may be used.',
  ],
  invariants: [
    'Every assigned unit is finished, cut off or missing, and counted as such. One missing, repeated or unknown unit withholds the comparison, and so does a unit that is assigned twice or to both groups.',
    'No verdict without a supported design and the complete planned family.',
    'A run that was cut off counts as unfinished up to that time. It is never dropped and never treated as finished.',
    'A median that was not reached is reported as not reached. It is never zero and never the last time seen.',
    'The planned method is used for both groups. A sample median needs every run finished.',
    'Holm needs exactly the planned comparisons. Otherwise there is no adjusted p-value at all.',
    'A difference is reported only from a complete study of enough units whose bounded interval excludes zero.',
    'A saved result matches only if everything except its creation time is exactly equal.',
  ],
  progress: 'A complete two-group study with a supported method gets its medians and a verdict.',
  exclusions: [
    'How good the interval method is. That needs independent reference values.',
    'Paired tasks, more than two groups and repeated looks. They stay descriptive.',
    'What to do about a difference (BO-62).',
  ],
  tickets: {
    'V1-61-A': 'median and conclude: [2,4] against [1,3] gives 3 and 2 and is too small for a verdict.',
    'V1-61-B': 'design, cover and holm: a third group, matched tasks, a missing unit or a missing comparison stops inference.',
    'V1-61-C': 'crossing, conclude and replay: unfinished runs stay in the verdict, and a changed estimate fails the check.',
  },
} as const

// At one time, finished runs count before the ones that were cut off.
export type Unit = { at: number, done: boolean }
export type Median = number | 'not reached' | 'unavailable'
// The first time at which at most half of the group is still unfinished.
export function crossing(units: readonly Unit[]): Median {
  if (units.length === 0) return 'unavailable'
  let left = 1n, all = 1n
  for (const at of [...new Set(units.map(unit => unit.at))].sort((a, b) => a - b)) {
    const open = units.filter(unit => unit.at >= at).length, finished = units.filter(unit => unit.at === at && unit.done).length
    // Exact fractions, because one half has to be met exactly.
    left *= BigInt(open - finished)
    all *= BigInt(open)
    if (left * 2n <= all) return at
  }
  return 'not reached'
}
export function median(units: readonly Unit[], method: 'sample median' | 'first crossing'): Median {
  if (method === 'first crossing') return crossing(units)
  if (units.length === 0 || units.some(unit => !unit.done)) return 'unavailable'
  const times = units.map(unit => unit.at).sort((a, b) => a - b), middle = times.length >> 1
  return times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2
}

export type Record = Unit & { unit: string }
export function cover(assigned: readonly string[], records: readonly Record[]) {
  const names = records.map(record => record.unit)
  if (new Set(assigned).size !== assigned.length || new Set(names).size !== names.length || names.some(name => !assigned.includes(name))) return 'invalid input'
  const missing = assigned.filter(name => !names.includes(name))
  return { finished: records.filter(record => record.done).length, cutOff: records.filter(record => !record.done).length, missing }
}

export type Design = { groups: number, matched: boolean, planned: readonly string[], supplied: readonly string[] }
export function design({ groups, matched, planned, supplied }: Design): 'supported' | 'unsupported design' | 'incomplete family' {
  if (groups !== 2 || matched) return 'unsupported design'
  const same = planned.length > 0 && new Set(planned).size === planned.length && supplied.length === planned.length && planned.every(name => supplied.includes(name))
  return same ? 'supported' : 'incomplete family'
}

// p-values in thousandths, so that nothing is rounded.
export function holm(p: readonly number[]): number[] {
  const order = p.map((_, index) => index).sort((a, b) => p[a] - p[b]), adjusted = [...p]
  let least = 0
  for (const [rank, index] of order.entries()) adjusted[index] = least = Math.max(least, Math.min(1000, (p.length - rank) * p[index]))
  return adjusted
}

export type Bound = number | 'unbounded'
// Everything that was fixed before the results, and what was found.
export type Study = { design: Design, method: 'sample median' | 'first crossing', groups: readonly [Group, Group], interval: { low: Bound, high: Bound } | 'unavailable', enough: number }
export type Group = { assigned: readonly string[], records: readonly Record[] }
export function conclude({ design: plan, method, groups, interval, enough }: Study): 'difference' | 'inconclusive' | 'withheld' {
  if (design(plan) !== 'supported' || groups[0].assigned.some(name => groups[1].assigned.includes(name))) return 'withheld'
  for (const { assigned, records } of groups) {
    const seen = cover(assigned, records)
    if (seen === 'invalid input' || seen.missing.length > 0 || typeof median(records, method) !== 'number') return 'withheld'
  }
  if (interval === 'unavailable') return 'withheld'
  const { low, high } = interval
  if (groups.some(group => group.assigned.length < enough) || low === 'unbounded' || high === 'unbounded') return 'inconclusive'
  return low > 0 || high < 0 ? 'difference' : 'inconclusive'
}

export type Value = number | 'not reached' | 'unavailable'
export type Body = { estimate: Value, low: Value, high: Value, createdAt: number }
export function replay(saved: Body, fresh: Body): 0 | 1 {
  const text = ({ estimate, low, high }: Body) => JSON.stringify([estimate, low, high])
  return text(saved) === text(fresh) ? 0 : 1
}

const plan: Design = { groups: 2, matched: false, planned: ['p', 'q'], supplied: ['q', 'p'] }, fixed = { design: plan, method: 'first crossing' as const }
const done = (...times: number[]): Unit[] => times.map(at => ({ at, done: true })), cut = (...times: number[]): Unit[] => times.map(at => ({ at, done: false }))
const group = (name: string, units: readonly Unit[]): Group => ({ assigned: units.map((_, index) => name + index), records: units.map((unit, index) => ({ ...unit, unit: name + index })) })

test('allowed: planned medians, one exact crossing, and an adjusted pair of p-values', () => {
  assert.deepEqual([median(done(2, 4), 'sample median'), median(done(1, 3), 'sample median')], [3, 2])
  // The same finished runs have another first crossing. The two are different quantities.
  assert.equal(median(done(2, 4), 'first crossing'), 2)
  assert.equal(crossing([...done(1, 2, 3), ...cut(4, 4, 4)]), 3)
  assert.deepEqual(holm([10, 30]), [20, 30])
  assert.equal(conclude({ ...fixed, groups: [group('a', done(1, 1, 2)), group('b', done(3, 3, 3))], interval: { low: 1, high: 2 }, enough: 3 }), 'difference')
})

test('refused: two units, a dropped timeout, matched tasks, a third group and a missing comparison', () => {
  const small = { ...fixed, groups: [group('a', done(2, 4)), group('b', done(1, 3))] as const, interval: { low: 1, high: 2 }, enough: 3 }
  assert.equal(conclude(small), 'inconclusive')
  const late = group('a', [...done(1, 2), ...cut(9)]), dropped = { ...late, records: late.records.slice(0, 2) }
  assert.deepEqual(cover(dropped.assigned, dropped.records), { finished: 2, cutOff: 0, missing: ['a2'] })
  assert.equal(conclude({ ...small, enough: 1, groups: [dropped, small.groups[1]] }), 'withheld')
  assert.equal(design(plan), 'supported')
  assert.deepEqual([design({ ...plan, matched: true }), design({ ...plan, groups: 3 }), design({ ...plan, supplied: ['p'] })], ['unsupported design', 'unsupported design', 'incomplete family'])
  assert.equal(median([...done(1), ...cut(2)], 'sample median'), 'unavailable')
  // One unit assigned three times is one unit, and nobody can be in both groups.
  const wide = { ...small, interval: { low: 1, high: 2 }, groups: [group('a', done(1, 1, 2)), group('b', done(3, 3, 3))] as const }
  const once: Group = { assigned: ['a0', 'a0', 'a0'], records: [{ unit: 'a0', at: 1, done: true }] }
  assert.deepEqual([conclude(wide), conclude({ ...wide, groups: [once, wide.groups[1]] }), conclude({ ...wide, groups: [wide.groups[0], wide.groups[0]] })], ['difference', 'withheld', 'withheld'])
  // The plan was a sample median. A run that was cut off has none.
  const mixed = { ...wide, groups: [group('a', [...done(1, 2), ...cut(9)]), wide.groups[1]] as const }
  assert.deepEqual([conclude(mixed), conclude({ ...mixed, method: 'sample median' })], ['difference', 'withheld'])
  assert.equal(conclude({ ...wide, design: { ...plan, supplied: ['p'] } }), 'withheld')
  assert.deepEqual([crossing([]), median([], 'sample median')], ['unavailable', 'unavailable'])
  // One unit twice hides the one that is missing.
  const twice = { ...late, records: [late.records[0], late.records[0], late.records[1]] }
  assert.equal(conclude({ ...small, enough: 1, groups: [twice, small.groups[1]] }), 'withheld')
})

test('recovery: unfinished runs undo a win, and a restored estimate matches again', () => {
  const fast = [...done(1), ...cut(9, 9)], control = group('b', done(3, 3, 3)), wins = { low: 1, high: 3 }
  assert.equal(conclude({ ...fixed, groups: [group('a', fast.filter(unit => unit.done)), control], interval: wins, enough: 1 }), 'difference')
  assert.equal(conclude({ ...fixed, groups: [group('a', fast), control], interval: wins, enough: 1 }), 'withheld')
  const saved: Body = { estimate: 0.25, low: 0.1, high: 'unavailable', createdAt: 1 }
  assert.equal(replay({ ...saved, estimate: 0.2500001 }, saved), 1)
  assert.equal(replay({ ...saved, createdAt: 2 }, saved), 0)
})

function choices<T>(items: readonly T[], length: number): T[][] {
  return length === 0 ? [[]] : choices(items, length - 1).flatMap(start => items.map(item => [...start, item]))
}

// A second way to the same answer: a run that was cut off hands its share
// equally to the runs that lasted longer. All shares are whole parts of 120.
function shares(units: readonly Unit[]): Median {
  const row = [...units].sort((a, b) => a.at - b.at || Number(b.done) - Number(a.done)), share = row.map(() => 120 / row.length)
  let finished = 0
  for (const [index, unit] of row.entries()) {
    if (unit.done) {
      finished += share[index]
      if (finished >= 60) return unit.at
    } else for (let later = index + 1; later < row.length; later++) share[later] += share[index] / (row.length - index - 1)
  }
  return 'not reached'
}
function checkCrossing(rule: typeof crossing) {
  const kinds = [1, 2, 3].flatMap(at => [true, false].map(done => ({ at, done })))
  let samples = 0
  for (const size of [1, 2, 3, 4, 5]) for (const units of choices(kinds, size)) {
    const expected = shares(units), found = rule(units)
    if (expected === 'not reached') assert.equal(found, expected, 'invented a median')
    assert.equal(found, expected, 'wrong crossing')
    samples++
  }
  return samples
}

function checkStudies(rule: typeof conclude) {
  const kinds = [...done(1, 2, 3), ...cut(3), null], lists = choices(kinds, 3)
  const built = lists.map(list => ({ list, units: list.filter(unit => unit !== null) }))
  const make = (name: string, list: readonly (Unit | null)[]): Group => ({ assigned: list.map((_, index) => name + index), records: list.flatMap((unit, index) => unit ? [{ ...unit, unit: name + index }] : []) })
  const intervals: Study['interval'][] = [{ low: 1, high: 2 }, { low: -2, high: -1 }, { low: -1, high: 1 }, { low: 0, high: 1 }, { low: 1, high: 'unbounded' }, { low: 'unbounded', high: -1 }, 'unavailable']
  let studies = 0
  for (const a of built) for (const b of built) {
    const groups = [make('a', a.list), make('b', b.list)] as const, whole = [a, b].every(({ units }) => units.length === 3), reached = [a, b].every(({ units }) => units.length > 0 && shares(units) !== 'not reached')
    for (const [index, interval] of intervals.entries()) for (const enough of [3, 4]) for (const method of ['first crossing', 'sample median'] as const) {
      const verdict = rule({ design: plan, method, groups, interval, enough })
      if (!whole) assert.equal(verdict, 'withheld', 'a missing unit disappeared')
      else if (!reached) assert.equal(verdict, 'withheld', 'an unfinished group was judged')
      else if (method === 'sample median' && [...a.units, ...b.units].some(unit => !unit.done)) assert.equal(verdict, 'withheld', 'used another method than planned')
      else assert.equal(verdict, index === 6 ? 'withheld' : index < 2 && enough === 3 ? 'difference' : 'inconclusive', 'the interval was misread')
    }
    studies++
  }
  return studies
}

// Complete and clear studies. Only the names and the design decide.
function checkPremises(rule: typeof conclude) {
  let cases = 0
  const make = (assigned: string[]): Group => ({ assigned, records: assigned.map(unit => ({ unit, at: 1, done: true })) }), clear = { ...fixed, interval: { low: 1, high: 2 }, enough: 3 }
  for (const names of choices(['a', 'b', 'c', 'd', 'e', 'f'], 6)) {
    const verdict = rule({ ...clear, groups: [make(names.slice(0, 3)), make(names.slice(3))] })
    assert.equal(verdict, new Set(names).size === 6 ? 'difference' : 'withheld', 'counted one unit twice')
    cases++
  }
  const groups = [make(['a', 'b', 'c']), make(['d', 'e', 'f'])] as const, lists = [[], ['p'], ['q'], ['p', 'q'], ['q', 'p'], ['p', 'p']]
  for (const count of [1, 2, 3]) for (const matched of [false, true]) for (const planned of lists) for (const supplied of lists) {
    const good = count === 2 && !matched && planned.length > 0 && new Set(planned).size === planned.length && planned.toSorted().join() === supplied.toSorted().join()
    assert.equal(rule({ ...clear, groups, design: { groups: count, matched, planned, supplied } }), good ? 'difference' : 'withheld', 'judged without a supported design')
    cases++
  }
  return cases
}

function checkCover(rule: typeof cover) {
  // Three assigned units and a stranger, each finished or cut off.
  const kinds = ['a', 'b', 'c', 'x'].flatMap(unit => [true, false].map(done => ({ unit, at: 1, done })))
  let lists = 0
  for (const size of [0, 1, 2, 3, 4]) for (const records of choices(kinds, size)) {
    const found = rule(['a', 'b', 'c'], records), times = ['a', 'b', 'c', 'x'].map(unit => records.filter(record => record.unit === unit).length)
    if (times[3] > 0 || times.some(count => count > 1)) assert.equal(found, 'invalid input', 'accepted a repeated or unknown unit')
    else assert.deepEqual(found, { finished: records.filter(record => record.done).length, cutOff: records.filter(record => !record.done).length, missing: ['a', 'b', 'c'].filter((_, index) => times[index] === 0) }, 'wrong counts')
    lists++
  }
  return lists
}

function checkHolm(rule: typeof holm) {
  let families = 0
  for (const p of choices([1, 10, 17, 25, 30, 50, 400], 3)) {
    // Holm is the closed test: every group of comparisons that holds this one.
    const expected = p.map((_, index) => Math.max(...[1, 2, 3, 4, 5, 6, 7].filter(set => set & 1 << index).map(set => {
      const members = p.filter((_, member) => set & 1 << member)
      return Math.min(1000, members.length * Math.min(...members))
    })))
    assert.deepEqual(rule(p), expected, 'wrong adjustment')
    families++
  }
  return families
}

function checkDesigns(rule: typeof design) {
  const lists = [0, 1, 2, 3, 4, 5, 6, 7].map(set => ['p', 'q', 'r'].filter((_, index) => set & 1 << index))
  let designs = 0
  for (const groups of [1, 2, 3, 4]) for (const matched of [false, true]) for (const planned of lists) for (const supplied of lists) {
    const result = rule({ groups, matched, planned, supplied })
    if (groups !== 2 || matched) assert.equal(result, 'unsupported design', 'tested dependent or extra groups')
    else assert.equal(result, planned.length > 0 && planned.join() === supplied.join() ? 'supported' : 'incomplete family', 'the family changed')
    designs++
  }
  return designs
}

function checkReplay(rule: typeof replay) {
  const values: Value[] = [0, 0.0000001, 'not reached', 'unavailable'], bodies = choices(values, 3)
  let pairs = 0
  for (const saved of bodies) for (const fresh of bodies) for (const createdAt of [1, 2]) {
    const body = ([estimate, low, high]: Value[], time: number): Body => ({ estimate, low, high, createdAt: time })
    const equal = saved.every((value, index) => Object.is(value, fresh[index]))
    assert.equal(rule(body(saved, 1), body(fresh, createdAt)), equal ? 0 : 1, equal ? 'a new date broke the result' : 'missed a changed value')
    pairs++
  }
  return pairs
}

test('exhaustive: 9,330 samples agree with a second way to find the crossing', () => assert.equal(checkCrossing(crossing), 6 + 36 + 216 + 1296 + 7776))
test('exhaustive: 15,625 studies never lose an assigned unit', () => assert.equal(checkStudies(conclude), 5 ** 6))
test('exhaustive: 46,656 assignments and 216 designs decide before any result', () => assert.equal(checkPremises(conclude), 6 ** 6 + 216))
test('exhaustive: 4,681 lists of records count every assigned unit once', () => assert.equal(checkCover(cover), 1 + 8 + 64 + 512 + 4096))
test('exhaustive: 343 families, 512 designs and 8,192 saved results', () => {
  assert.deepEqual([checkHolm(holm), checkDesigns(design), checkReplay(replay)], [343, 512, 8192])
  for (const [planned, supplied] of [[['p', 'q'], ['p', 'p']], [['p', 'p'], ['p', 'q']]]) assert.equal(design({ groups: 2, matched: false, planned, supplied }), 'incomplete family')
})

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (run: () => unknown, message: RegExp) => assert.throws(run, { name: 'AssertionError', message })
  const only = (item: Group): Group => ({ ...item, records: item.records.filter(record => record.done) })
  // Finished runs only, unfinished runs as finished, and the last time as the median.
  fails(() => checkCrossing(units => crossing(units.filter(unit => unit.done))), /invented a median/)
  fails(() => checkCrossing(units => crossing(units.map(unit => ({ ...unit, done: true })))), /invented a median/)
  fails(() => checkCrossing(units => { const found = crossing(units); return found === 'not reached' ? Math.max(...units.map(unit => unit.at)) : found }), /invented a median/)
  // The midpoint of a flat stretch, as in another library.
  fails(() => checkCrossing(units => units.every(unit => unit.done) ? median(units, 'sample median') : crossing(units)), /wrong crossing/)
  // Assigned units rebuilt from the rows, and finished runs only when the median is not reached.
  const rows = (item: Group): Group => ({ ...item, assigned: item.records.map(record => record.unit) })
  fails(() => checkStudies(study => conclude({ ...study, groups: [rows(study.groups[0]), rows(study.groups[1])] })), /a missing unit disappeared/)
  const fallback = (item: Group) => crossing(item.records) === 'not reached' && item.records.length === 3 ? rows(only(item)) : item
  fails(() => checkStudies(study => conclude({ ...study, groups: [fallback(study.groups[0]), fallback(study.groups[1])] })), /an unfinished group was judged/)
  // Trusting the assignment, looking inside each group only, and leaving out the plan.
  const rename = (item: Group, start: string): Group => ({ assigned: item.assigned.map((_, index) => start + index), records: item.records.map((record, index) => ({ ...record, unit: start + index })) })
  fails(() => checkPremises(study => conclude({ ...study, groups: [rename(study.groups[0], 'a'), rename(study.groups[1], 'b')] })), /counted one unit twice/)
  fails(() => checkPremises(study => new Set(study.groups[0].assigned).size + new Set(study.groups[1].assigned).size === 6 ? conclude({ ...study, groups: [rename(study.groups[0], 'a'), rename(study.groups[1], 'b')] }) : 'withheld'), /counted one unit twice/)
  fails(() => checkPremises(study => conclude({ ...study, design: plan })), /judged without a supported design/)
  fails(() => checkStudies(study => conclude({ ...study, method: 'first crossing' })), /used another method than planned/)
  // An open end read as zero, and too few units.
  fails(() => checkStudies(study => conclude({ ...study, interval: study.interval === 'unavailable' ? study.interval : { low: study.interval.low === 'unbounded' ? 0 : study.interval.low, high: study.interval.high === 'unbounded' ? 0 : study.interval.high } })), /the interval was misread/)
  fails(() => checkStudies(study => conclude({ ...study, enough: 1 })), /the interval was misread/)
  // Keeping the last row of a repeated unit, and ignoring a stranger.
  fails(() => checkCover((assigned, records) => cover(assigned, [...new Map(records.map(record => [record.unit, record])).values()])), /accepted a repeated or unknown unit/)
  fails(() => checkCover((assigned, records) => cover(assigned, records.filter(record => assigned.includes(record.unit)))), /accepted a repeated or unknown unit/)
  // Bonferroni, and Holm without its running maximum.
  fails(() => checkHolm(p => p.map(value => Math.min(1000, value * p.length))), /wrong adjustment/)
  fails(() => checkHolm(p => p.map(value => (p.length - p.toSorted((a, b) => a - b).indexOf(value)) * value)), /wrong adjustment/)
  fails(() => checkDesigns(plan => design({ ...plan, groups: Math.min(plan.groups, 2) })), /tested dependent or extra groups/)
  fails(() => checkDesigns(plan => design({ ...plan, matched: false })), /tested dependent or extra groups/)
  fails(() => checkDesigns(plan => design({ ...plan, planned: plan.supplied })), /the family changed/)
  // Comparing what is displayed, reading unavailable as zero, and comparing the date.
  const shown = (value: Value) => typeof value === 'number' ? Number(value.toFixed(3)) : value, change = (body: Body, how: (value: Value) => Value): Body => ({ ...body, estimate: how(body.estimate), low: how(body.low), high: how(body.high) })
  fails(() => checkReplay((saved, fresh) => replay(change(saved, shown), change(fresh, shown))), /missed a changed value/)
  fails(() => checkReplay((saved, fresh) => replay(change(saved, value => value === 'unavailable' ? 0 : value), change(fresh, value => value === 'unavailable' ? 0 : value))), /missed a changed value/)
  fails(() => checkReplay((saved, fresh) => saved.createdAt === fresh.createdAt ? replay(saved, fresh) : 1), /a new date broke the result/)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(checkCrossing(units => crossing(units.map(unit => ({ ...unit })))), 9330)
  assert.equal(checkStudies(study => conclude({ ...study })), 15625)
  assert.equal(checkCover((assigned, records) => cover([...assigned], [...records])), 4681)
  assert.equal(checkPremises(study => conclude({ ...study })), 46872)
  assert.deepEqual([checkHolm(p => [...holm([...p])]), checkDesigns(plan => design({ ...plan })), checkReplay((saved, fresh) => replay(change(saved, value => value), change(fresh, value => value)))], [343, 512, 8192])
})
