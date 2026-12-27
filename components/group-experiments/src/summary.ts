import { recordTrial, type Trial, type TrialSheet } from './trials.ts'

function outcome(row: Trial | undefined, matched: boolean, cutoffMs: number) {
  if (!row || row.result === 'missing') return 'missing'
  if (row.result === 'timeout') return 'timedOut'
  if (row.result === 'fail' || (row.elapsedMs !== null && row.elapsedMs > cutoffMs)) return 'failed'
  if (row.evidence === null || row.elapsedMs === null || !matched) return 'unverified'
  return 'verified'
}

/**
 * Reconcile saved evidence against issued units. A stop or hold describes frozen limits, never permission.
 * @param sheet - Independently recorded starts and authenticated receipts. Missing reports need no placeholder.
 * @returns Counts and observed times, or a refusal for inconsistent evidence. Assigned counts issued
 * units only. Exposed includes mismatches. An incomplete register withholds both rates. Unknown outcomes
 * also withhold the failure rate. Uncertain spend or failure limits can hold further work pending evidence.
 */
export function summarize(sheet: TrialSheet) {
  const saved = recordTrial(sheet)
  if (typeof saved === 'string') return saved
  const { study, project, issued, rows, complete } = saved
  const { cutoffMs, maxFailures, budgetMicros } = study.plan
  const reports = new Map(rows.map(row => [row.id, row]))
  const counts = { verified: 0, failed: 0, timedOut: 0, missing: 0, unverified: 0,
    unknownCost: 0, unknownExposure: 0, mismatchedExposure: 0 }
  let knownCost = 0n, open = 0
  const units = issued.map(issue => {
    const row = reports.get(issue.id)
    const exposure = row?.exposure ?? 'unknown'
    const status = outcome(row, exposure === 'matched', cutoffMs)
    const elapsedMs = row?.elapsedMs ?? null
    const costMicros = row?.costMicros ?? null
    counts[status]++
    if (exposure === 'unknown') counts.unknownExposure++
    if (exposure === 'mismatched') counts.mismatchedExposure++
    if (costMicros === null) counts.unknownCost++
    else knownCost += BigInt(costMicros)
    if (row?.result === 'missing' || (row?.result === 'pass' && elapsedMs === null)) open++

    // A cutoff bounds observed follow-up. It cannot supply a missing clock reading.
    const censored = status === 'timedOut' || status === 'missing'
    return Object.freeze({ ...issue, status, trialId: row?.trialId ?? null, source: row?.source ?? null, exposure,
      served: row?.served ?? null, servedBuildDigest: row?.servedBuildDigest ?? null,
      evidence: row?.evidence ?? null, costMicros, elapsedMs,
      durationMs: status === 'verified' ? elapsedMs : null,
      censoredMs: censored && elapsedMs !== null ? Math.min(elapsedMs, cutoffMs) : null })
  })

  const assigned = issued.length
  const failures = counts.failed + counts.timedOut
  const stopped = failures > maxFailures || knownCost > BigInt(budgetMicros)
  const held = !stopped && (!complete || counts.unknownCost > 0 || failures + open > maxFailures)
  const hasDenominator = complete && assigned > 0
  return Object.freeze({
    studyDigest: study.studyDigest, project, complete, planned: study.plan.units.length, assigned,
    reported: rows.length, exposed: assigned - counts.unknownExposure, ...counts, incomplete: assigned - counts.verified,
    completionRate: hasDenominator ? counts.verified / assigned : null,
    failureRate: hasDenominator && !counts.missing && !open ? failures / assigned : null,
    exposureCheck: saved.exposureCheck, knownCostMicros: knownCost.toString(), stopped, held, units: Object.freeze(units),
  })
}
