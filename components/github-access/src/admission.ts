/** The two allowances that GitHub meters apart. Core counts requests and GraphQL counts points, so they are never added. */
export type Pool = 'core' | 'graphql'
/** One call that asks for its share before it is sent. */
export type Admission = {
  // The upstream principal that GitHub meters. Two aliases of it share one quotaRef.
  quotaRef: string
  // Names one call. The caller never uses it again while a reply to that call can still arrive.
  op: string
  actor: string
  pool: Pool
  // The most this call can cost. It stays charged until actual use is known.
  units: number
  // Work nobody asked for right now, such as a scheduled sweep.
  background: boolean
  limits: { actorPerHour: number, idlePerHour: number, keepForForeground: number }
}
/** What GitHub's reply says. Absent means not reported, never zero. `used` is the cost of this call only. */
export type Hints = { limited: boolean, remaining?: number, resetAtMs?: number, retryAfterMs?: number, used?: number }
/** Why a call waits. */
export type Cause = 'cooldown' | 'pool' | 'unknown' | 'reserved' | 'actor' | 'idle'
/** The answer to one admission. `remaining` is what the shared window still offers and is absent while it is unknown. */
export type Receipt =
  | { kind: 'admitted', op: string, pool: Pool, units: number, remaining?: number, resetAtMs?: number }
  | { kind: 'deferred', untilMs: number, causes: { cause: Cause, untilMs: number }[] }
  | { kind: 'duplicate' | 'invalid' | 'unavailable' }

type Debit = {
  op: string, actor: string, pool: Pool, units: number, background: boolean
  // settledMs is when the reply was recorded, not when GitHub handled the call.
  atMs: number, settled: boolean, settledMs?: number, windowMs?: number
}
/**
 * The saved record of one upstream principal: open cooldown, known windows and one debit per call of the last hour.
 * An older debit stays while a reply that may not show it can still arrive, so for less than two hours.
 */
export type QuotaState = {
  cooldownUntilMs: number
  windows: Partial<Record<Pool, { remaining: number, resetAtMs: number }>>
  debits: Debit[]
}
/**
 * The durable store that every instance spending this quota shares. It runs one decision at a time and saves the state
 * only when `decide` returns. `nowMs` is one clock for all instances, read after the lock is held, and never goes back.
 */
export interface QuotaStore {
  transact<T>(quotaRef: string, decide: (state: QuotaState, nowMs: number) => T): T
}

const hour = 3_600_000, probeMs = 60_000, unhintedMs = 60_000
const count = (value: number) => Number.isSafeInteger(value) && value >= 0
const sum = (debits: Debit[]) => debits.reduce((total, debit) => total + debit.units, 0)
// GitHub handles a call within an hour or never. A header may miss each call that was not over when its own call began.
const mayMiss = (header: Debit, call: Debit) => call.pool === header.pool && call !== header && (call.settledMs ?? call.atMs + hour) >= header.atMs

/**
 * Decide one call before it is sent. If the shared store fails, nothing is granted.
 * An unknown window admits one call, and one more only after the last one had no reply for 60 seconds.
 */
export function admitCall(call: Admission, store: QuotaStore): Receipt {
  const { quotaRef, op, actor, pool, units, background, limits } = call
  const { actorPerHour, idlePerHour, keepForForeground } = limits
  if (!quotaRef || !op || !actor || (pool !== 'core' && pool !== 'graphql') || !count(units) || units < 1 ||
      ![actorPerHour, idlePerHour, keepForForeground].every(count) ||
      units > actorPerHour || (background && units > idlePerHour)) return { kind: 'invalid' }
  try {
    return store.transact(quotaRef, (state, now): Receipt => {
      const recent = state.debits.filter(debit => debit.atMs > now - hour), open = recent.filter(debit => !debit.settled)
      state.debits = state.debits.filter(debit => debit.atMs > now - hour || open.some(header => mayMiss(header, debit)))
      if (recent.some(debit => debit.op === op)) return { kind: 'duplicate' }
      const causes: { cause: Cause, untilMs: number }[] = []
      const hold = (cause: Cause, untilMs: number) => { if (untilMs > now) causes.push({ cause, untilMs }) }
      // A local ceiling clears when enough earlier use is an hour old.
      function ceiling(cause: Cause, limit: number, spent: Debit[]) {
        let excess = sum(spent) + units - limit
        for (const debit of spent) if (excess > 0) {
          excess -= debit.units
          if (excess <= 0) hold(cause, debit.atMs + hour)
        }
      }
      const same = recent.filter(debit => debit.pool === pool)
      hold('cooldown', state.cooldownUntilMs)
      ceiling('actor', actorPerHour, same.filter(debit => debit.actor === actor))
      if (background) ceiling('idle', idlePerHour, same.filter(debit => debit.background))

      const window = state.windows[pool]
      const known = window && window.resetAtMs > now ? window : undefined
      if (known) {
        if (known.remaining < units) hold('pool', known.resetAtMs)
        else if (background && known.remaining - units < keepForForeground) hold('reserved', known.resetAtMs)
      } else {
        // Unknown is neither zero nor full. Send one call at a time until GitHub reports the window.
        const probe = same.findLast(debit => !debit.settled)
        if (probe) hold('unknown', probe.atMs + probeMs)
      }
      if (causes.length) return { kind: 'deferred', untilMs: Math.max(...causes.map(c => c.untilMs)), causes }

      if (known) known.remaining -= units
      state.debits.push({ op, actor, pool, units, background, atMs: now, settled: false,
        ...(known && { windowMs: known.resetAtMs }) })
      return { kind: 'admitted', op, pool, units, ...(known && { remaining: known.remaining, resetAtMs: known.resetAtMs }) }
    })
  } catch {
    return { kind: 'unavailable' }
  }
}

