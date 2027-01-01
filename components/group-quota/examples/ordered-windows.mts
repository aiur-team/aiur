// Turns one account pool into the ordered windows of the donor's listener. It contacts no provider and keeps nothing.
// `mergeReadings` chooses the observation of each limit and sorts by name. Two windows can have the same length, so only
// the operator's list can say which one sets the schedule.
import { mergeReadings, type MeterSource } from '../accounts.ts'
import type { MeterReading } from '../windows.ts'

export type Limit = Pick<MeterReading, 'kind' | 'limitId'>
/**
 * `minutes` is the length of the window and `window` the provider's own name for this one period, both from the same
 * observation. Leave out what the provider does not give. Never make a name from a reset time, which can move.
 */
export type PeriodReading = MeterSource['readings'][number] & { minutes?: number, window?: string }
export type PeriodSource = Omit<MeterSource, 'readings'> & { readings: readonly PeriodReading[] }
/**
 * `required` lists every limit of this account, the one that sets the schedule first. A limit that is not listed blocks the
 * reading, even one of a model that the donor does not use, until the donor has agreed to it and it is listed.
 */
export type Request = { provider: string, accountRef: string, nowMs: number, maxAgeMs: number, required: readonly Limit[] }

const is = (a: Limit, b: Limit) => a.kind === b.kind && a.limitId === b.limitId
const named = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

/**
 * @param sources - Currently authorized bindings, as for `mergeReadings`.
 * @returns Each required window in the given order with its own status, and the observed limits that are not listed.
 * `reading` is null unless nothing is unlisted, every window is fresh and each has one certain period. The host adds
 * `paidFallback` and the settled total. Nothing here permits spending.
 *
 * Two names for one period are noticed only at exactly the same reset. With a later reset, even by 1 ms, another name
 * counts as a new period. So the host must settle the total of each name correctly.
 */
export function orderedWindows(request: Request, sources: readonly PeriodSource[]) {
  try {
    // One copy, so that the name and the numbers come from the same read.
    const { provider, accountRef, required, ...clock } = structuredClone(request), copy = structuredClone(sources)
    const merged = mergeReadings({ ...clock, required }, copy)
    if (typeof merged === 'string') return merged
    const mine = (owner: { provider: string, accountRef?: string }) => owner.provider === provider && owner.accountRef === accountRef
    const pool = merged.pools.find(mine)
    if (!named(accountRef) || !pool) return 'unavailable'
    const rows = copy.filter(mine).flatMap(({ rank, readings }) => readings.map(row => ({ ...row, rank })))

    const windows = required.map(limit => {
      const chosen = pool.windows.find(detail => is(detail, limit))!
      const period = rows.filter(row => is(row, limit) && row.resetMs === chosen.resetMs)
      const same = period.filter(row => row.rank === chosen.rank && row.revision === chosen.revision && row.observedMs === chosen.observedMs)
      const { window, minutes } = same[0] ?? {}
      const certain = named(window) && minutes !== undefined && same.every(row => row.window === window && row.minutes === minutes) &&
        // Another host can leave the name out, but it cannot give this period a second name or this name to another limit.
        period.every(row => row.window === undefined || row.window === window) &&
        rows.every(row => row.window !== window || is(row, limit))
      return { ...chosen, period: certain ? { window, minutes } : null }
    })

    const pools = windows.flatMap(({ freshness, usedPercent, observedMs, resetMs, period }) =>
      freshness !== 'fresh' || usedPercent === null || !period ? [] : {
        ...period, observedAt: new Date(observedMs!).toISOString(), reset: new Date(resetMs!).toISOString(),
        // The estimate takes whole points. Round down, never up.
        remainingPercent: Math.max(0, Math.floor(100 - usedPercent)),
      })
    // The listener compares only the windows that it gets. A dropped one could be full or stale, and nobody would notice.
    const unlisted = pool.windows.filter(detail => !required.some(limit => is(detail, limit)))
    const usable = !unlisted.length && pools.length === required.length && new Set(pools.map(({ window }) => window)).size === pools.length
    const [main, ...otherWindows] = pools
    return { account: accountRef, windows, unlisted, reading: usable ? { ...main, otherWindows } : null }
  } catch {
    return 'unavailable'
  }
}
