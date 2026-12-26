const HOUR = 3_600_000
const lengths = { hourly: HOUR, daily: 24 * HOUR, weekly: 7 * 24 * HOUR }
// Time zero was a Thursday. A week starts on Monday at 00:00 UTC.
const starts = { hourly: 0, daily: 0, weekly: 4 * 24 * HOUR }
const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

/** UTC cadence. Weekly windows start at midnight on Monday. */
export type Period = keyof typeof lengths
/** One named trigger. A timer and an event can share a checkpoint period. */
export type Rule = {
  name: string
  // Set for an event rule. A timer rule has none.
  topic?: string
  // The checkpoint this rule belongs to. Give an event rule the period of the
  // timer it shares a checkpoint with. Without one, windowUtcMs is taken as given.
  period?: Period
}
/** A delivery bound to a target revision, source identity and time window. */
export type Signal = {
  // For a pull request, scope and subject name the project, repository, pull
  // request and ticket generation. revision names the workflow, round, base and head.
  scope: string, target: string, subject: string, revision: string
  rule: Rule, enabled: boolean, topic?: string
  windowUtcMs: number, occurredMs: number
  // Who sent the signal and its own ID. A repeated delivery keeps both.
  origin: string, signalId: string
  // Set when the target may do only one thing at a time.
  exclusive?: boolean
}

/** Return the inclusive UTC window start in Unix milliseconds for the supplied instant. */
export function windowStart(period: Period, atMs: number) {
  return Math.floor((atMs - starts[period]) / lengths[period]) * lengths[period] + starts[period]
}

/**
 * Preview one delivery without reserving work.
 * @returns A refusal reason or distinct delivery and operation keys. The target must authorize and reserve the operation.
 */
export function planAction(signal: Signal) {
  // Read each value once, so the values that were checked are the values in the keys.
  const { scope, target, subject, revision, rule: { name, topic: listens, period }, enabled, topic, windowUtcMs, occurredMs, origin, signalId, exclusive } = signal
  if (enabled !== true || listens !== topic) return 'ignored'
  // Two signals without an ID would look like one, so never build a key from them.
  if (![name, scope, target, subject, revision, origin, signalId].every(text)) return 'missingIdentity'
  if (![windowUtcMs, occurredMs].every(Number.isSafeInteger) || occurredMs < windowUtcMs ||
      (period !== undefined && windowStart(period, windowUtcMs) !== windowUtcMs)) return 'invalidWindow'
  if (period !== undefined && occurredMs >= windowUtcMs + lengths[period]) return 'stale'
  return {
    // An hour and a week can start together, so the period is part of the window.
    operationKey: JSON.stringify([scope, target, subject, revision, period ?? null, windowUtcMs]),
    occurrenceId: JSON.stringify([scope, name, origin, signalId]),
    ...(exclusive ? { exclusiveScope: JSON.stringify([scope, target]) } : {}),
  }
}
