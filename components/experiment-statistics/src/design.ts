import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

type Metric = {
  id: string, unit: string, direction: 'lower_is_better' | 'higher_is_better'
} & ({ kind: 'duration', method: 'sample median' | 'first crossing' } | { kind: 'binary', method: 'newcombe and fisher' })
type Row = { value: number, censored: boolean }
type Side = { name: string, rows: Row[], missing: number }
type Planned = { metric: Metric, baseline: Side, candidate: Side }
/** A comparison that was planned before the results, with every assigned unit found or counted as missing. */
export type FrozenDesign = { planned: Planned[], family: string[], minSamples: number }
/** The caller names the design and the whole primary family again, so that a changed plan is noticed. */
export type FrozenRequest = Readonly<{ design: 'independent-two-group', family: readonly string[] }>
/** `unavailable`: a planned method is not supported here, or a file could not be read. */
export type Refusal = 'unsupported_design' | 'invalid_input' | 'unavailable'

/** How many units of one group were assigned, and what became of each of them. */
export type Count = { assigned: number, finished: number, censored: number, missing: number }
/** A median that was not reached is never a number. null means that nothing can be said. */
export type Estimate = { groups: Record<string, number | 'not reached'>, difference: number | null }
/** All numbers of one frozen study. It holds no verdict and no permission. Differences are candidate minus baseline. */
export type FrozenResult = {
  counts: Record<string, Record<string, Count>>
  estimates: Record<string, Estimate | null>
  /** 95 percent, for a difference between proportions. null when it is withheld. */
  intervals: Record<string, { low: number, high: number } | null>
  /** Holm over the whole primary family, or null for all of it. */
  adjustedP: Record<string, number> | null
  warnings: string[]
  inputHashes: Record<string, string>
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
// A copy, because every() and flatMap() skip an empty place in a list.
const unique = (names: readonly unknown[]) => [...names].every(text) && new Set(names).size === names.length

// An unknown field can be a choice that changes the analysis, so it is not skipped.
function record(value: unknown, fields?: readonly string[]): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return !fields || Object.keys(value).every(key => fields.includes(key))
}

const specFields = ['experiment_id', 'design', 'assignments', 'cutoff_ms', 'min_samples', 'primary_metrics', 'metrics']
const methods: Record<string, readonly unknown[]> = { duration: ['sample median', 'first crossing'], binary: ['newcombe and fisher'] }

function readMetric(value: unknown): Metric | Refusal {
  if (!record(value, ['id', 'kind', 'unit', 'method', 'direction']) || ![value.id, value.kind, value.unit, value.method].every(text) ||
      (value.direction !== 'lower_is_better' && value.direction !== 'higher_is_better')) return 'invalid_input'
  if (!Object.hasOwn(methods, String(value.kind)) || !methods[String(value.kind)].includes(value.method)) return 'unavailable'
  // The cutoff is in milliseconds. Another unit would be compared with the wrong number.
  return value.kind === 'duration' && value.unit !== 'ms' ? 'invalid_input' : value as Metric
}

function readRows(value: unknown, metric: Metric, assignments: [string, string[]][], cutoff: number): Planned | Refusal {
  if (!record(value, ['kind', 'rows']) || value.kind !== metric.kind || !Array.isArray(value.rows)) return 'invalid_input'
  const seen = new Map<unknown, Row & { group: unknown }>()
  for (const row of value.rows as unknown[]) {
    if (record(row) && 'pair_id' in row) return 'unsupported_design'
    if (!record(row, ['unit_id', 'group', 'value', 'censored']) || seen.has(row.unit_id)) return 'invalid_input'
    const { group, value: at, censored } = row
    if (!assignments.some(([name, units]) => name === group && units.includes(row.unit_id as string)) || typeof censored !== 'boolean' ||
        typeof at !== 'number' || (metric.kind === 'binary' ? censored || (at !== 0 && at !== 1) : !(at >= 0 && at <= cutoff))) return 'invalid_input'
    seen.set(row.unit_id, { group, value: at, censored })
  }
  const [baseline, candidate] = assignments.map(([name, units]) => {
    const rows = units.flatMap(unit => seen.get(unit) ?? [])
    return { name, rows, missing: units.length - rows.length }
  })
  return { metric, baseline, candidate }
}

/**
 * Check a frozen study against its own plan before anything is calculated.
 * @param spec - The parsed `spec.json`, written before the results. The first assigned group is the baseline.
 * @param snapshot - The parsed `snapshot.json`.
 * @returns The planned comparisons, also when a unit has no row: it is counted as missing and never dropped.
 * A repeated or unknown unit, another family, an unknown field or a group name that is a whole number is `invalid_input`.
 */
