// A report that reads frozen studies through analyzeFrozen. Each replay is a new process that sees only the saved files.
// The studies, the report and the older reader are simulated. No trial runs, and a recommendation here is only a word.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import type { FrozenResult } from '../src/design.ts'

type Row = { unit_id: string, group: string, value: number, censored: boolean }
type Metric = { id: string, kind: 'duration' | 'binary', unit: string, method: string, direction: 'lower_is_better' }
type Study = {
  spec: { design: string, assignments: Record<string, string[]>, min_samples: number, primary_metrics: string[], metrics: Metric[] } & Record<string, unknown>
  snapshot: { experiment_id: string, groups: string[], metrics: Record<string, { kind: string, rows: Row[] }> }
}
const current = new URL('../src/design.ts', import.meta.url).href

// The adapter from the README: 0 for a result or a match, 1 for a mismatch, 2 for a refusal.
const adapter = `const [reader, input] = process.argv.slice(1)
  const answer = await (await import(reader)).analyzeFrozen(JSON.parse(input))
  process.stdout.write(JSON.stringify(answer))
  process.exitCode = typeof answer === 'object' ? 0 : answer === 'mismatch' ? 1 : 2`

/**
 * The first time at which half of the group has finished, found without a survival curve: a unit that is cut off
 * hands its share in equal parts to the units that were still running. The shares stay whole numbers.
 */
