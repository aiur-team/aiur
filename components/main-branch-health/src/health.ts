type Trigger = { workflow: string, event: string, ref: string }
type Requirement = { kind: 'check' | 'status', context: string, producer: string, trigger?: Trigger }
type Observation = Requirement & {
  sha: string
  attempt: string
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

function source(row: Requirement) {
  return JSON.stringify([row.kind, row.context, row.producer])
}

function triggerKey(trigger?: Trigger) {
  const fields = [trigger?.workflow, trigger?.event, trigger?.ref]
  return fields.every(s => typeof s === 'string' && s.trim()) ? JSON.stringify(fields) : undefined
}

// A queue and the subsequent push can share a commit. They have separate attempt histories.
function evaluate(rule: Requirement, rows: Observation[]): Verdict {
  if (!rule.trigger) return resolve(rows)
  const required = triggerKey(rule.trigger)
  const origins = new Map<string, string>()
  const matching: Observation[] = []
  for (const row of rows) {
    const key = triggerKey(row.trigger)
    const prior = origins.get(row.attempt)
    if (!key || (prior && prior !== key)) return 'unknown'
    origins.set(row.attempt, key)
    if (key === required) matching.push(row)
  }
  return resolve(matching)
}

// Attempt IDs are opaque. Only a confirmed order can break a tie between runs.
function resolve(rows: Observation[]): Verdict {
  if (!rows.length) return 'missing'
  const attempts = new Map<string, Observation>()
  for (const row of rows) {
    if (!row.attempt?.trim() || (row.order !== undefined && !Number.isSafeInteger(row.order))) return 'unknown'
    const prior = attempts.get(row.attempt)
    if (prior && (prior.order !== row.order || prior.result !== row.result)) return 'unknown'
    attempts.set(row.attempt, row)
  }

  let latest = rows[0]
  if (attempts.size > 1) {
    const orders = new Set<number>()
    for (const row of attempts.values()) {
      if (row.order === undefined || orders.has(row.order)) return 'unknown'
      orders.add(row.order)
      if (latest.order === undefined || row.order > latest.order) latest = row
    }
  }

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

  const grouped = new Map<string, Observation[]>()
  for (const row of snapshot.observations) {
    if (row.sha !== tip) continue
    const key = source(row)
    const group = grouped.get(key)
    if (group) group.push(row)
    else grouped.set(key, [row])
  }

  const reasons: string[] = []
  let verdict: Verdict = 'pass'
  for (const check of required) {
    const result = evaluate(check, grouped.get(source(check)) ?? [])
    if (result === 'pass') continue
    const { workflow, event, ref } = check.trigger ?? {}
    const detail = check.trigger ? ` ${workflow} ${event} ${ref}` : ''
    reasons.push(`${check.kind} ${check.context} (${check.producer}${detail}) ${result}`)
    if (priority.indexOf(result) > priority.indexOf(verdict)) verdict = result
  }
  return { ...scope, verdict, reasons }
}