export function validateFrozenDesign(spec: unknown, snapshot: unknown, request: FrozenRequest): FrozenDesign | Refusal {
  if (!record(spec) || !record(snapshot) || !record(request) || !Array.isArray(request.family)) return 'invalid_input'
  if (request.design !== 'independent-two-group' || spec.design !== request.design || 'pairs' in spec) return 'unsupported_design'
  if (!record(spec, specFields) || !record(snapshot, ['experiment_id', 'groups', 'metrics']) || !record(spec.assignments) ||
      !record(snapshot.metrics) || !Array.isArray(snapshot.groups) || !Array.isArray(spec.metrics) || !Array.isArray(spec.primary_metrics)) return 'invalid_input'
  const names = Object.keys(spec.assignments), family: unknown[] = spec.primary_metrics
  if (names.length !== 2 || snapshot.groups.length !== 2) return 'unsupported_design'
  if (!text(spec.experiment_id) || spec.experiment_id !== snapshot.experiment_id || !count(spec.cutoff_ms) || !count(spec.min_samples) ||
      !isDeepStrictEqual(names, snapshot.groups) || !names.every(text)) return 'invalid_input'
  // JavaScript sorts such names by number, so the baseline that the plan named first would be lost.
  if (names.some(name => /^\d+$/.test(name))) return 'invalid_input'

  const assignments = Object.entries(spec.assignments) as [string, string[]][]
  if (!assignments.every(([, units]) => Array.isArray(units) && units.length > 0) || !unique(assignments.flatMap(([, units]) => [...units]))) return 'invalid_input'
  if (!family.length || !unique(family) || family.length !== request.family.length || !family.every(id => request.family.includes(id as string))) return 'invalid_input'

  const planned: Planned[] = []
  for (const value of spec.metrics as unknown[]) {
    const metric = readMetric(value)
    if (typeof metric === 'string') return metric
    const rows = readRows(Object.hasOwn(snapshot.metrics, metric.id) ? snapshot.metrics[metric.id] : null, metric, assignments, spec.cutoff_ms)
    if (typeof rows === 'string') return rows
    planned.push(rows)
  }
  const ids = planned.map(({ metric }) => metric.id)
  if (!unique(ids) || !family.every(id => ids.includes(id as string)) || Object.keys(snapshot.metrics).length !== ids.length) return 'invalid_input'
  return { planned, family: family as string[], minSamples: spec.min_samples }
}

// The first time at which at most half of the group is unfinished. Exact fractions, because decimals can miss one half.
function firstCrossing(rows: readonly Row[]): number | 'not reached' {
  let left = 1n, all = 1n
  for (const at of [...new Set(rows.map(row => row.value))].sort((a, b) => a - b)) {
    const open = rows.filter(row => row.value >= at).length, finished = rows.filter(row => row.value === at && !row.censored).length
    left *= BigInt(open - finished)
    all *= BigInt(open)
    if (left * 2n <= all) return at
  }
  return 'not reached'
}

function sampleMedian(rows: readonly Row[]) {
  const times = rows.map(row => row.value).sort((a, b) => a - b), middle = times.length >> 1
  return times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2
}

const hits = (rows: readonly Row[]) => rows.filter(row => row.value === 1).length

function estimate({ metric, baseline, candidate }: Planned): Estimate {
  const [a, b] = [baseline, candidate].map(({ rows }) => metric.kind === 'binary' ? hits(rows) / rows.length
    : metric.method === 'sample median' ? sampleMedian(rows) : firstCrossing(rows))
  return {
    groups: Object.fromEntries([[baseline.name, a], [candidate.name, b]]),
    difference: typeof a === 'number' && typeof b === 'number' ? b - a : null,
  }
}

// Wilson's score interval for one proportion, at 95 percent.
function wilson(k: number, n: number) {
  const z = 1.959963984540054, p = k / n, scale = 1 + z * z / n
  const middle = (p + z * z / (2 * n)) / scale, reach = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / scale
  return { p, low: middle - reach, high: middle + reach }
}

// Newcombe 1998, method 10: two independent proportions, without a continuity correction.
function newcombe(a: Side, b: Side) {
  const from = wilson(hits(a.rows), a.rows.length), to = wilson(hits(b.rows), b.rows.length), difference = to.p - from.p
  return {
    low: difference - Math.hypot(to.p - to.low, from.high - from.p),
    high: difference + Math.hypot(from.p - from.low, to.high - to.p),
  }
}

function choose(n: number, k: number) {
  let ways = 1n
  for (let i = 1; i <= k; i++) ways = ways * BigInt(n - k + i) / BigInt(i)
  return ways
}

// Fisher's exact test, two-sided: every table with the same totals that is at most as likely as this one.
// The answer is never really 0. Here 0 means that the value is too small for a number.
function fisher(a: Side, b: Side) {
  const [m, n, seen] = [a.rows.length, b.rows.length, hits(b.rows)], total = hits(a.rows) + seen
  const observed = choose(n, seen) * choose(m, total - seen)
  let x = Math.max(0, total - m), ways = choose(n, x) * choose(m, total - x), all = 0n, extreme = 0n
  for (; x <= n; x++) {
    all += ways
    if (ways <= observed) extreme += ways
    ways = ways * BigInt(n - x) * BigInt(total - x) / (BigInt(x + 1) * BigInt(m - total + x + 1))
  }
  // Counts of this size do not fit into a decimal, but their ratio can. Keep 128 digits of it, and move the point last.
  const smaller = all.toString(2).length - extreme.toString(2).length
  return Number((extreme << BigInt(smaller + 128)) / all) * 2 ** -128 * 2 ** -smaller
}

