import type { Fact } from './measure.ts'

type Scope = Extract<Fact['scope'], readonly ['factory', string, string]>
type Export = { scope: Scope, source: string, complete: boolean }
type Member = { key: string, landedMs: number, observedMs: number }
type Pull = {
  key: string, openedMs: number, observedMs: number
  end?: { kind: 'landed' | 'closed', atMs: number }
}
type Job = {
  run: string, job: string, members: readonly string[], controlFor?: string, occurredMs: number, observedMs: number
  outcome: 'passed' | 'failed' | 'cancelled' | 'superseded' | 'running', runnerMs: number | null, queueMs: number | null
}

/**
 * Frozen, authorized facts for one project and target (a stable repository and branch key).
 * History covers the last complete healthy UTC days. Supply their start times and matched jobs,
 * including earlier failed attempts. Pin the same history through an incident. When yesterday
 * was unhealthy, attest coverage through today's UTC midnight in history.throughMs.
 * Keep a mixed batch's full cost and membership if any member belongs to this cohort.
 * For a target-only control use members: [] and controlFor set to its matched PR key.
 * A control alone cannot account for a member's jobs. Assign each job to only one export.
 * Current covers [fromMs, untilMs), including open drafts and outstanding job consumption.
 * Each source identifies an immutable export. Use effective facts after corrections.
 * A run key includes provider, generation, group and attempt. Count occupied runner time
 * through actual stop, including cancellation lag. Record queue time separately.
 * The allocation owner apportions the shared pool once, after other use and repair reserves.
 */
export type LandingQuery = {
  scope: Scope, revision: string, atMs: number, incidentSinceMs?: number
  historyDays?: number, horizonHours?: number, sampleMinutes?: number
  history: (Export & { daysMs: readonly number[], throughMs?: number, members: readonly Member[], jobs: readonly Job[] }) | null
  current: Export & { fromMs: number, untilMs: number, pulls: readonly Pull[], outstanding: readonly Job[] }
  share: { scope: Scope, revision: string, atMs: number, allocatedMsPerHour: number, poolMsPerHour: number } | null
}

const minute = 60_000, hour = 60 * minute, day = 24 * hour
const named = (s: string) => typeof s === 'string' && s.isWellFormed() && s.trim() !== ''
const whole = (n: number) => Number.isSafeInteger(n) && n >= 0
const observed = (at: number, seen: number, cutoff: number) =>
  whole(at) && whole(seen) && at <= seen && seen <= cutoff && at < cutoff

// An identical observation is a replay. A different outcome for that key needs reconciliation upstream.
function remember(seen: Map<string, string>, key: string, value: string) {
  const prior = seen.get(key)
  if (prior !== undefined) return prior === value ? 'replay' : 'conflict'
  seen.set(key, value)
  return 'new'
}

function demand(current: LandingQuery['current'], history: LandingQuery['history']) {
  const confirmed = new Map(history?.members.map(m => [m.key, m.landedMs]))
  const { fromMs, untilMs, pulls } = current
  const seen = new Map<string, string>(), places: string[] = []
  let arrivals = 0, landed = 0, closed = 0, oldestOpenMs = 0
  for (const { key, openedMs, observedMs, end } of pulls) {
    if (!named(key) || !observed(openedMs, observedMs, untilMs)) return
    if (end && (!['landed', 'closed'].includes(end.kind) || end.atMs < openedMs || !observed(end.atMs, observedMs, untilMs))) return
    if (confirmed.has(key) && (end?.kind !== 'landed' || end.atMs !== confirmed.get(key))) return
    const state = remember(seen, key, JSON.stringify([openedMs, end?.kind, end?.atMs]))
    if (state === 'conflict') return
    if (state === 'replay') continue
    if (openedMs >= fromMs) arrivals++
    if (!end) {
      places.push(key)
      oldestOpenMs = Math.max(oldestOpenMs, untilMs - openedMs)
    } else if (end.atMs >= fromMs) {
      if (end.kind === 'landed') landed++
      else closed++
    }
  }
  return { arrivals, landed, closed, oldestOpenMs, places: places.sort() }
}

const jobKey = ({ run, job }: Job) => JSON.stringify([run, job])

function matched(row: Job, cohort: ReadonlySet<string>) {
  const ids = [...new Set(row.members)].sort()
  if (!ids.length) return row.controlFor !== undefined && cohort.has(row.controlFor) ? ids : undefined
  if (row.controlFor === undefined && ids.every(named) && ids.some(id => cohort.has(id))) return ids
}

function consumption(rows: readonly Job[], members: ReadonlySet<string>, cutoff: number, history: boolean) {
  const seen = new Map<string, string>(), runs = new Set<string>(), covered = new Set<string>()
  let runnerMs = 0, queueMs = 0, discardedMs = 0, missing = 0, missingQueue = 0
  for (const row of rows) {
    const { run, job, outcome, occurredMs, observedMs, runnerMs: cost } = row
    const ids = matched(row, members)
    if (!named(run) || !named(job) || !observed(occurredMs, observedMs, cutoff) ||
        !['passed', 'failed', 'cancelled', 'superseded', 'running'].includes(outcome) ||
        !ids || (row.queueMs !== null && !whole(row.queueMs)) || (cost !== null && !whole(cost))) return
    const value = JSON.stringify([ids, row.controlFor, outcome, occurredMs, cost, row.queueMs])
    const state = remember(seen, jobKey(row), value)
    if (state === 'conflict') return
    if (state === 'replay') continue
    runs.add(run)
    for (const id of ids) if (members.has(id)) covered.add(id)
    if (cost === null || (history && outcome === 'running')) missing++
    runnerMs += cost ?? 0
    if (row.queueMs === null) missingQueue++
    else queueMs += row.queueMs
    if (outcome === 'cancelled' || outcome === 'superseded') discardedMs += cost ?? 0
  }
  if (!whole(runnerMs) || !whole(queueMs)) return
  return { runs: runs.size, jobs: seen.size, runnerMs, queueMs: missingQueue ? null : queueMs,
    missingQueue, discardedMs, missing, unmatched: members.size - covered.size }
}

