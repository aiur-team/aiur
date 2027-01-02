import { latestChecks } from '../../pr-evidence-check/src/checks.ts'

type Trigger = { workflow: string, event: string, ref: string }
type Requirement = { kind: 'check' | 'status', context: string, producer: string, trigger?: Trigger }
type Observation = Requirement & {
  sha: string
  attempt: string
  /**
   * Rank of this run among all runs of the check that the rule reads, newest highest. Never the rerun number inside one run.
   * A rule without a trigger reads the runs of every workflow and event together. If the host counts them apart, an old pass can hide a new failure.
   * Omit it if the host does not know.
   */
  order?: number
  result: string
}

/**
 * One verified repository tip and policy read. Null requirements mean unknown policy.
 * For a workflow-specific check, bind the workflow ID, event and exact ref in the rule
 * and supply the provider's attested trigger on its observations. Omit the rule's trigger
 * to retain the native context and producer match.
 */
export type Snapshot = {
  repo: string
  branch: string
  tip: string
  policyRev: string
  required: readonly Requirement[] | null
  observations: readonly Observation[]
  complete: boolean
  observedAtMs: number
}

const priority = ['pass', 'pending', 'missing', 'unknown', 'fail'] as const
type Verdict = typeof priority[number]

function triggerKey(trigger?: Trigger) {
  const fields = [trigger?.workflow, trigger?.event, trigger?.ref]
  return fields.every(s => typeof s === 'string' && s.trim()) ? JSON.stringify(fields) : undefined
}

// PR Evidence decides which run is newest. Branch Health reads the result of that run.
function evaluate({ kind, context, producer, trigger }: Requirement, { repo, tip, observations }: Snapshot): Verdict {
  const rows = observations.filter(row => row.kind === kind)
  const may = (value: unknown, wanted: string) => typeof value !== 'string' || !value.trim() || value === wanted
  if (trigger) {
    // PR Evidence leaves out the runs of other triggers. First make sure that each attempt here has one full trigger.
    const origins = new Map<string, string>()
    for (const row of rows.filter(row => may(row.sha, tip) && may(row.context, context) && may(row.producer, producer))) {
      const key = triggerKey(row.trigger), prior = origins.get(row.attempt)
      if (!key || (prior && prior !== key)) return 'unknown'
      origins.set(row.attempt, key)
    }
  }
  const found = latestChecks({ repo, head: tip, required: [{ context, producer, ...(trigger && { trigger }) }], pages: [{
    runs: rows.map(({ sha, context, producer, attempt, order, result, trigger: seen }) =>
      // Copies of one run can name different triggers. They matter only if the rule names one.
      ({ repo, sha, context, producer, attempt, order, result, ...(trigger && { trigger: seen }) })),
  }] })
  if (found === 'invalidEvidence' || found[0].unknown) return 'unknown'
  const { latest } = found[0]
  if (!latest) return 'missing'
  switch (latest.result) {
    case 'success': return 'pass'
    case 'pending': case 'queued': case 'in_progress': case 'waiting': case 'requested':
      return 'pending'
    case 'failure': case 'error': case 'timed_out': case 'action_required':
    case 'startup_failure': case 'stale': case 'cancelled':
      return 'fail'
    default: return 'unknown'
  }
}

/**
 * Assess required checks against the exact branch tip, producer and latest identifiable attempt.
 * @returns A verdict with reasons. Incomplete evidence or ambiguous attempt order cannot pass.
 */
export function health(snapshot: Snapshot) {
  const { repo, branch, tip, policyRev, observedAtMs, required } = snapshot
  const scope = { repo, branch, tip, policyRev, observedAtMs }
  if (!policyRev?.trim() || !required || required.some(r =>
    !r.context?.trim() || !r.producer?.trim() || (r.kind !== 'check' && r.kind !== 'status') ||
    (r.trigger !== undefined && (r.kind !== 'check' || !triggerKey(r.trigger))))) {
    return { ...scope, verdict: 'policyUnknown', reasons: ['Required check policy unavailable'] } as const
  }
  // A missing page can contain a newer attempt, even for a visible success.
  if (snapshot.complete !== true || !repo?.trim() || !branch?.trim() || !tip?.trim()) {
    return { ...scope, verdict: 'unknown', reasons: ['Incomplete target snapshot'] } as const
  }

  const reasons: string[] = []
  let verdict: Verdict = 'pass'
  for (const check of required) {
    const result = evaluate(check, snapshot)
    if (result === 'pass') continue
    const { workflow, event, ref } = check.trigger ?? {}
    const detail = check.trigger ? ` ${workflow} ${event} ${ref}` : ''
    reasons.push(`${check.kind} ${check.context} (${check.producer}${detail}) ${result}`)
    if (priority.indexOf(result) > priority.indexOf(verdict)) verdict = result
  }
  return { ...scope, verdict, reasons }
}