/**
 * Record GitHub's reply to an admitted call, once. Unreported use stays absent from the result and fully charged.
 * Replies may arrive in any order. A reply that takes an hour or more is `invalid` and changes nothing.
 */
export function settleCall({ quotaRef, op, hints }: { quotaRef: string, op: string, hints: Hints }, store: QuotaStore):
  { kind: 'settled', core?: number, points?: number, cooldownUntilMs?: number } | { kind: 'duplicate' | 'invalid' | 'unavailable' } {
  const { limited, remaining, resetAtMs, retryAfterMs, used } = hints
  if (![remaining, resetAtMs, retryAfterMs, used].every(value => value === undefined || count(value))) return { kind: 'invalid' }
  try {
    return store.transact(quotaRef, (state, now) => {
      // Only an admission removes old debits, so check the age here too.
      const debit = state.debits.find(row => row.op === op && row.atMs > now - hour)
      if (!debit) return { kind: 'invalid' }
      if (debit.settled) return { kind: 'duplicate' }
      debit.settled = true
      debit.settledMs = now
      const { pool } = debit, window = state.windows[pool]
      if (used !== undefined) {
        // Only reported use of this call can return part of its own reservation.
        if (window && window.resetAtMs === debit.windowMs) window.remaining = Math.max(0, window.remaining + debit.units - used)
        debit.units = used
      }
      if (remaining !== undefined && resetAtMs !== undefined && resetAtMs > now) {
        const others = state.debits.filter(row => mayMiss(debit, row))
        // The header cannot show calls that are still in flight.
        const left = Math.max(0, remaining - sum(others.filter(row => !row.settled)))
        // The first header of a window may also be older than calls that ended while this one was open.
        if (!window || window.resetAtMs <= now) state.windows[pool] = { resetAtMs,
          remaining: Math.max(0, remaining - sum(others)) }
        // Inside one window a higher header is another reader's view, not a refund.
        // An older reply also cannot move the reset earlier.
        else {
          const later = Math.max(window.resetAtMs, resetAtMs)
          for (const row of state.debits) if (row.pool === pool && row.windowMs === window.resetAtMs) row.windowMs = later
          state.windows[pool] = { remaining: Math.min(window.remaining, left), resetAtMs: later }
        }
      }
      if (limited) {
        // An exhausted pool waits for its own reset. Any other refusal pauses the whole quota.
        const primary = remaining === 0 && resetAtMs !== undefined && retryAfterMs === undefined
        // While allowance is left, the reset belongs to a healthy window and says nothing about the refusal.
        // A reset that has already passed says nothing either, for example after a late reply.
        const reset = !remaining && resetAtMs !== undefined && resetAtMs > now ? resetAtMs : undefined
        if (!primary) state.cooldownUntilMs = Math.max(state.cooldownUntilMs, reset ?? 0,
          now + (retryAfterMs ?? (reset === undefined ? unhintedMs : 0)))
      }
      return { kind: 'settled', ...(used !== undefined && (pool === 'core' ? { core: used } : { points: used })),
        ...(state.cooldownUntilMs > now && { cooldownUntilMs: state.cooldownUntilMs }) }
    })
  } catch {
    return { kind: 'unavailable' }
  }
}