function baseline(data: NonNullable<LandingQuery['history']>, asOf: number, days: number) {
  const cutoff = asOf - asOf % day
  const dates = new Set(data.daysMs), seen = new Map<string, string>()
  let latest = 0
  for (const d of dates) latest = Math.max(latest, d + day)
  const through = data.throughMs ?? latest
  if (!named(data.source) || !whole(through) || through > cutoff || through % day !== 0 ||
      [...dates].some(d => !whole(d) || d % day !== 0 || d >= through)) return
  for (const { key, landedMs, observedMs } of data.members) {
    if (!named(key) || !observed(landedMs, observedMs, asOf) || !dates.has(landedMs - landedMs % day) ||
        remember(seen, key, String(landedMs)) === 'conflict') return
  }
  const cost = consumption(data.jobs, new Set(seen.keys()), asOf, true)
  if (!cost) return
  const members = seen.size
  const covered = through === cutoff
  const complete = data.complete === true && dates.size === days && covered &&
    !cost.unmatched && !cost.missing && (members === 0 || cost.runnerMs > 0)
  return { source: data.source, throughMs: through, days: dates.size, complete, members, ...cost,
    runnerMsPerMember: complete && members ? cost.runnerMs / members : null,
    runsPerMember: complete && members ? cost.runs / members : null,
    jobsPerMember: complete && members ? cost.jobs / members : null }
}

// Floor each exact ratio before comparing. A rounded quotient can admit an extra place.
function capacity(history: NonNullable<ReturnType<typeof baseline>>, allocated: number, hours: number) {
  const volume = BigInt(history.members) * BigInt(hours)
  if (volume === 0n) return 0
  const landings = volume / (24n * BigInt(history.days))
  const ci = volume * BigInt(allocated) / BigInt(history.runnerMs)
  const window = Number(landings < ci ? landings : ci)
  return whole(window) ? window : null
}

/**
 * Measure demand and a whole work window for the intake preview. Nothing is reserved.
 * @param permits - Check the reader's current grant for this exact scope.
 * @returns A window of zero is measured. A null window has gaps. Inconsistent identities
 * or outcomes are refused. Only the target owner can attest complete coverage and grants.
 */
export function measureLanding(input: LandingQuery, permits: (scope: Scope) => boolean) {
  const q = structuredClone(input)
  const { scope, revision, atMs, incidentSinceMs, current, history, share } = q
  const { historyDays = 7, horizonHours = 6, sampleMinutes = 15 } = q
  const sampleMs = sampleMinutes * minute, horizonMs = horizonHours * hour
  if (!Array.isArray(scope) || scope.length !== 3 || scope[0] !== 'factory' || !named(scope[1]) || !named(scope[2])) return 'forbidden'
  const allowed = () => {
    try { return permits(Object.freeze(scope)) === true } catch { return false }
  }
  const same = (s: Scope) => Array.isArray(s) && s.length === 3 && scope.every((part, i) => part === s[i])
  if (!allowed() || !same(current.scope) || (history && !same(history.scope)) || (share && !same(share.scope))) return 'forbidden'
  if (![historyDays, horizonHours, sampleMinutes, sampleMs, horizonMs].every(n => whole(n) && n > 0) ||
      sampleMs > horizonMs || !named(revision) || !named(current.source) || !whole(atMs) ||
      !whole(current.fromMs) || !whole(current.untilMs) || current.fromMs >= current.untilMs || current.untilMs > atMs ||
      (incidentSinceMs !== undefined && (!whole(incidentSinceMs) || incidentSinceMs > atMs))) return 'invalid-evidence'

  const asOf = incidentSinceMs ?? atMs
  const base = history ? baseline(history, asOf, historyDays) : null
  const traffic = demand(current, history)
  if (base === undefined || !traffic) return 'invalid-evidence'
  const charged = new Set(history?.jobs.map(jobKey))
  if (current.outstanding.some(row => charged.has(jobKey(row)))) return 'invalid-evidence'
  const outstanding = consumption(current.outstanding, new Set(current.pulls.map(p => p.key)), current.untilMs, false)
  if (!outstanding) return 'invalid-evidence'
  const gaps: string[] = []
  if (!base?.complete) gaps.push('history')
  if (current.complete !== true || current.untilMs !== atMs || current.fromMs !== atMs - horizonMs || outstanding.missing) gaps.push('current')
  if (!share || share.revision !== revision || share.atMs !== atMs || !whole(share.allocatedMsPerHour) ||
      !whole(share.poolMsPerHour) || share.allocatedMsPerHour > share.poolMsPerHour) gaps.push('allocation')
  const window = !gaps.length && base && share ? capacity(base, share.allocatedMsPerHour, horizonHours) : null
  if (window === null && !gaps.length) gaps.push('range')
  const landingsPerHour = base?.complete ? base.members / (24 * base.days) : null
  const ciMembersPerHour = base?.runnerMsPerMember && share && !gaps.includes('allocation')
    ? share.allocatedMsPerHour / base.runnerMsPerMember : null
  return allowed() ? { target: JSON.stringify(scope), revision, atMs, sampleMs, horizonMs, window, ...traffic,
    landingsPerHour, ciMembersPerHour,
    complete: !gaps.length, gaps, source: current.source, outstanding, baseline: base } : 'forbidden'
}
