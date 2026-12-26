import { quota, type MeterReading } from './windows.ts'

type Limit = Pick<MeterReading, 'kind' | 'limitId'>
type Request = { nowMs: number, maxAgeMs: number, required: readonly Limit[] }

/** A trusted adapter's grant, policy rank and normalized observations for one verified login.
 * Omit accountRef when stable identity is unknown. Rank comes from policy, never the remote payload.
 * Adapters must agree on each period's reset time and use a revision comparable across hosts.
 */
export type MeterSource = {
  provider: string, host: string, alias: string, permission: string, rank: number, accountRef?: string
  readings: readonly (MeterReading & { revision: number })[]
}

type Window = Exclude<ReturnType<typeof quota.windows>, string>['windows'][number]
type Sample = Window & { revision: number, rank: number }
type Detail = Limit & {
  ageMs: number | null, observedMs: number | null, resetMs: number | null, usedPercent: number | null
  rank: number | null, revision: number | null, freshness: Window['freshness'] | 'missing' | 'conflict'
}

const named = (v: string) => typeof v === 'string' && v.trim() !== '' && v.isWellFormed()
const valid = (n: number) => Number.isSafeInteger(n) && n >= 0
const key = (limit: Limit) => JSON.stringify([limit.kind, limit.limitId])
const byKey = ([a]: [string, unknown], [b]: [string, unknown]) => a < b ? -1 : a > b ? 1 : 0

function newest(rows: Sample[], by: (sample: Sample) => number) {
  const best = rows.reduce((n, row) => Math.max(n, by(row)), -1)
  return rows.filter(row => by(row) === best)
}

function resolve(limit: Limit, readings: Sample[]): Detail {
  const empty = { ...limit, ageMs: null, resetMs: null, observedMs: null, usedPercent: null, revision: null, rank: null }
  if (!readings.length) return { ...empty, freshness: 'missing' }

  const dated = readings.filter(row => row.resetMs !== null)
  const period = newest(dated, row => row.resetMs!)
  const ranked = newest(period, row => row.rank)
  const latest = newest(ranked, row => row.revision)
  const recent = newest(latest, row => row.observedMs ?? -1)
  const observed = recent[0]?.observedMs
  const uncertain = readings.filter(row => row.resetMs === null &&
    (observed == null || row.observedMs === null || row.observedMs >= observed))
  if (uncertain.length) {
    const candidates = newest(uncertain, row => row.observedMs ?? -1)
    const [partial] = newest(newest(candidates, row => row.rank), row => row.revision)
    const usedPercent = candidates.every(row => row.usedPercent === partial.usedPercent) ? partial.usedPercent : null
    return { ...partial, usedPercent, freshness: 'partial' }
  }

  const [first] = recent
  if (latest.some(row => row.usedPercent !== first.usedPercent))
    return { ...first, usedPercent: null, freshness: 'conflict' }
  const order = ['unknown', 'stale', 'partial', 'fresh']
  return recent.reduce((a, b) => order.indexOf(a.freshness) <= order.indexOf(b.freshness) ? a : b)
}

function reconcile(sources: MeterSource[], required: Map<string, Limit>, nowMs: number, maxAgeMs: number) {
  const { provider, accountRef } = sources[0]
  const limits = new Map(required)
  const evidence = new Map<string, Sample[]>()
  if (accountRef) {
    for (const { alias, permission, rank, readings } of sources) {
      const windows = readings.map(({ revision, kind, limitId, observedMs, resetMs, freshness, usedPercent }) =>
        ({ revision, kind, limitId, observedMs, resetMs, freshness, usedPercent }))
      if (!windows.length) continue
      if (!windows.every(sample => valid(sample.revision))) return
      const binding = { provider, alias, accountRef }
      // Normalize the supplied rows only. Resolve required limits once across the whole pool.
      const result = quota.windows({ provider, alias, nowMs, maxAgeMs, required: [windows[0].kind],
        snapshot: { ...binding, windows } }, [{ ...binding, permission }])
      if (typeof result === 'string') return
      for (const [i, window] of result.windows.entries()) {
        const id = key(window)
        limits.set(id, { kind: window.kind, ...(window.limitId !== undefined && { limitId: window.limitId }) })
        const rows = evidence.get(id) ?? []
        rows.push({ ...window, rank, revision: windows[i].revision })
        evidence.set(id, rows)
      }
    }
  }
  let remaining: number | null = 100
  const windows = []
  for (const [id, limit] of [...limits].sort(byKey)) {
    const detail = resolve(limit, evidence.get(id) ?? [])
    windows.push(detail)
    if (!required.has(id)) continue
    if (detail.freshness !== 'fresh' || detail.usedPercent === null) remaining = null
    else if (remaining !== null) remaining = Math.max(0, Math.min(remaining, 100 - detail.usedPercent))
  }
  return { provider, accountRef, windows, remaining_percent: remaining }
}

/**
 * Reconcile operator snapshots by provider, stable account and exact limit. An unidentified
 * login stays separate per host with unknown capacity. Use quota.windows for agent-facing reads.
 * @param request - Fixed time, exclusive age limit and all required limits, including any model-specific IDs.
 * @param sources - Currently authorized bindings. Each reading revision increases within its reset period.
 * @returns Pools and the sum of their remaining percentage points, or null when any pool is uncertain.
 * This is neither a token amount nor permission to spend. No provider is contacted.
 */
export function mergeReadings(request: Request, sources: readonly MeterSource[]) {
  try {
    const { nowMs, maxAgeMs, required } = request
    if (!valid(nowMs) || !valid(maxAgeMs) || !required.length) return 'unavailable'
    const limits = new Map<string, Limit>()
    for (const { kind, limitId } of required) {
      if (!named(kind) || (limitId !== undefined && !named(limitId))) return 'unavailable'
      limits.set(key({ kind, limitId }), { kind, ...(limitId !== undefined && { limitId }) })
    }
    const groups = new Map<string, MeterSource[]>()
    const owners = new Map<string, string>()
    for (const source of sources) {
      const { provider, alias, host, accountRef, permission, rank } = source
      if (permission !== 'quota:read') return 'forbidden'
      if (![provider, alias, host].every(named) || !valid(rank) ||
          (accountRef !== undefined && !named(accountRef))) return 'unavailable'
      const login = JSON.stringify([provider, host, alias])
      const id = accountRef ? JSON.stringify([provider, accountRef]) : login
      if (owners.has(login) && owners.get(login) !== id) return 'unavailable'
      owners.set(login, id)
      const members = groups.get(id) ?? []
      members.push({ provider, alias, host, accountRef, permission, rank, get readings() { return source.readings } })
      groups.set(id, members)
    }
    const pools = []
    let combinedPercent: number | null = groups.size ? 0 : null
    for (const [, members] of [...groups].sort(byKey)) {
      const pool = reconcile(members, limits, nowMs, maxAgeMs)
      if (!pool) return 'unavailable'
      pools.push(pool)
      if (pool.remaining_percent === null) combinedPercent = null
      else if (combinedPercent !== null) combinedPercent += pool.remaining_percent
    }
    return { pools, combinedPercent }
  } catch {
    return 'unavailable'
  }
}