/**
 * Holm's adjustment for the planned family.
 * @param family - Every comparison that was planned, once.
 * @param p - One own number from 0 to 1 for each name, and nothing else.
 * @returns null when a p-value is missing, extra or impossible. There is no adjustment for a part of the family.
 */
export function adjustFamily(family: readonly string[], p: Readonly<Record<string, number>>): Record<string, number> | null {
  if (!Array.isArray(family) || !family.length || !unique(family) || !record(p) || Reflect.ownKeys(p).length !== family.length) return null
  const raw = family.map(id => ({ id, value: Object.hasOwn(p, id) ? p[id] : null }))
  if (!raw.every(({ value }) => typeof value === 'number' && value >= 0 && value <= 1)) return null
  let least = 0
  const adjusted = (raw as { id: string, value: number }[]).sort((a, b) => a.value - b.value)
    .map(({ id, value }, rank) => [id, least = Math.max(least, Math.min(1, (family.length - rank) * value))])
  return Object.fromEntries(adjusted)
}

function calculate({ planned, family, minSamples }: FrozenDesign): Omit<FrozenResult, 'inputHashes'> {
  const counts: [string, Record<string, Count>][] = [], estimates: [string, Estimate | null][] = [], warnings: string[] = []
  const intervals: [string, FrozenResult['intervals'][string]][] = [], p: [string, number][] = []
  for (const plan of planned) {
    const { metric: { id, kind, method }, baseline, candidate } = plan, sides = [baseline, candidate]
    counts.push([id, Object.fromEntries(sides.map(({ name, rows, missing }) => {
      const censored = rows.filter(row => row.censored).length
      return [name, { assigned: rows.length + missing, finished: rows.length - censored, censored, missing }]
    }))])
    const incomplete = sides.some(side => side.missing > 0), cut = method === 'sample median' && sides.some(side => side.rows.some(row => row.censored))
    const small = sides.some(side => side.rows.length + side.missing < minSamples), inferred = kind === 'binary' && !incomplete && !small
    if (incomplete) warnings.push(id + ': an assigned unit has no record')
    if (cut) warnings.push(id + ': a unit was cut off, so there is no sample median')
    if (small) warnings.push(id + ': fewer units than the planned minimum')
    if (kind === 'duration') warnings.push(id + ': no checked interval or test for durations')
    estimates.push([id, incomplete || cut ? null : estimate(plan)])
    intervals.push([id, inferred ? newcombe(baseline, candidate) : null])
    if (inferred && family.includes(id)) {
      const value = fisher(baseline, candidate)
      if (value > 0) p.push([id, value])
      else warnings.push(id + ': the p-value is too small for a number')
    }
  }
  const adjustedP = adjustFamily(family, Object.fromEntries(p))
  if (!adjustedP) warnings.push('no joint result: the primary family is not complete')
  return {
    counts: Object.fromEntries(counts), estimates: Object.fromEntries(estimates), intervals: Object.fromEntries(intervals), adjustedP, warnings,
  }
}

/**
 * Calculate one frozen study from the files in `dir`, or check a saved result. This never writes a file.
 * `spec.json` and `snapshot.json` are required. An optional `annotations.json` is only hashed: no unit is excluded by it.
 * @param input - With `check`, `result.json` must hold exactly this result. Only its `generated_at` may differ.
 * @returns The result, also when parts of it are withheld. `mismatch`: the saved result is another one.
 */
export async function analyzeFrozen(input: FrozenRequest & Readonly<{ dir: string, check: boolean }>): Promise<FrozenResult | Refusal | 'mismatch'> {
  const { dir, check, design, family } = input
  const inputHashes: Record<string, string> = {}
  async function load(name: string): Promise<unknown> {
    const bytes = await readFile(join(dir, name))
    inputHashes[name] = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  }
  try {
    const spec = await load('spec.json'), snapshot = await load('snapshot.json')
    const notes = await load('annotations.json').catch(error => { if (error.code !== 'ENOENT') throw error })
    const checked = validateFrozenDesign(spec, snapshot, { design, family })
    if (typeof checked === 'string') return checked
    const result: FrozenResult = { ...calculate(checked), inputHashes: { ...inputHashes } }
    if (notes !== undefined) result.warnings.push('annotations.json changes no number')
    if (!check) return result
    const saved = await load('result.json')
    if (!record(saved)) return 'invalid_input'
    const { generated_at: _, ...body } = saved
    return isDeepStrictEqual(body, JSON.parse(JSON.stringify(result))) ? result : 'mismatch'
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    return code === undefined || code === 'ENOENT' || code === 'ENOTDIR' || error instanceof TypeError ? 'invalid_input' : 'unavailable'
  }
}
