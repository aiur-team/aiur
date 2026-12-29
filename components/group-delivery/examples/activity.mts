import { replay, validOperation, type Batch, type Context, type Permit } from '../../group-telemetry/examples/invocations.mts'
import { readMeasurement, type MeasurementReceipt } from '../src/measure.ts'

/** The trusted caller supplies the expected operations, coverage and the independent delivery pin. */
export type Ticket = {
  context: Context
  batches: readonly Batch[]
  expected: readonly string[]
  coverage: 'complete' | 'partial'
  cohort?: string
  measurement?: { receipt: MeasurementReceipt, data: string }
}

function delivery(ticket: Ticket, permits: Permit) {
  const { context, measurement } = ticket
  if (!measurement?.receipt || !context.target || !context.ticket) return
  const { receipt, data } = measurement
  const read = readMeasurement(receipt, data, ([kind, project, target]) =>
    kind === 'factory' && project === context.project && target === context.target && permits({ ...context }) === true)
  if (typeof read === 'string') return
  const { tickets, trail } = read.report
  const rows = tickets.filter(row => row.subject === context.ticket)
  if (rows.length !== 1) return
  const { status, mergeMs, verificationMs } = rows[0]!
  const milestones = trail.filter(f => f.subject === context.ticket)
  const proof = milestones.find(f => f.kind === 'verified')
  // A valid historical duration may predate the change the operator wants to assess.
  if (proof && milestones.some(f => f.kind === 'intermediate' && f.occurredMs > proof.occurredMs))
    return { status: 'unknown' as const, mergeMs, verificationMs: null, acceptance: 'unknown' as const }
  const checks = milestones.filter(f => f.kind === 'sample' &&
    f.id === 'delivery/acceptance' && f.version === 1 && f.unit === 'flag')
  const check = checks.length === 1 ? checks[0] : undefined
  const ready = status === 'merged' || status === 'verified'
  const score = ready && check?.kind === 'sample' && !read.report.gaps.length &&
    milestones.every(f => f.kind === 'sample' || f.occurredMs <= check.occurredMs)
    ? check.value : null
  const acceptance = score === 1 ? 'passed' : score === 0 ? 'failed' : 'unknown'
  return { status, mergeMs, verificationMs, acceptance }
}

/**
 * Show only observed steps. A returned operation and a delivered ticket are separate facts.
 * A partial report lists the visible work but never claims zero unobserved retries.
 */
export function activity(ticket: Ticket, permits: Permit) {
  const { context, batches, expected, coverage } = ticket
  const view = replay(context, batches, permits)
  if (!view) return
  const { mode, steps } = view
  const executed = steps.filter(s => s.via !== null)
  const seen = new Set(steps.map(s => s.key))
  const plan: readonly string[] = Array.isArray(expected) ? expected : []
  const unseen = [...new Set(plan.filter(validOperation))].filter(key => !seen.has(key))
  const partial = coverage !== 'complete' || !plan.length || !plan.every(validOperation) ||
    view.incomplete || unseen.length > 0 || !steps.length
  const counts = steps.length ? {
    called: executed.length,
    manual: steps.filter(s => s.outcome === 'manual').length,
    retries: executed.filter(s => s.trigger === 'retry').length,
    failed: executed.filter(s => s.outcome === 'failed').length,
    skipped: steps.filter(s => s.outcome === 'skipped').length,
  } : null
  const result = delivery(ticket, permits)
  try {
    if (permits({ ...context }) !== true) return
  } catch { return }
  return { mode, steps, unseen, coverage: partial ? 'partial' : 'complete', counts, delivery: result }
}

/**
 * One descriptive pair, current minus baseline. Match the scope and acceptance criteria first.
 * A missing or restricted comparison is never a zero. No causal or per-operation gain is inferred.
 */
export function compare(baseline: Ticket, current: Ticket, permits: Permit) {
  const a = baseline.context, b = current.context
  if (typeof baseline.cohort !== 'string' || !baseline.cohort.trim() || baseline.cohort !== current.cohort || a.mode !== 'live' ||
      b.mode !== 'live' || a.project !== b.project || a.target !== b.target || !a.ticket || !b.ticket ||
      a.ticket === b.ticket || a.run === b.run) return
  const first = activity(baseline, permits), next = activity(current, permits)
  function observed(view: ReturnType<typeof activity>) {
    if (view?.coverage !== 'complete' || !view.counts || !view.delivery ||
        view.delivery.status !== 'verified' || view.delivery.verificationMs === null ||
        view.delivery.acceptance === 'unknown') return
    return { ms: view.delivery.verificationMs, acceptance: view.delivery.acceptance, ...view.counts }
  }
  const left = observed(first), right = observed(next)
  if (!left || !right) return
  const plan = new Set(baseline.expected)
  if (plan.size !== new Set(current.expected).size || !current.expected.every(key => plan.has(key))) return
  try {
    if (permits({ ...a }) !== true || permits({ ...b }) !== true) return
  } catch { return }
  return {
    pairs: 1, verificationDeltaMs: right.ms - left.ms, manualDelta: right.manual - left.manual,
    retryDelta: right.retries - left.retries, acceptance: [left.acceptance, right.acceptance],
  }
}

/** Compact ticket detail for the terminal. Timestamps are UTC. No host or project fields are printed. */
export function describe(view: NonNullable<ReturnType<typeof activity>>) {
  const duration = (ms?: number | null) => ms == null ? 'unknown' : ms === 0 ? '<1 ms' : ms + ' ms'
  const { delivery, counts } = view
  const summary = counts ? [
    counts.called && counts.called + (counts.called === 1 ? ' observed call' : ' observed calls'),
    counts.failed && counts.failed + ' failed',
    counts.retries && counts.retries + (counts.retries === 1 ? ' retry' : ' retries'),
    counts.manual && counts.manual + ' manual',
    counts.skipped && counts.skipped + ' skipped',
  ].filter(Boolean).join(' · ') : 'No activity evidence'
  const outcome = delivery ? [delivery.status, 'merge ' + duration(delivery.mergeMs),
    'verification ' + duration(delivery.verificationMs), 'acceptance ' + delivery.acceptance].join(' · ') : 'Outcome unknown'
  return [
    [view.mode, view.coverage, summary].join(' · '),
    ...view.steps.map(({ key, via, atMs, elapsedMs, trigger, outcome }) => [
      new Date(atMs).toISOString(), key, trigger, via, outcome, elapsedMs === null ? '' : duration(elapsedMs),
    ].filter(Boolean).join(' · ')),
    ...view.unseen.map(key => key + ' · unobserved'),
    outcome,
  ].join('\n')
}
