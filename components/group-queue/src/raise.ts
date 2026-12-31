import { commitQueue, type QueueWriter } from './commit.ts'
import { editQueue } from './queue.ts'

type Writer = Parameters<Parameters<QueueWriter['transact']>[1]>[0]
type Change = Parameters<Writer['save']>
type Head = NonNullable<ReturnType<Writer['read']>>
type Occurrence = { project: string, key: string }
type Effect = Occurrence & { outcome: 'applied' | 'superseded' }

/** Supply only the location and Tickets' exact repair key. The writer authenticates the actor. */
export type RaiseRequest = Occurrence & { queue: string, actor: string }

/** The writer reads the ticket, runs repair and checks the current policy under the queue lock. */
export type RaiseReview = {
  project: string, queue: string, revision: string, work: string, generation: string
  repair: { state: 'open', key: string, confirmed: boolean } |
    { state: 'unknown' | 'unresolved' | 'restored' | 'settled' | 'ended' }
  /** Only explicit decisions on this work advance this stamp. A neighbour moving past it does not. */
  atOpen: string, explicit: string
  /** Hold includes a ticket hold. Ordered preserves a standing instruction even if it predates the failure. */
  policy: 'allow' | 'hold' | 'ordered', maxPlaces: number, reason: string
}

/** Answers disclose no private receipt. Held work may be reconsidered from fresh facts. */
export type RaiseResult = Effect['outcome'] | 'held' | 'invalid' | 'stale' | 'conflict' | 'denied' | 'unavailable'

type Transaction = Omit<Writer, 'save'> & {
  /** Current grant generation for both the occurrence and the queue. Missing permission denies even replay. */
  grant(project: string, key: string): string | undefined
  /** One protected record across queues and logins. Null means confirmed absence. Undefined means unknown. */
  effect(project: string, key: string): Effect | null | undefined
  review(project: string, key: string): RaiseReview | undefined
  /** Save the effect together with any normal queue write, including its priority changes and private receipt. */
  saveRaise(effect: Effect, change?: Change): void
}

/**
 * Extend the existing queue lock to cover this project's occurrence, policy, decisions and current grants.
 * Serialize competing requests even across a queue move. Roll back on exceptions.
 */
export type RaiseWriter = {
  transact(queue: string, decide: (tx: Transaction) => RaiseResult): RaiseResult
}

const named = (s: unknown): s is string => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()

function plan(head: Head, review: RaiseReview, tx: Transaction) {
  const { work, project, generation, maxPlaces, explicit, atOpen, policy, reason } = review
  if (![work, generation, explicit, atOpen, reason].every(named) ||
      !Number.isSafeInteger(maxPlaces) || maxPlaces < 1 || !['allow', 'hold', 'ordered'].includes(policy)) return 'unavailable'
  const local = head.order.filter(key => head.projects[key] === project)
  const from = local.indexOf(work)
  if (from < 0) return 'conflict'
  if (policy === 'hold' || head.holds.includes(work)) return 'held'

  const keep = policy === 'ordered' || explicit !== atOpen
  const to = keep ? from : Math.max(0, from - maxPlaces)
  const moved = local.slice(to, from + 1)
  if (moved.some(k => head.holds.includes(k))) return 'held'
  const members = head.groups?.byWork
  if (from !== to && members && moved.some(k => Object.hasOwn(members, k))) return 'conflict'

  const rows = tx.priorities?.(project, moved)
  if (!Array.isArray(rows) || rows.length !== moved.length) return 'unavailable'
  const byWork = new Map(rows.map(row => [row.work, row]))
  for (const key of moved) {
    const row = byWork.get(key)
    if (!row || row.project !== project || ![row.generation, row.decision, row.setter].every(named)) return 'unavailable'
  }
  if (byWork.get(work)?.generation !== generation) return 'stale'
  if (keep) return 'superseded'
  if (to === from) return 'applied'

  local.splice(from, 1)
  local.splice(to, 0, work)
  let slot = 0
  const order = head.order.map(k => head.projects[k] === project ? local[slot++] : k)
  const prior = Object.fromEntries(rows.map(row => [row.work, { generation: row.generation, decision: row.decision }]))
  return { order, priority: { project, prior, reason } }
}

function raise({ queue, actor, project, key }: RaiseRequest, tx: Transaction): RaiseResult {
  const authorized = () => tx.actor === actor && tx.allowed(queue) === true
  if (!authorized()) return 'denied'
  const grant = tx.grant(project, key)
  const allowed = () => authorized() && named(grant) && tx.grant(project, key) === grant
  if (!allowed()) return 'denied'
  const saved = tx.effect(project, key)
  if (!allowed()) return 'denied'
  if (saved !== null) {
    if (!saved || saved.project !== project || saved.key !== key) return 'unavailable'
    return saved.outcome === 'applied' || saved.outcome === 'superseded' ? saved.outcome : 'unavailable'
  }

  const review = tx.review(project, key)
  if (!allowed()) return 'denied'
  if (!review || review.project !== project || review.queue !== queue ||
      review.repair.state === 'unknown' || review.repair.state === 'unresolved') return 'unavailable'
  if (review.repair.state !== 'open' || review.repair.key !== key || review.repair.confirmed !== true) return 'stale'

  const head = tx.read(queue)
  if (!allowed()) return 'denied'
  if (!head || head.queue !== queue || head.revision !== review.revision) return 'conflict'
  const { revision: expected } = head
  const check = editQueue({ ...head, key, expected, preview: true }, { allowed, read: () => head })
  if (typeof check === 'string') return check
  const proposal = plan(head, review, tx)
  if (!allowed()) return 'denied'
  if (typeof proposal === 'string') {
    if (proposal === 'applied' || proposal === 'superseded') tx.saveRaise({ project, key, outcome: proposal })
    return proposal
  }

  return saveOrder(tx, { queue, actor, project, key }, head, proposal, allowed)
}

function saveOrder(tx: Transaction, request: RaiseRequest, head: Head,
  proposal: Exclude<ReturnType<typeof plan>, string>, allowed: () => boolean): RaiseResult {
  const { project, key, queue, actor } = request
  const { revision: expected, holds, weights, weeklyBps, groups } = head
  // Stage the ordinary edit first. Only the outer transaction may save either half.
  let change: Change | undefined
  const result = commitQueue({
    queue, actor, expected, key: JSON.stringify(['raise', project, key, tx.nextRevision]),
    change: 'order', preview: false, holds, weights, weeklyBps, groups, ...proposal,
  }, {
    transact: (_, decide) => decide({
      get actor() { return tx.actor }, nextRevision: tx.nextRevision, allowed,
      read: () => head, receipt: id => tx.receipt(id),
      priorities: (scope, keys) => tx.priorities?.(scope, keys),
      save: (...args) => { change = args },
    }),
  })
  if (!allowed()) return 'denied'
  if (typeof result === 'string') return result
  if (!change) return 'conflict'
  tx.saveRaise({ project, key, outcome: 'applied' }, change)
  return 'applied'
}

/**
 * Raise one confirmed repair by at most the approved number of project slots. Even at rank zero,
 * consume the occurrence once. On a lost reply retry with the same project and key under current access.
 */
export function raiseRepair(request: RaiseRequest, writer: RaiseWriter): RaiseResult {
  try {
    const { project, queue, key, actor } = request
    if (![project, queue, key, actor].every(named)) return 'invalid'
    return writer.transact(queue, tx => raise({ project, queue, key, actor }, tx))
  } catch {
    return 'unavailable'
  }
}
