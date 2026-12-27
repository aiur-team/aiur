import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { adjustFamily, analyzeFrozen, validateFrozenDesign, type FrozenResult } from './design.ts'

// Synthetic studies only. The first one is read from the published example, so the two cannot drift apart.
const example = [...readFileSync(new URL('../README.md', import.meta.url), 'utf8').matchAll(/```json\n([^`]+)```/g)].map(match => match[1])
type Row = { unit_id: string, group: string, value: number, censored: boolean }
const published = () => ({ spec: JSON.parse(example[0]), snapshot: JSON.parse(example[1]) })
const request = { design: 'independent-two-group', family: ['load'] } as const

type Values = readonly (number | 'cut' | null)[]
/** One metric for two groups. `cut` is a run that was stopped at the cutoff of 9 ms, null is a unit without a record. */
function study(metrics: Record<string, readonly [Values, Values]>, method = 'first crossing', family = Object.keys(metrics)) {
  const [[a, b]] = Object.values(metrics), binary = method === 'newcombe and fisher'
  const rows = (list: Values, group: string): Row[] => list.flatMap((value, i) => value === null ? [] : [{ unit_id: group + i, group, value: value === 'cut' ? 9 : value, censored: value === 'cut' }])
  return {
    spec: {
      experiment_id: 'E', design: 'independent-two-group', cutoff_ms: 9, min_samples: 1, primary_metrics: family,
      assignments: { A: a.map((_, i) => 'A' + i), B: b.map((_, i) => 'B' + i) },
      metrics: Object.keys(metrics).map(id => ({ id, kind: binary ? 'binary' : 'duration', unit: binary ? 'share' : 'ms', method, direction: 'lower_is_better' })),
    },
    snapshot: {
      experiment_id: 'E', groups: ['A', 'B'],
      metrics: Object.fromEntries(Object.entries(metrics).map(([id, [one, two]]) => [id, { kind: binary ? 'binary' : 'duration', rows: [...rows(one, 'A'), ...rows(two, 'B')] }])),
    },
  }
}
const share = (yes: number, all: number): Values => Array.from({ length: all }, (_, i) => i < yes ? 1 : 0)

function folder(t: TestContext, files: Record<string, unknown>) {
  const dir = mkdtempSync(join(tmpdir(), 'frozen-'))
  t.after(() => rmSync(dir, { recursive: true }))
  for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value))
  return dir
}
async function run(t: TestContext, { spec, snapshot }: { spec: Record<string, unknown> & { primary_metrics: string[] }, snapshot: unknown }) {
  return analyzeFrozen({ design: request.design, family: spec.primary_metrics, check: false, dir: folder(t, { 'spec.json': spec, 'snapshot.json': snapshot }) })
}
function result(answer: Awaited<ReturnType<typeof analyzeFrozen>>): FrozenResult {
  assert.ok(typeof answer === 'object', String(answer))
  return answer
}

test('the published example: medians 3 and 2, a change of -1, and too few units for more', async t => {
  const dir = folder(t, { 'spec.json': example[0], 'snapshot.json': example[1] }), count = { assigned: 2, finished: 2, censored: 0, missing: 0 }
  const sum = (body: string) => 'sha256:' + createHash('sha256').update(body).digest('hex')
  assert.deepEqual(await analyzeFrozen({ ...request, dir, check: false }), {
    counts: { load: { A: count, B: count } }, estimates: { load: { groups: { A: 3, B: 2 }, difference: -1 } }, intervals: { load: null }, adjustedP: null,
    warnings: ['load: fewer units than the planned minimum', 'load: no checked interval or test for durations', 'no joint result: the primary family is not complete'],
    inputHashes: { 'spec.json': sum(example[0]), 'snapshot.json': sum(example[1]) },
  })
  assert.deepEqual(readdirSync(dir).sort(), ['snapshot.json', 'spec.json'])
})

test('one timed-out unit without a record is counted, and nothing is estimated from the rest', async t => {
  const whole = result(await run(t, study({ load: [[1, 2, 3], [2, 3, 'cut']] })))
  assert.deepEqual(whole.estimates.load, { groups: { A: 2, B: 3 }, difference: 1 })
  const lost = result(await run(t, study({ load: [[1, 2, 3], [2, 3, null]] })))
  assert.deepEqual(lost.counts.load, { A: { assigned: 3, finished: 3, censored: 0, missing: 0 }, B: { assigned: 3, finished: 2, censored: 0, missing: 1 } })
  assert.deepEqual([lost.estimates.load, lost.intervals.load, lost.adjustedP], [null, null, null])
  assert.ok(lost.warnings.includes('load: an assigned unit has no record'))
  // The same for shares. The other metric of the study keeps its own numbers, but there is no joint result.
  const both = result(await run(t, study({ crash: [share(1, 3), [1, 0, null]], stall: [share(1, 3), share(2, 3)] }, 'newcombe and fisher')))
  assert.deepEqual([both.estimates.crash, both.intervals.crash, both.adjustedP], [null, null, null])
  assert.ok(both.estimates.stall && both.intervals.stall)
})

test('unit U7 in both groups, a repeated row, a stranger and a wrong group are refused', () => {
  const { spec, snapshot } = published(), rows: Row[] = snapshot.metrics.load.rows
  const check = (assignments: unknown, list: unknown) => validateFrozenDesign({ ...spec, assignments }, { ...snapshot, metrics: { load: { kind: 'duration', rows: list } } }, request)
  assert.ok(typeof check(spec.assignments, rows) === 'object')
  const named = (names: string[]) => rows.map((row, i) => ({ ...row, unit_id: names[i] }))
  assert.equal(check({ A: ['a1', 'U7'], B: ['U7', 'b2'] }, named(['a1', 'U7', 'U7', 'b2'])), 'invalid_input')
  assert.equal(check({ A: ['a1', 'U7'], B: ['U7', 'b2'] }, [rows[0], rows[3], { ...rows[1], unit_id: 'U7' }]), 'invalid_input')
  assert.equal(check({ A: ['a1', 'a1'], B: ['b1', 'b2'] }, rows), 'invalid_input')
  assert.equal(check(spec.assignments, [...rows, rows[0]]), 'invalid_input')
  assert.equal(check(spec.assignments, named(['a1', 'a2', 'b1', 'x'])), 'invalid_input')
  assert.equal(check(spec.assignments, [{ ...rows[0], group: 'B' }, ...rows.slice(1)]), 'invalid_input')
  // The rows fit these assignments, so only the assignment itself is wrong.
  for (const units of [[], ['a1', ' '], ['a1', 2], 'a1']) {
    const own = [...units].length === 2 && Array.isArray(units) ? units : units.length ? ['a1'] : []
    assert.equal(check({ ...spec.assignments, A: units }, [...own.map((unit_id, i) => ({ ...rows[i], unit_id })), ...rows.slice(2)]), 'invalid_input', JSON.stringify(units))
  }
})

test('matched tasks, a third group and another design are unsupported', () => {
  const { spec, snapshot } = published(), rows: Row[] = snapshot.metrics.load.rows
  assert.equal(validateFrozenDesign({ ...spec, design: 'paired' }, snapshot, request), 'unsupported_design')
  assert.equal(validateFrozenDesign(spec, snapshot, { ...request, design: 'paired' as never }), 'unsupported_design')
  assert.equal(validateFrozenDesign({ ...spec, design: 'paired' }, snapshot, { ...request, design: 'paired' as never }), 'unsupported_design')
  assert.equal(validateFrozenDesign({ ...spec, assignments: { ...spec.assignments, C: ['c1'] } }, snapshot, request), 'unsupported_design')
  assert.equal(validateFrozenDesign({ ...spec, pairs: [['a1', 'b1']] }, snapshot, request), 'unsupported_design')
  assert.equal(validateFrozenDesign(spec, { ...snapshot, metrics: { load: { kind: 'duration', rows: rows.map(row => ({ ...row, pair_id: 'p' })) } } }, request), 'unsupported_design')
  assert.equal(validateFrozenDesign({ ...spec, assignments: { ...spec.assignments, C: ['c1'] } }, { ...snapshot, groups: ['A', 'B', 'C'] }, request), 'unsupported_design')
  assert.equal(validateFrozenDesign(spec, { ...snapshot, groups: ['A', 'B', 'C'] }, request), 'unsupported_design')
  assert.equal(validateFrozenDesign({ ...spec, assignments: { A: ['a1', 'a2'] } }, { ...snapshot, groups: ['A'] }, request), 'unsupported_design')
})

test('group names that are whole numbers are refused, because their written order is lost', () => {
  const { spec, snapshot } = published(), { A, B } = spec.assignments, rows: Row[] = snapshot.metrics.load.rows
  const named = (one: string, two: string, groups: string[]) => validateFrozenDesign({ ...spec, assignments: JSON.parse('{' + JSON.stringify(one) + ':' + JSON.stringify(A) + ',' + JSON.stringify(two) + ':' + JSON.stringify(B) + '}') },
    { ...snapshot, groups, metrics: { load: { kind: 'duration', rows: rows.map(row => ({ ...row, group: row.group === 'A' ? one : two })) } } }, request)
  // The plan names 2 first, so 2 is the baseline. After JSON.parse the first key is 1.
  for (const groups of [['2', '1'], ['1', '2']]) assert.equal(named('2', '1', groups), 'invalid_input')
  assert.equal(named('A', '1', ['1', 'A']), 'invalid_input')
  const kept = named('v2', 'v1', ['v2', 'v1'])
  assert.ok(typeof kept === 'object')
  assert.deepEqual([kept.planned[0].baseline.name, kept.planned[0].candidate.name], ['v2', 'v1'])
})

test('Holm: .01 and .03 give .02 and .03, and a part of the family gives nothing', () => {
  assert.deepEqual(adjustFamily(['p', 'q'], { q: .03, p: .01 }), { p: .02, q: .03 })
  // Reference values from statsmodels 0.15.0, as saved in V0.
  const p = { a: .01, b: .04, c: .03, d: .01, e: .8, f: 1 }, expected = { a: .06, b: .12, c: .12, d: .06, e: 1, f: 1 }
  const found = adjustFamily(Object.keys(p), p)
  for (const [id, value] of Object.entries(expected)) assert.ok(Math.abs(found![id] - value) < 1e-12, id)
  for (const [family, values] of [
    [['p', 'q'], { p: .01 }], [['p'], { p: .01, q: .03 }], [['p', 'q'], { p: .01, r: .03 }], [['p', 'p'], { p: .01, q: .03 }], [[], {}],
    [['p'], { p: NaN }], [['p'], { p: -.1 }], [['p'], { p: 1.1 }], [['toString'], {}],
  ] as [string[], Record<string, number>][]) assert.equal(adjustFamily(family, values), null, JSON.stringify([family, values]))
})

test('Holm takes only own numbers of exactly the family', () => {
  for (const odd of [null, undefined, '.01', '', true, false, [.01], new Date(0), 1n, Infinity, -Infinity, -Number.MIN_VALUE, 1 + Number.EPSILON]) {
    assert.equal(adjustFamily(['p', 'q'], { p: odd as never, q: .03 }), null, String(odd))
  }
  const inherited = Object.assign(Object.create({ p: .01 }), { q: .03 })
  assert.equal(adjustFamily(['p', 'q'], inherited), null)
  // The number of names is right here, but p is only inherited.
  assert.equal(adjustFamily(['p', 'q'], Object.assign(inherited, { r: .5 })), null)
  assert.equal(adjustFamily(['p'], Object.defineProperty({ p: .01 }, 'hidden', { value: .5 })), null)
  assert.equal(adjustFamily(['p'], { p: .01, [Symbol('q')]: .5 }), null)
  let reads = 0
  assert.deepEqual(adjustFamily(['p'], { get p() { return reads++ ? NaN : .5 } }), { p: .5 })
  for (const odd of [null, undefined, [], 'p']) assert.deepEqual([adjustFamily(['p'], odd as never), adjustFamily(odd as never, { p: .01 })], [null, null])
  assert.deepEqual(adjustFamily(['p', 'q'], { p: 0, q: 1 }), { p: 0, q: 1 })
})

test('the whole primary family is needed, named the same by the plan and the caller', async t => {
  const full = study({ crash: [share(1, 10), share(9, 10)], stall: [share(5, 10), share(5, 10)] }, 'newcombe and fisher')
  const check = (family: string[], spec: object = full.spec, snapshot: object = full.snapshot) => validateFrozenDesign(spec, snapshot, { design: request.design, family })
  assert.ok(typeof check(['stall', 'crash']) === 'object')
  for (const family of [[], ['crash'], ['crash', 'crash'], ['crash', 'other'], ['crash', 'stall', 'stall']]) assert.equal(check(family), 'invalid_input')
  assert.equal(check([], { ...full.spec, primary_metrics: [] }), 'invalid_input')
  assert.equal(check(['crash', 'other'], { ...full.spec, primary_metrics: ['crash', 'other'] }), 'invalid_input')
  assert.equal(check(['crash', 'crash'], { ...full.spec, primary_metrics: ['crash', 'crash'] }), 'invalid_input')
  // A comparison without its data, one that nobody planned, and one that is defined twice.
  const { crash } = full.snapshot.metrics
  assert.equal(check(['crash', 'stall'], full.spec, { ...full.snapshot, metrics: { crash } }), 'invalid_input')
  assert.equal(check(['crash', 'stall'], full.spec, { ...full.snapshot, metrics: { ...full.snapshot.metrics, extra: crash } }), 'invalid_input')
  assert.equal(check(['crash', 'stall'], { ...full.spec, metrics: [...full.spec.metrics, full.spec.metrics[0]] }), 'invalid_input')
  assert.equal(check(['crash'], { ...full.spec, primary_metrics: ['crash'], metrics: [full.spec.metrics[0], full.spec.metrics[0]] }), 'invalid_input')
  assert.equal(check(null as never), 'invalid_input')
  assert.equal(check(['crash', 'stall'], { ...full.spec, cutoff_ms: 1.5 }), 'invalid_input')
  // 1 of 10 against 9 of 10: Fisher gives 202/184756. It is doubled for the family of two.
  const joint = result(await run(t, full))
  assert.deepEqual(joint.adjustedP, { crash: 2 * 202 / 184_756, stall: 1 })
  assert.deepEqual(joint.warnings, [])
  // A metric outside the family keeps its interval and is not in the adjustment.
  const one = result(await run(t, study({ crash: [share(1, 10), share(9, 10)], stall: [share(5, 10), share(5, 10)] }, 'newcombe and fisher', ['crash'])))
  assert.deepEqual(one.adjustedP, { crash: 202 / 184_756 })
  assert.deepEqual(one.intervals, joint.intervals)
})

test('a group that finishes exactly half crosses at that time, also where decimals miss it', async t => {
  const crossing = async (list: Values) => result(await run(t, study({ load: [list, [1]] }))).estimates.load
  // Of six units, 5/6 * 4/5 * 3/4 is one half. V0 adds logarithms, gets 0.5000000000000001 and answers 4.
  assert.equal((await crossing([1, 2, 3, 4, 5, 6]))?.groups.A, 3)
  assert.equal((await crossing([1, 2, 3, 'cut', 'cut', 'cut']))?.groups.A, 3)
  assert.equal((await crossing([5, 1, 3, 3]))?.groups.A, 3)
  // Just above one half until the end: not reached, and no number for the difference.
  assert.deepEqual(await crossing([1, 2, 'cut', 'cut', 'cut']), { groups: { A: 'not reached', B: 1 }, difference: null })
  // A unit that is cut off at the time of a finish was still running at that time. 3/4 stays 3/4, then 1/2 of it is left.
  assert.equal((await crossing([2, 9, 'cut', 'cut']))?.groups.A, 9)
})

test('a unit cut off before the cutoff leaves the group at that time, and is never a finish', async t => {
  const input = study({ load: [[1, 2, 3, 4], [1]] })
  input.snapshot.metrics.load.rows[1].censored = true
  // 3/4 after 1, then two of two are open: 3/8 after 3.
  assert.deepEqual(result(await run(t, input)).estimates.load, { groups: { A: 3, B: 1 }, difference: -2 })
  assert.deepEqual(result(await run(t, input)).counts.load.A, { assigned: 4, finished: 3, censored: 1, missing: 0 })
})

test('a planned sample median is withheld after a timeout, and no other method takes its place', async t => {
  const cut = result(await run(t, study({ load: [[1, 2, 3], [2, 3, 'cut']] }, 'sample median')))
  assert.equal(cut.estimates.load, null)
  assert.ok(cut.warnings.includes('load: a unit was cut off, so there is no sample median'))
  assert.deepEqual(result(await run(t, study({ load: [[3, 1, 2], [4, 1, 3, 2]] }, 'sample median'))).estimates.load, { groups: { A: 2, B: 2.5 }, difference: .5 })
})

test('Newcombe and Fisher agree with independent values', async t => {
  // Intervals: Newcombe 1998, table II, and statsmodels 0.14.4. p-values: scipy 1.14.1. The last two are saved in V0.
  const cases = [
    { a: [48, 80], b: [56, 70], low: .0524, high: .3339, within: 5e-5 },
    { a: [20, 100], b: [10, 100], low: -.19947387007806955, high: -.00014902511855761913 },
    { a: [0, 20], b: [0, 10], low: -.1611251580528194, high: .27753279986288926, p: 1 },
    { a: [0, 10], b: [10, 10], low: .6075093504305241, high: 1 },
    { a: [1, 5], b: [1, 2], low: -.2870057867297165, high: .7372956502374324 },
    { a: [11, 14], b: [1, 10], p: .0027594561852200836 },
    { a: [1, 6], b: [8, 10], p: .034965034965034975 },
    { a: [3, 5], b: [0, 5], p: .16666666666666666 },
    { a: [0, 5], b: [5, 5], p: .007936507936507938 },
    { a: [10, 20], b: [10, 20], p: 1 },
  ]
  for (const { a, b, low, high, p, within = 1e-12 } of cases) {
    const found = result(await run(t, study({ crash: [share(a[0], a[1]), share(b[0], b[1])] }, 'newcombe and fisher'))), near = (x: number, y: number) => assert.ok(Math.abs(x - y) <= within, JSON.stringify([a, b, x, y]))
    assert.deepEqual(found.estimates.crash, { groups: { A: a[0] / a[1], B: b[0] / b[1] }, difference: b[0] / b[1] - a[0] / a[1] })
    if (low !== undefined) near(found.intervals.crash!.low, low)
    if (high !== undefined) near(found.intervals.crash!.high, high)
    if (p !== undefined) near(found.adjustedP!.crash, p)
  }
})

test('Fisher agrees with a count of every way to choose the failed units', async t => {
  let tables = 0
  for (const m of [1, 2, 4]) for (const n of [1, 3, 5]) for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) {
    const ways = Array(n + 1).fill(0)
    for (let set = 0; set < 2 ** (m + n); set++) {
      const chosen = [...set.toString(2).padStart(m + n, '0')].map(Number), sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
      if (sum(chosen) === i + j) ways[sum(chosen.slice(m))]++
    }
    const all = ways.reduce((a, b) => a + b, 0), extreme = ways.filter(way => way <= ways[j]).reduce((a, b) => a + b, 0)
    assert.equal(result(await run(t, study({ crash: [share(i, m), share(j, n)] }, 'newcombe and fisher'))).adjustedP!.crash, extreme / all)
    tables++
  }
  assert.equal(tables, 10 * 12)
})

test('a very small p-value keeps its digits, and one that no number can hold is withheld', async t => {
  const separated = async (n: number) => result(await run(t, study({ crash: [share(0, n), share(n, n)] }, 'newcombe and fisher')))
  // Two of C(2n, n) tables are this extreme. The expected value is a plain product, without large whole numbers.
  const expected = (n: number) => Array.from({ length: n }, (_, i) => (i + 1) / (n + i + 1)).reduce((a, b) => a * b, 2)
  // 510 is still a normal number, 515 is below the smallest normal one.
  for (const n of [20, 100, 510, 515]) {
    const p = (await separated(n)).adjustedP!.crash
    assert.ok(p > 0 && Math.abs(p / expected(n) - 1) < 1e-9, n + ': ' + p)
  }
  assert.ok(expected(510) > 2 ** -1022 && expected(515) < 2 ** -1022)
  const beyond = await separated(600)
  assert.equal(beyond.adjustedP, null)
  assert.ok(beyond.intervals.crash)
  assert.ok(beyond.warnings.includes('crash: the p-value is too small for a number'))
})

test('a large study has a p-value, and a small one has shares but no interval', async t => {
  const large = result(await run(t, study({ crash: [share(1000, 2000), share(1100, 2000)] }, 'newcombe and fisher')))
  // The normal approximation gives 0.0016. The exact value is close to it.
  assert.ok(large.adjustedP!.crash > .0015 && large.adjustedP!.crash < .0019, String(large.adjustedP!.crash))
  const few = study({ crash: [share(0, 3), share(3, 4)] }, 'newcombe and fisher')
  for (const [least, inferred] of [[3, true], [4, false]] as const) {
    const found = result(await run(t, { ...few, spec: { ...few.spec, min_samples: least } }))
    assert.deepEqual([found.estimates.crash?.difference, found.intervals.crash !== null, found.adjustedP !== null], [.75, inferred, inferred])
  }
})

test('an unknown method is unavailable, and a broken or unknown field is invalid', () => {
  const { spec, snapshot } = published(), [metric] = spec.metrics, rows: Row[] = snapshot.metrics.load.rows
  const withMetric = (change: object) => validateFrozenDesign({ ...spec, metrics: [{ ...metric, ...change }] }, snapshot, request)
  for (const change of [{ method: 'mean' }, { kind: 'count' }, { kind: 'toString' }, { method: 'newcombe and fisher' }]) assert.equal(withMetric(change), 'unavailable')
  for (const change of [{ unit: 's' }, { unit: '' }, { id: 7 }, { direction: 'better' }, { mde: .2 }, { method: null }]) assert.equal(withMetric(change), 'invalid_input')
  for (const change of [{ cutoff_ms: 0 }, { cutoff_ms: 1.5 }, { min_samples: 0 }, { min_samples: '3' }, { experiment_id: 'other' }, { alpha: .1 }, { metrics: {} }, { assignments: [] }]) {
    assert.equal(validateFrozenDesign({ ...spec, ...change }, snapshot, request), 'invalid_input', JSON.stringify(change))
  }
  for (const change of [{ groups: ['B', 'A'] }, { groups: ['A', 'C'] }, { groups: 'AB' }, { metrics: [] }, { note: 'x' }]) {
    assert.equal(validateFrozenDesign(spec, { ...snapshot, ...change }, request), 'invalid_input', JSON.stringify(change))
  }
  const withRow = (change: object, kind = 'duration') => validateFrozenDesign(spec, { ...snapshot, metrics: { load: { kind, rows: [{ ...rows[0], ...change }, ...rows.slice(1)] } } }, request)
  // After the cutoff of 5 ms a unit is cut off and has no finish.
  for (const change of [{ value: 5.1 }, { value: -1 }, { value: null }, { value: '2' }, { value: Infinity }, { value: NaN }, { censored: 0 }, { excluded: true }]) assert.equal(withRow(change), 'invalid_input', JSON.stringify(change))
  assert.equal(withRow({}, 'binary'), 'invalid_input')
  assert.ok(typeof withRow({ value: 5, censored: true }) === 'object')
  const crash = study({ crash: [[1], [0]] }, 'newcombe and fisher')
  for (const change of [{ value: 2 }, { value: .5 }, { value: true }, { censored: true }]) {
    const changed = { ...crash.snapshot, metrics: { crash: { kind: 'binary', rows: [{ ...crash.snapshot.metrics.crash.rows[0], ...change }, crash.snapshot.metrics.crash.rows[1]] } } }
    assert.equal(validateFrozenDesign(crash.spec, changed, { ...request, family: ['crash'] }), 'invalid_input', JSON.stringify(change))
  }
  // An empty place in a list is a lost name. every() alone would skip it.
  const hole = Object.assign(new Array(2), { 0: 'load' })
  assert.equal(validateFrozenDesign({ ...spec, primary_metrics: hole }, snapshot, { ...request, family: hole }), 'invalid_input')
  assert.equal(validateFrozenDesign({ ...spec, assignments: { ...spec.assignments, A: Object.assign(new Array(3), ['a1', 'a2']) } }, snapshot, request), 'invalid_input')
  assert.equal(adjustFamily(hole, { load: .01, undefined: .02 }), null)
  for (const odd of [null, [], 'spec', 7]) assert.deepEqual([validateFrozenDesign(odd, snapshot, request), validateFrozenDesign(spec, odd, request)], ['invalid_input', 'invalid_input'])
})

test('check: a changed date matches, a change of 0.0000001 or of an input does not, and nothing is written', async t => {
  const dir = folder(t, { 'spec.json': example[0], 'snapshot.json': example[1] }), ask = (check: boolean) => analyzeFrozen({ ...request, dir, check })
  assert.equal(await ask(true), 'invalid_input')
  const body = result(await ask(false)), save = (value: unknown) => writeFileSync(join(dir, 'result.json'), JSON.stringify(value))
  for (const generated_at of [undefined, '2026-01-01', '2026-01-02']) {
    save({ generated_at, ...body })
    assert.deepEqual(await ask(true), body)
  }
  const edited = structuredClone(body)
  edited.estimates.load!.difference = -.9999999
  save(edited)
  const before = readFileSync(join(dir, 'result.json'), 'utf8')
  assert.equal(await ask(true), 'mismatch')
  assert.equal(readFileSync(join(dir, 'result.json'), 'utf8'), before)
  for (const other of [{ ...body, extra: 1 }, { ...body, intervals: { load: 0 } }, {}]) { save(other); assert.equal(await ask(true), 'mismatch') }
  save([body])
  assert.equal(await ask(true), 'invalid_input')
  // The same numbers from a file with one more space are another input.
  save(body)
  writeFileSync(join(dir, 'spec.json'), example[0] + ' ')
  assert.equal(await ask(true), 'mismatch')
  writeFileSync(join(dir, 'spec.json'), example[0])
  assert.deepEqual(await ask(true), body)
})

test('an exclusion in the annotations is hashed and drops nobody', async t => {
  const files = { 'spec.json': example[0], 'snapshot.json': example[1] }, plain = result(await analyzeFrozen({ ...request, dir: folder(t, files), check: false }))
  const noted = result(await analyzeFrozen({ ...request, dir: folder(t, { ...files, 'annotations.json': { exclusions: [{ unit_id: 'a2', reason: 'slow' }] } }), check: false }))
  assert.deepEqual([noted.counts, noted.estimates], [plain.counts, plain.estimates])
  assert.match(noted.inputHashes['annotations.json'], /^sha256:[0-9a-f]{64}$/)
  assert.deepEqual(noted.warnings, [...plain.warnings, 'annotations.json changes no number'])
  assert.equal(await analyzeFrozen({ ...request, dir: folder(t, { ...files, 'annotations.json': '{' }), check: false }), 'invalid_input')
})

test('missing or broken files are invalid, and a file that cannot be read is unavailable', async t => {
  const files: Record<string, unknown> = { 'spec.json': example[0], 'snapshot.json': example[1] }, ask = (dir: string) => analyzeFrozen({ ...request, dir, check: false })
  for (const name of Object.keys(files)) {
    const { [name]: _, ...rest } = files
    assert.equal(await ask(folder(t, rest)), 'invalid_input')
    assert.equal(await ask(folder(t, { ...files, [name]: example[0].slice(0, 40) })), 'invalid_input')
    const dir = folder(t, files)
    writeFileSync(join(dir, name), Buffer.concat([Buffer.from([0xff]), Buffer.from(String(files[name]))]))
    assert.equal(await ask(dir), 'invalid_input')
  }
  // A byte that is no text inside a name could make two different names equal.
  const odd = folder(t, files)
  for (const name of Object.keys(files)) writeFileSync(join(odd, name), Buffer.from(String(files[name]).replace('load-v1', 'load-ÿ'), 'latin1'))
  assert.equal(await ask(odd), 'invalid_input')
  const whole = folder(t, files)
  assert.equal(await ask(join(whole, 'none')), 'invalid_input')
  assert.equal(await ask(join(whole, 'spec.json')), 'invalid_input')
  for (const input of [{ dir: 7 }, { family: 'load' }]) assert.equal(await analyzeFrozen({ ...request, dir: whole, check: false, ...input } as never), 'invalid_input')
  // The administrator can read every file, so this part needs an ordinary user.
  if (process.getuid?.() === 0) return
  chmodSync(join(whole, 'snapshot.json'), 0)
  assert.equal(await ask(whole), 'unavailable')
})
