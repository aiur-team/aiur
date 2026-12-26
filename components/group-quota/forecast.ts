type Input = {
  window: {
    usedPercent: number | null, observedMs: number | null, resetMs: number | null
    freshness: 'fresh' | 'stale' | 'missing' | 'conflict' | 'partial' | 'unknown'
  }
  nowMs: number, maxAgeMs: number, agents: number, burnPerAgentHour: number | null
}

const count = (n: number) => Number.isSafeInteger(n) && n >= 0

/**
 * Estimate depletion for one authorized window under a constant load. Supply measured
 * percentage points per agent-hour. Apply this rate since observation and report time left now.
 * @returns Null for unusable evidence. With valid zero load, hours is null unless the
 * window is exhausted. Without a reset, lasts is unknown. No estimate authorizes spending.
 */
export function projectExhaustion({ window, nowMs, maxAgeMs, agents, burnPerAgentHour }: Input) {
  const { usedPercent, observedMs, resetMs, freshness } = window
  if (freshness !== 'fresh' || observedMs === null || !count(observedMs) || !count(nowMs) ||
      !count(maxAgeMs) || observedMs > nowMs || nowMs - observedMs >= maxAgeMs) return null
  if (resetMs !== null && (!count(resetMs) || resetMs <= nowMs)) return null
  if (usedPercent === null || !Number.isFinite(usedPercent) || usedPercent < 0 || !count(agents) ||
      burnPerAgentHour === null || !Number.isFinite(burnPerAgentHour) || burnPerAgentHour < 0) return null

  const rate = agents * burnPerAgentHour
  const left = Math.max(0, 100 - usedPercent)
  const duration = left === 0 ? 0 : rate === 0 ? null : left / rate
  if (!Number.isFinite(rate) || (duration !== null && !Number.isFinite(duration))) return null
  const hours = duration === null ? null : Math.max(0, duration - (nowMs - observedMs) / 3_600_000)
  const lasts = resetMs === null ? undefined : duration === null || duration * 3_600_000 >= resetMs - observedMs
  return { hours, lasts, assumes: { burnPerAgentHour, agents } }
}
