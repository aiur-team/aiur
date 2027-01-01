import { type Batch, type Job, planTeam } from './maintainers.mts'

type History = { revision: string, count: number, pass: number }
type Ticket = Pick<Job, 'number' | 'id' | 'updated'>

/** One lead's read-only check of fresh tickets before any reservations in this pass. */
export type Preflight = {
  pass: number
  history: Map<string, History>
  threshold?: number
  cooldown?: number
  inspect(ticket: Ticket): 'eligible' | 'declined' | 'unknown'
}

type Pending = (number: number) => 'recover existing operation' | 'check operation' | undefined

type Changes = Map<string, History | null>

/** What the final plan was made from. Repeat it with a fresh queue page before each reservation. */
export type Basis = { batch: Batch, pending?: ReadonlyMap<number, string> }

function check(ticket: Ticket, base: string, policy: Preflight, pending: Pending, changes: Changes) {
  const { pass, history, threshold = 3, cooldown = 3 } = policy
  const { id, number, updated } = ticket
  const existing = pending(number)
  if (existing) return existing
  const revision = JSON.stringify([base, number, updated])
  const earlier = history.get(id)
  if (earlier && earlier.pass > pass) return 'check selection'
  const prior = earlier?.revision === revision ? earlier : undefined
  if (prior?.pass === pass) return 'selection declined'
  if (prior && prior.count >= threshold && pass - prior.pass <= cooldown) return 'selection cooldown'

  const result = policy.inspect({ id, number, updated })
  const raced = pending(number)
  if (raced) return raced
  if (result === 'eligible') {
    changes.set(id, null)
    return
  }
  if (result !== 'declined') return 'check selection'
  const count = (prior?.count ?? 0) + 1
  changes.set(id, { revision, count, pass })
  return count === threshold ? 'selection stalled' : 'selection declined'
}

/** Retry the plan, never an attempted operation. Only a ticket-wide refusal can free a preview slot. */
export function selectTeam(
  snapshot: Batch, catalog: Parameters<typeof planTeam>[1], now: () => number,
  policy: Preflight, pending: Pending,
): ReturnType<typeof planTeam> & { basis?: Basis } {
  const { pass, threshold = 3, cooldown = 3 } = policy
  if (![pass, threshold, cooldown].every(Number.isSafeInteger) || pass < 1 || threshold < 1 || cooldown < 0) {
    const problem = 'check selection settings'
    return { problem, choices: [], held: snapshot.jobs.map(({ number }) => ({ number, reason: problem })) }
  }

  const batch = structuredClone(snapshot), order = structuredClone(catalog)
  const changes: Changes = new Map()
  const inspected = new Set<number>(), skips = new Map<number, string>()
  const pinned = new Map<number, string>()
  let plan = planTeam(batch, order, now())
  if (plan.problem) return plan
  const inputs = (): Basis => ({ batch: structuredClone(batch), pending: new Map(pinned) })
  let basis = inputs()
  for (;;) {
    let retry = false
    for (const job of plan.choices) {
      const { number } = job
      if (job.operation !== 'code' || inspected.has(number)) continue
      inspected.add(number)
      try {
        const reason = check(job, batch.revision, policy, pending, changes)
        if (!reason) continue
        skips.set(number, reason)
        if (reason !== 'selection declined' && reason !== 'selection stalled' && reason !== 'selection cooldown') {
          pinned.set(number, job.worker)
          continue
        }
        // Preserve the ticket in the dependency graph and the full PR footprint.
        batch.issues.find(issue => issue.number === number)!.clear = false
        retry = true
      } catch {
        skips.set(number, 'check selection')
        pinned.set(number, job.worker)
      }
    }
    if (!retry) break
    const used = inputs()
    const next = planTeam(batch, order, now(), pinned)
    if (next.problem) return next
    // An uncertain choice must keep its exact worker, shared debits and intake place.
    if ([...pinned].some(([number, worker]) => !next.choices.some(c => c.number === number && c.worker === worker))) break
    plan = next
    basis = used
  }
  const end = now()
  if (!Number.isSafeInteger(end) || end < batch.observedMs || end >= batch.validUntilMs) {
    return planTeam(snapshot, order, end)
  }
  for (const [id, change] of changes) {
    if (change) policy.history.set(id, change)
    else policy.history.delete(id)
  }
  for (const row of plan.held) row.reason = skips.get(row.number) ?? row.reason
  plan.choices = plan.choices.filter(({ number }) => {
    const reason = skips.get(number)
    if (reason) plan.held.push({ number, reason })
    return !reason
  })
  return { ...plan, basis }
}