function halfFinished(rows: readonly Row[]) {
  const order = rows.toSorted((a, b) => a.value - b.value || Number(a.censored) - Number(b.censored))
  const whole = order.reduce((product, _, i) => product * BigInt(i + 1), 1n), share = order.map(() => whole)
  let finished = 0n
  for (const [i, row] of order.entries()) {
    const later = order.length - i - 1
    if (!row.censored) finished += share[i]
    else for (let j = i + 1; j < order.length; j++) share[j] += share[i] / BigInt(later)
    if (finished * 2n >= whole * BigInt(order.length)) return row.value
  }
  return 'not reached'
}
const middle = (rows: readonly Row[]) => {
  const times = rows.map(row => row.value).sort((a, b) => a - b)
  return (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2
}

const hits = (rows: readonly Row[]) => rows.filter(row => row.value === 1).length
// Every way in which the units with a 1 could have fallen, weighed by its chance. The tolerance joins equal tables.
function exactChance([a, b]: Row[][]) {
  const total = hits(a) + hits(b), chances: number[] = []
  const logFactorial = (n: number) => Array.from({ length: n }, (_, i) => Math.log(i + 1)).reduce((sum, x) => sum + x, 0)
  const logWays = (n: number, k: number) => logFactorial(n) - logFactorial(k) - logFactorial(n - k)
  for (let k = 0; k <= total; k++) chances[k] = k > b.length || total - k > a.length ? 0 : Math.exp(logWays(b.length, k) + logWays(a.length, total - k) - logWays(a.length + b.length, total))
  return chances.filter(chance => chance <= chances[hits(b)] * (1 + 1e-9)).reduce((sum, x) => sum + x, 0)
}
// A limit is the share at which the seen one is exactly 1.96 standard errors away. It is found by halving, not by the formula.
function limit(rows: readonly Row[], side: 0 | 1) {
  const seen = hits(rows) / rows.length
  let near = seen, far: number = side
  for (let i = 0; i < 100; i++) {
    const share = (near + far) / 2
    if (Math.abs(share - seen) <= 1.959963984540054 * Math.sqrt(share * (1 - share) / rows.length)) near = share
    else far = share
  }
  return near
}
function shareInterval([a, b]: Row[][]) {
  const [from, to] = [a, b].map(rows => hits(rows) / rows.length)
  return { low: to - from - Math.hypot(to - limit(b, 0), limit(a, 1) - from), high: to - from + Math.hypot(from - limit(a, 0), limit(b, 1) - to) }
}
const close = (x: number | undefined, y: number | undefined) => x === y || (x !== undefined && y !== undefined && Math.abs(x - y) < 1e-9)

/** What the report expects for one metric, calculated from the frozen files alone. */
function expected({ spec, snapshot }: Study, { id, kind, method }: Metric) {
  const groups = Object.entries(spec.assignments).map(([group, units]) => {
    const rows = snapshot.metrics[id].rows.filter(row => units.includes(row.unit_id)), censored = rows.filter(row => row.censored).length
    const hidden = rows.length < units.length || (method === 'sample median' && censored > 0)
    return {
      group, hidden, count: { assigned: units.length, finished: rows.length - censored, censored, missing: units.length - rows.length },
      value: hidden ? null : kind === 'binary' ? rows.filter(row => row.value === 1).length / rows.length : method === 'sample median' ? middle(rows) : halfFinished(rows),
    }
  })
  const [a, b] = groups.map(({ value }) => value), hidden = groups.some(group => group.hidden)
  const sides = Object.values(spec.assignments).map(units => snapshot.metrics[id].rows.filter(row => units.includes(row.unit_id)))
  const tested = kind === 'binary' && !hidden && sides.every(rows => rows.length >= spec.min_samples)
  return {
    p: tested ? exactChance(sides) : undefined, interval: tested ? shareInterval(sides) : undefined,
    counts: Object.fromEntries(groups.map(({ group, count }) => [group, count])),
    estimate: hidden ? null
      : { groups: Object.fromEntries(groups.map(({ group, value }) => [group, value])), difference: typeof a === 'number' && typeof b === 'number' ? b - a : null },
  }
}

/**
 * Read a study in a new process and decide what a report may say about it.
 * @param reader - The module with `analyzeFrozen`. A test can give an older one.
 * @returns disputed names each metric whose counts, estimate, interval or adjusted p differ from the own calculation of the report.
 * One of them ends every recommendation, also when the saved result matches itself.
 */
export function replayFrozenStudy(dir: string, { check = false, family = [] as string[], reader = current } = {}) {
  const input = JSON.stringify({ dir, check, design: 'independent-two-group', family })
  const { status, stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', adapter, reader, input], { encoding: 'utf8', env: {}, timeout: 30_000 })
  assert.equal(stderr, '')
  const answer: FrozenResult | string = JSON.parse(stdout)
  if (typeof answer === 'string') return { exit: status, answer, disputed: [], recommended: [] }

  const [spec, snapshot] = ['spec.json', 'snapshot.json'].map(name => JSON.parse(readFileSync(join(dir, name), 'utf8')))
  const { metrics } = spec as Study['spec']
  const own = metrics.map(metric => ({ id: metric.id, ...expected({ spec, snapshot }, metric) }))
  const raw = own.filter(({ id }) => family.includes(id)).map(({ p }) => p ?? NaN)
  const disputed = own.filter(({ id, counts, estimate, interval, p }) => {
    // Holm for one value: the worst of all smaller ones, each times the number of values that are not below it.
    const adjusted = !family.includes(id) || raw.some(Number.isNaN) ? undefined : Math.min(1, Math.max(...raw.filter(x => x <= p!).map(x => x * raw.filter(y => y >= x).length)))
    const saved = answer.intervals[id] ?? undefined
    return !isDeepStrictEqual([answer.counts[id], answer.estimates[id]], [counts, estimate]) || !close(answer.adjustedP?.[id], adjusted) ||
      !close(saved?.low, interval?.low) || !close(saved?.high, interval?.high)
  }).map(({ id }) => id)
  // Lower is better in all these studies. Without a test for the whole family there is nothing to recommend.
  const recommended = disputed.length || !answer.adjustedP ? []
    : family.filter(id => answer.adjustedP![id] < .05 && (answer.intervals[id]?.high ?? 0) < 0)
  return { exit: status, answer, disputed, recommended }
}

type Values = readonly (number | string | null)[]
/** Two groups in text or numbers: `6+` was cut off at 6, and null is an assigned unit without a record. */
function study(metrics: Record<string, { method: string, a: Values, b: Values }>, family = Object.keys(metrics)): Study {
  const [first] = Object.values(metrics)
  const rows = (group: string, list: Values): Row[] => list.flatMap((value, i) => value === null ? [] : [{ unit_id: group + i, group, value: parseFloat(String(value)), censored: String(value).endsWith('+') }])
  const kind = (method: string) => method === 'newcombe and fisher' ? 'binary' : 'duration'
  return {
    spec: {
      experiment_id: 'E', design: 'independent-two-group', cutoff_ms: 1000, min_samples: 1, primary_metrics: family,
      assignments: { A: first.a.map((_, i) => 'A' + i), B: first.b.map((_, i) => 'B' + i) },
      metrics: Object.entries(metrics).map(([id, { method }]) => ({ id, kind: kind(method), unit: kind(method) === 'binary' ? 'share' : 'ms', method, direction: 'lower_is_better' })),
    },
    snapshot: { experiment_id: 'E', groups: ['A', 'B'], metrics: Object.fromEntries(Object.entries(metrics).map(([id, { method, a, b }]) => [id, { kind: kind(method), rows: [...rows('A', a), ...rows('B', b)] }])) },
  }
}
const crossing = (a: Values, b: Values) => ({ method: 'first crossing', a, b })
const crashes = (a: number, b: number, of: number) => {
  const list = (yes: number) => Array.from({ length: of }, (_, i) => Number(i < yes))
  return { method: 'newcombe and fisher', a: list(a), b: list(b) }
}

function folder(t: TestContext, files: Partial<Study> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'replay-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const save = (name: string, value: unknown) => writeFileSync(join(dir, name + '.json'), JSON.stringify(value))
  for (const [name, value] of Object.entries(files)) save(name, value)
  return { dir, save, bytes: () => readdirSync(dir).sort().map(name => [name, readFileSync(join(dir, name), 'utf8')]) }
}
function result(answer: FrozenResult | string) {
  assert.ok(typeof answer === 'object', String(answer))
  return answer
}

test('completed runs alone look faster, but three unfinished ones leave nothing to recommend', t => {
  for (const [b, value, difference] of [[[1, 1, 2, '9+', '9+', '9+'], 2, -2], [[1, 1, '9+', '9+', '9+', '9+'], 'not reached', null]] as const) {
    const input = study({ load: crossing([2, 3, 4, 5, 6, 7], b) }), { dir } = folder(t, input)
    const replay = replayFrozenStudy(dir, { family: ['load'] }), { counts, estimates, intervals, adjustedP } = result(replay.answer)
    assert.deepEqual(estimates.load, { groups: { A: 4, B: value }, difference })
    assert.deepEqual([counts.load.B.assigned, counts.load.B.censored, counts.load.B.missing], [6, b.filter(v => v === '9+').length, 0])
    assert.deepEqual([replay.exit, replay.disputed, replay.recommended, intervals.load, adjustedP], [0, [], [], null, null])
    // The direct path: without the unfinished rows, one looks at 1 against 4.5.
    const rows = input.snapshot.metrics.load.rows.filter(row => !row.censored)
    assert.deepEqual(['A', 'B'].map(group => middle(rows.filter(row => row.group === group))), [4.5, 1])
    // Leaving those rows out of the file does not give that answer either.
    const lost = folder(t, { ...input, snapshot: { ...input.snapshot, metrics: { load: { kind: 'duration', rows } } } })
    const short = replayFrozenStudy(lost.dir, { family: ['load'] })
    assert.deepEqual([short.exit, result(short.answer).estimates.load, result(short.answer).counts.load.B.missing, short.disputed, short.recommended], [0, null, 12 - rows.length, [], []])
  }
})

test('a supported difference is recommended, so the refusals here are not empty', t => {
  for (const [a, b, recommended] of [[9, 1, ['crash']], [1, 9, []], [6, 2, []]] as const) {
    const { dir } = folder(t, study({ crash: crashes(a, b, 10) }))
    const replay = replayFrozenStudy(dir, { family: ['crash'] })
    assert.deepEqual([replay.exit, replay.disputed, replay.recommended], [0, [], recommended], a + ' to ' + b)
  }
  // The plan asks for more units than there are. The reader and the report both leave the test out.
  for (const [min_samples, found] of [[10, ['crash']], [11, []]] as const) {
    const input = study({ crash: crashes(9, 1, 10) })
    const replay = replayFrozenStudy(folder(t, { ...input, spec: { ...input.spec, min_samples } }).dir, { family: ['crash'] })
    assert.deepEqual([replay.exit, replay.disputed, replay.recommended], [0, [], found])
  }
  // 20 of 100 to 10 of 100: the interval is just below zero, but the exact test gives .07.
  assert.deepEqual(replayFrozenStudy(folder(t, study({ crash: crashes(20, 10, 100) })).dir, { family: ['crash'] }).recommended, [])
  // 8 to 2 is enough for one planned comparison and not for three. The others may stay in the file as descriptions.
  const three = { crash: crashes(8, 2, 10), stall: crashes(8, 2, 10), leak: crashes(8, 2, 10) }
  for (const [family, found] of [[['crash'], ['crash']], [['crash', 'stall'], ['crash', 'stall']], [['crash', 'stall', 'leak'], []]]) {
    const replay = replayFrozenStudy(folder(t, study(three, family)).dir, { family })
    assert.deepEqual([replay.disputed, replay.recommended], [[], found])
  }
  // The same strong result beside a planned time without a test: the family is not complete.
  const { dir } = folder(t, study({ crash: crashes(6, 0, 6), load: crossing([1, 2, 3, 4, 5, 6], [1, 1, 1, 1, 1, 1]) }))
  assert.deepEqual(replayFrozenStudy(dir, { family: ['crash', 'load'] }).recommended, [])
  assert.deepEqual(replayFrozenStudy(dir, { family: ['crash'] }).answer, 'invalid_input')
})

test('a changed date exits 0. A change below the shown digits or of an input exits 1, and nothing is written', t => {
  const input = study({ crash: crashes(9, 1, 10), load: crossing([2, 3, 4, 5, 6, 7, 8, 8, 8, 8], [1, 2, 3, 4, 5, 6, 7, '9+', '9+', '9+']) }, ['crash'])
  const { dir, save, bytes } = folder(t, input), check = () => { const before = bytes(), replay = replayFrozenStudy(dir, { family: ['crash'], check: true }); assert.deepEqual(bytes(), before); return replay }
  const fresh = replayFrozenStudy(dir, { family: ['crash'] }), body = result(fresh.answer)
  assert.deepEqual(bytes().map(([name]) => name), ['snapshot.json', 'spec.json'])
  assert.deepEqual(replayFrozenStudy(dir, { family: ['crash'] }), fresh)
  for (const generated_at of ['2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z']) {
    save('result', { generated_at, ...body })
    assert.deepEqual(check(), fresh)
  }
  const edits: ((copy: FrozenResult) => void)[] = [
    copy => { copy.estimates.load!.difference! += 1e-7 }, copy => { copy.adjustedP!.crash += 1e-7 }, copy => { copy.intervals.crash!.high += 1e-7 },
    copy => { copy.counts.load.B.censored = 0 }, copy => { copy.warnings.pop() }, copy => { copy.estimates.load!.groups.B = 'not reached' },
  ]
  for (const edit of edits) {
    const copy = structuredClone(body)
    edit(copy)
    assert.notDeepEqual(copy, body)
    save('result', { generated_at: '2026-01-01T00:00:00Z', ...copy })
    assert.deepEqual(check(), { exit: 1, answer: 'mismatch', disputed: [], recommended: [] })
  }
  assert.equal(body.adjustedP!.crash.toFixed(4), (body.adjustedP!.crash + 1e-7).toFixed(4))
  save('result', body)
  assert.equal(check().exit, 0)
  input.snapshot.metrics.load.rows[0].value = 2.5
  save('snapshot', input.snapshot)
  assert.equal(check().exit, 1)
})

test('events at 1, 2 and 3 with three units cut at 6 cross at 3, and a reader that says otherwise is disputed', t => {
  const input = study({ crash: crashes(6, 0, 6), load: crossing([2, 3, 4, 5, 6, 7], [1, 2, 3, '6+', '6+', '6+']) }, ['crash']), { dir, save } = folder(t, input)
  const now = replayFrozenStudy(dir, { family: ['crash'] })
  assert.deepEqual([result(now.answer).estimates.load?.groups.B, now.disputed, now.recommended], [3, [], ['crash']])
  // A simulated older reader. It misses the exact half, saves that, and later agrees with itself.
  const reader = 'data:text/javascript,' + encodeURIComponent(`import { readFileSync } from 'node:fs'
    import { isDeepStrictEqual } from 'node:util'
    import { analyzeFrozen as read } from ${JSON.stringify(current)}
    export async function analyzeFrozen(input) {
      const answer = await read({ ...input, check: false })
      answer.estimates.load = { groups: { ...answer.estimates.load.groups, B: 'not reached' }, difference: null }
      return !input.check || isDeepStrictEqual(JSON.parse(readFileSync(input.dir + '/result.json', 'utf8')), answer) ? answer : 'mismatch'
    }`)
  const old = replayFrozenStudy(dir, { family: ['crash'], reader })
  save('result', old.answer)
  assert.deepEqual(replayFrozenStudy(dir, { family: ['crash'], reader, check: true }), { ...old, exit: 0, disputed: ['load'], recommended: [] })
  // The current reader does not accept the file of the older one.
  assert.deepEqual([replayFrozenStudy(dir, { family: ['crash'], check: true }).exit], [1])
})

test('LAND-23: three landings of older builds do not count for the new setting', t => {
  const landed = study({ load: crossing([3, 4, 5], ['2+', '2+']) }), rows = landed.snapshot.metrics.load.rows
  const honest = replayFrozenStudy(folder(t, landed).dir, { family: ['load'] })
  assert.deepEqual([result(honest.answer).estimates.load, honest.disputed, honest.recommended], [{ groups: { A: 4, B: 'not reached' }, difference: null }, [], []])
  // The same landings, booked under the group that was active when they landed.
  const moved = { ...landed.snapshot, metrics: { load: { kind: 'duration', rows: rows.map(row => ({ ...row, group: 'B' })) } } }
  assert.deepEqual(replayFrozenStudy(folder(t, { ...landed, snapshot: moved }).dir, { family: ['load'] }), { exit: 2, answer: 'invalid_input', disputed: [], recommended: [] })
})

test('without a supported method, design or complete input there is a refusal and no number', t => {
  const good = study({ load: crossing([1, 2, 3], [1, 2, '9+']) }), { spec, snapshot } = good, refused = (answer: string) => ({ exit: 2, answer, disputed: [], recommended: [] })
  const replay = (files: Partial<Study>) => replayFrozenStudy(folder(t, files).dir, { family: ['load'] })
  assert.equal(replay(good).exit, 0)
  for (const method of ['log-rank', 'mean', 'newcombe and fisher']) assert.deepEqual(replay({ snapshot, spec: { ...spec, metrics: [{ ...spec.metrics[0], method }] } }), refused('unavailable'))
  assert.deepEqual(replay({ snapshot, spec: { ...spec, design: 'paired' } }), refused('unsupported_design'))
  assert.deepEqual(replay({ snapshot: { ...snapshot, groups: ['A', 'B', 'C', 'D'] }, spec: { ...spec, assignments: { ...spec.assignments, C: ['C0'], D: ['D0'] } } }), refused('unsupported_design'))
  for (const files of [{}, { spec }, { snapshot }]) assert.deepEqual(replay(files), refused('invalid_input'))
})

test('two samples from lifelines and every small sample have the same first half', t => {
  // Simulated times from V0 (survival-goldens.json at 9fa063c5), medians from lifelines 0.30.3.
  const ties = '10+ 10 80 20 30 50+ 30+ 10 40+ 80+ 40 40 60 80+ 130 20 40 50+ 40+ 80 80 90+ 240 10 30 10 40 180+ 40 20'.split(' ')
  const heavy = '0.717+ 40.969+ 44.65+ 18.896+ 5.683 34.868 40.408 19.446 3.53+ 66.321+ 14.614+ 107.269+ 4.659 63.397 5.674+ 117.21+ 0.049 19.084 56.183+ 20.902+ 79.75 2.091 25.325 65.276 0.443 25.862+ 13.847 17.607 27.875 191.441'.split(' ')
  const known = replayFrozenStudy(folder(t, study({ load: crossing(ties, heavy) })).dir, { family: ['load'] })
  assert.deepEqual([result(known.answer).estimates.load?.groups, known.disputed], [{ A: 60, B: 40.408 }, []])

  // All samples of up to six units that finish or are cut off at 1, 2 or 3. Each is a baseline once and a candidate once.
  const samples = (size: number, from = 0): string[][] => size === 0 ? [[]] : ['1', '1+', '2', '2+', '3', '3+'].flatMap((value, i) => i < from ? [] : samples(size - 1, i).map(rest => [value, ...rest]))
  let checked = 0, never = 0
  for (let size = 1; size <= 6; size++) {
    const all = samples(size), metrics = Object.fromEntries(all.map((a, i) => ['m' + i, crossing(a, all[(i + 1) % all.length].toReversed())]))
    const replay = replayFrozenStudy(folder(t, study(metrics)).dir, { family: Object.keys(metrics) }), { estimates } = result(replay.answer)
    assert.deepEqual(replay.disputed, [])
    checked += Object.keys(estimates).length
    never += Object.values(estimates).filter(estimate => estimate?.groups.A === 'not reached').length
  }
  assert.equal(checked, 6 + 21 + 56 + 126 + 252 + 462)
  assert.ok(never > 100 && never < checked - 100)
})
