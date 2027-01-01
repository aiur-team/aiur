type Alias = { provider: string, alias: string }
type Account = Alias & { accountRef: string }
type Freshness = 'fresh' | 'partial' | 'stale' | 'unknown'

/** A current grant from the caller's authority, scoped to a verified provider account. */
export type QuotaGrant = Account & { permission: string }

/** One normalized provider window. Use Unix milliseconds and percentage points used, never points remaining. */
export type MeterReading = {
  kind: string
  limitId?: string
  observedMs: number | null
  resetMs: number | null
  usedPercent: number | null
  freshness?: Freshness
}

/** The last observed windows for one binding. A failed refresh must retain the original observation times. */
export type MeterSnapshot = Account & { windows: readonly MeterReading[] }

type Request = Alias & {
  snapshot: MeterSnapshot | null
  nowMs: number
  maxAgeMs: number
  required?: readonly string[]
}

type Status = Required<Omit<MeterReading, 'kind' | 'limitId'>> & { ageMs: number | null }
type Window = Pick<MeterReading, 'kind' | 'limitId'> & Status

const named = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const time = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/**
 * Date one reading that the caller already holds. It names no account and grants nothing. Use `quota.windows` for an account's snapshot.
 * @param reading - Times and percentage points used. A `freshness` from the source can lower the result, never raise it.
 * @param nowMs - The caller's clock.
 * @param maxAgeMs - Exclusive: a reading of exactly this age is stale.
 * @returns The same values, null where unusable, with their age. Only `fresh` supports a decision. An invalid clock or limit gives `unknown`.
 */
export function readingStatus(reading: Omit<MeterReading, 'kind' | 'limitId'>, nowMs: number, maxAgeMs: number): Status {
  const { usedPercent: used, observedMs: at, resetMs: reset, freshness: source } = reading
  const observedMs = time(at) ? at : null, resetMs = time(reset) ? reset : null
  const usedPercent = typeof used === 'number' && Number.isFinite(used) && used >= 0 ? used : null
  const ageMs = time(nowMs) && observedMs !== null && observedMs <= nowMs ? nowMs - observedMs : null
  let freshness: Freshness
  if (observedMs === null || !time(nowMs) || !time(maxAgeMs)) freshness = 'unknown'
  else if (ageMs === null) freshness = 'partial'
  else if (ageMs >= maxAgeMs || (resetMs !== null && nowMs >= resetMs) || source === 'stale') freshness = 'stale'
  else if (source !== undefined && source !== 'fresh' && source !== 'partial') freshness = 'unknown'
  else if (source === 'partial' || resetMs === null || usedPercent === null) freshness = 'partial'
  else freshness = 'fresh'
  return { observedMs, ageMs, resetMs, usedPercent, freshness }
}

function projectWindow(reading: MeterReading, now: number, maxAge: number): Window {
  const { kind, limitId } = reading
  return { kind, ...(limitId === undefined ? {} : { limitId }), ...readingStatus(reading, now, maxAge) }
}

function summarize(provider: string, windows: Window[], required: readonly string[]) {
  const byKind = Map.groupBy(windows, window => window.kind)
  // Only a single reading can describe each limit here. Cross-host reconciliation belongs to the snapshot owner.
  function one(kind: string) {
    const rows = byKind.get(kind)
    return rows?.length === 1 ? rows[0] : undefined
  }
  let remaining: number | null = 100
  for (const kind of required) {
    const window = one(kind)
    if (!byKind.has(kind)) windows.push({ kind, observedMs: null, ageMs: null, resetMs: null, usedPercent: null, freshness: 'unknown' })
    if (!window || window.freshness !== 'fresh' || window.usedPercent === null) remaining = null
    else if (remaining !== null) remaining = Math.max(0, Math.min(remaining, 100 - window.usedPercent))
  }
  return {
    provider, windows, weekly_percent: one('weekly')?.usedPercent ?? null,
    five_hour_percent: one('five_hour')?.usedPercent ?? null, remaining_percent: remaining,
  }
}

/**
 * Inspect the supplied snapshot only after an exact quota:read grant. Required kinds default to weekly and five_hour.
 * @param request - Fixed clock and exclusive maximum age in milliseconds. The caller identifies applicable limits.
 * @param grants - Current authenticated grants, independent of the snapshot and request.
 * @returns Dated usage and the tightest remaining percentage, or null capacity when a required limit is uncertain.
 */
function windows(request: Request, grants: readonly QuotaGrant[]) {
  try {
    const { provider, alias } = request
    if (!named(provider) || !named(alias)) return 'forbidden'
    const accounts = new Set(grants.filter(g => g.provider === provider && g.alias === alias &&
      g.permission === 'quota:read').map(g => g.accountRef))
    if (!accounts.size) return 'forbidden'
    const [account] = accounts
    if (accounts.size !== 1 || !named(account)) return 'unavailable'
    const { nowMs, maxAgeMs, required = ['weekly', 'five_hour'] } = request
    if (!time(nowMs) || !time(maxAgeMs) || !Array.isArray(required)) return 'unavailable'
    const limits = [...new Set(required)]
    if (!limits.length || !limits.every(named)) return 'unavailable'
    const snapshot = request.snapshot
    if (!snapshot || snapshot.provider !== provider || snapshot.alias !== alias || snapshot.accountRef !== account) return 'unavailable'
    const readings = snapshot.windows
    if (!Array.isArray(readings)) return 'unavailable'
    const rows = readings.map(row => projectWindow(row, nowMs, maxAgeMs))
    if (rows.some(row => !named(row.kind) || (row.limitId !== undefined && !named(row.limitId)))) return 'unavailable'
    return summarize(provider, rows, limits)
  } catch {
    return 'unavailable'
  }
}

/** Read-only subscription quota. Observing a balance grants no authority to spend it. */
export const quota = { windows }
