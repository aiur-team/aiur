import { isDeepStrictEqual as same } from 'node:util'
import { mayStartStep, reviewerKey, type ReviewGrant, type ReviewHandoff, type TicketJournal } from '../group-tickets/src/reconcile.ts'
import { reviewRound, type ReviewInput } from '../group-workflow/round.ts'
import { planAction } from './plan.ts'

type Pull = ReviewHandoff['pull']
type Scope = Pick<ReviewHandoff, 'repoId' | 'scope' | 'ref' | 'generation'>
type Repair = { kind: 'repair', attempt: string, wait: string, step: string, finding: string, notification: string }

/** One authenticated occurrence. A repair names the precise finding and the writer's saved wait. */
export type ReviewSignal = Scope & { origin: string, signalId: string, pull: Pull } &
  ({ kind: 'review', round: number } | Repair)

/** Fresh authorized facts for one ticket. A posted finding must have a verified publication receipt. */
export type ReviewSnapshot = {
  enabled: boolean, complete: boolean, ticket: TicketJournal, writer: Parameters<typeof reviewerKey>[1]
  review: ReviewInput | null, reviewer: ReviewGrant | null
}

type Work = { kind: 'review', handoff: ReviewHandoff, change: string, feedback: string } |
  (Repair & { actor: string, claimGeneration: string, pull: Pull })
type Order = { key: string, work: Work }
type Receipt = { key: string, attempt: string }

/** Persist in the existing project store. A null receipt is an unresolved destination, never a retry. */
export type ReviewLedger = {
  observations: Map<string, { signal: ReviewSignal, key: string }>
  receipts: Map<string, { work: Work, receipt: Receipt | null }>
}

/** One project authority. The destination owns admission and the attempt, including after a lost reply. */
export interface ReviewHost {
  /** Authorize the read and serialize changes. Commit synchronously before returning the callback result. */
  transact<T>(signal: ReviewSignal, apply: (ledger: ReviewLedger, fresh: ReviewSnapshot) => T): T
  /** Recheck under the destination lock before admission. Return refused only when no effect can follow, except as `booksRepairOnce` allows. */
  admit(order: Order, recheck: (fresh: ReviewSnapshot) => boolean): Promise<Receipt | 'refused' | null>
  /** Inspect only the exact operation. Never start, redirect or infer success from absence. */
  lookup(key: string): Promise<Receipt | null>
  /**
   * Set only if `admit` books a repair at most once per `order.key`, for every caller and step, even if one resumes late.
   * It must keep the first saved details and deadline, return that booking to later callers, and check the
   * work, rights, holds and deadline under the lock that books. A later signal then finishes a lost repair.
   * Return `null`, not `refused`, while a saved offer can still be booked. If another caller books after
   * a refusal, return that booking to the next signal. Call `recheck` also when you return an earlier booking.
   * Without this promise, a lost repair stays pending for a person.
   */
  booksRepairOnce?: boolean
}

const text = (s: unknown): s is string => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()

// The same publisher receipt cannot stand for findings originating in two different rounds.
function distinctOrigins(previous: ReviewInput['previous']) {
  const owners = new Map<string, number>()
  for (const [index, round] of previous.entries()) {
    for (const row of round.observed) {
      if (row.publication !== 'posted') continue
      if (owners.has(row.comment) && owners.get(row.comment) !== index) return false
      owners.set(row.comment, index)
    }
  }
  return true
}

function request(event: ReviewSignal, view: ReviewSnapshot): Work | 'human' | undefined {
  const { ticket, writer, review, reviewer } = view
  const { scope, repoId, ref, generation, pull } = event
  if (view.enabled !== true || view.complete !== true || !writer ||
      ![scope, repoId, ref, generation, pull.id, pull.base, pull.head].every(text) ||
      ticket.repoId !== repoId || writer.repoId !== repoId || ticket.scope !== scope ||
      ticket.ref !== ref || ticket.generation !== generation) return

  if (event.kind === 'repair') {
    const { wait, finding, attempt, step, notification } = event
    const { actor, claimGeneration } = writer
    const notice = ticket.notifications.get(notification)
    if (!text(claimGeneration) || !text(notification) || notice?.kind !== 'repair' ||
        notice.attempt !== attempt || notice.wait !== wait || notice.writer !== actor ||
        notice.claimGeneration !== claimGeneration || !same(notice.pull, pull) ||
        !notice.findings.includes(finding)) return
    const wake = { kind: 'wake' as const, scope, ref, generation, actor, claimGeneration, pull, wait, finding, attempt, step }
    if (!mayStartStep(ticket, writer, wake)) return
    return { kind: 'repair', wait, finding, attempt, step, notification, actor, claimGeneration, pull }
  }

  if (event.kind !== 'review' || !review?.current) return
  const target = review.current.target
  if (target.repoId !== repoId || target.scope !== scope || target.generation !== generation ||
      target.ref !== ref || target.round !== event.round || !same(target.pull, pull) ||
      target.writer !== writer.actor || target.claimGeneration !== writer.claimGeneration) return
  const round = reviewRound(review)
  if (round.status === 'held' || !distinctOrigins(review.previous)) return
  if (round.status === 'human') {
    if (writer.scope === scope && writer.ref === ref && writer.generation === generation &&
        Number.isSafeInteger(writer.expiresAtMs) && Number.isSafeInteger(ticket.atMs) &&
        ticket.atMs >= 0 && ticket.atMs < writer.expiresAtMs && ticket.publishedHead === pull.head &&
        writer.actions.includes('requestReview')) return 'human'
    return
  }
  const { handoff } = round
  if (!reviewer || reviewerKey(ticket, writer, reviewer, handoff, reviewer.handoff) !== handoff.key) return
  return { kind: 'review', handoff, change: review.current.change, feedback: review.current.feedback }
}

function keysFor(signal: ReviewSignal, view: ReviewSnapshot, revision: string) {
  const { origin, signalId, scope, repoId, ref, generation, pull, kind } = signal
  const keys = planAction({
    scope: JSON.stringify([scope, repoId]), subject: JSON.stringify([ref, generation, pull.id]),
    target: kind, revision, rule: { name: kind }, origin, signalId, enabled: true,
    windowUtcMs: 0, occurredMs: view.ticket.atMs,
  })
  if (typeof keys !== 'string') return keys
}

function plan(signal: ReviewSignal, view: ReviewSnapshot) {
  const work = request(signal, view)
  if (!work || work === 'human') return work
  const keys = keysFor(signal, view, work.kind === 'review' ? work.handoff.key : work.notification)
  if (!keys) return
  const prior = work.kind === 'review' && view.review ? view.review.previous.map(({ handoff, change, attempt }) =>
    ({ handoff, change, attempt })) : []
  return { occurrence: keys.occurrenceId, order: { key: keys.operationKey, work }, prior }
}

// Even a consistent report and stop can belong to a different ticket's worker.
function matchesHistory(signal: ReviewSignal, view: ReviewSnapshot, receipts: ReviewLedger['receipts']) {
  if (signal.kind !== 'review') return true
  return view.review?.previous.every(({ handoff, change, attempt }) => {
    const keys = keysFor(signal, view, handoff.key)
    if (!keys) return false
    const saved = receipts.get(keys.operationKey)
    return saved?.work.kind === 'review' && saved.receipt?.key === keys.operationKey &&
      saved.receipt?.attempt === attempt && saved.work.change === change && same(saved.work.handoff, handoff)
  })
}

/**
 * Recheck an admitted review before delivering context or starting a turn.
 * Supply the original signal and receipt with a fresh, consistent read of the owners.
 * Runner checks the session and spending limits separately.
 */
export function mayDispatchReview(signal: ReviewSignal, receipt: Receipt, view: ReviewSnapshot, ledger: ReviewLedger): boolean {
  return admitted('review', signal, receipt, view, ledger)
}

function admitted(kind: Work['kind'], signal: ReviewSignal, receipt: Receipt, view: ReviewSnapshot, ledger: ReviewLedger) {
  try {
    const current = plan(signal, view), { key } = receipt, saved = ledger.receipts.get(key)
    return signal.kind === kind && text(receipt.attempt) && !!current && current !== 'human' &&
      current.order.key === key && !!saved && same(saved.receipt, receipt) && covers(saved.work, current.order.work) &&
      same(ledger.observations.get(current.occurrence), { signal, key }) && matchesHistory(signal, view, ledger.receipts) === true
  } catch {
    return false
  }
}

const held = { status: 'held' } as const
const pending = { status: 'pending' } as const

// One parked writer can take additional findings on the same authorized wait.
function covers(saved: Work, next: Work) {
  if (saved.kind === 'repair' && next.kind === 'repair') return same(saved, { ...next, finding: saved.finding })
  return same(saved, next)
}

function begin(signal: ReviewSignal, host: ReviewHost) {
  return host.transact(signal, ({ observations, receipts }, view) => {
    const planned = plan(signal, view)
    if (!planned || !matchesHistory(signal, view, receipts)) return held
    if (planned === 'human') return { status: 'human' } as const
    const { occurrence, order } = planned
    const record = { signal, key: order.key }
    if (observations.has(occurrence) && !same(observations.get(occurrence), record)) return held
    const prior = receipts.get(order.key)
    if (prior && !covers(prior.work, order.work)) return held
    observations.set(occurrence, structuredClone(record))
    const existing = prior?.receipt
    if (existing) {
      if (existing.key !== order.key || !text(existing.attempt)) return pending
      return { status: 'recovered', receipt: { key: order.key, attempt: existing.attempt } } as const
    }
    if (!prior) receipts.set(order.key, { work: structuredClone(order.work), receipt: null })
    return { status: 'check', planned, fresh: !prior } as const
  })
}

/**
 * Reconcile one readiness or feedback signal, including a complete catch-up read.
 * A receipt confirms admission only. Neither an observation nor a lost reply proves a worker ran.
 */
export async function reviewPass(input: ReviewSignal, host: ReviewHost) {
  try {
    const signal = structuredClone(input)
    if (!text(signal.origin) || !text(signal.signalId)) return held
    const start = begin(signal, host)
    if (start.status !== 'check') return start
    const { order, occurrence } = start.planned
    const { key } = order
    let checked = false
    const recheck = (view: ReviewSnapshot) => {
      checked = same(plan(signal, view), start.planned)
      return checked
    }
    const once = order.work.kind === 'repair' && host.booksRepairOnce === true
    const found = start.fresh ? null : await host.lookup(key)
    const booking = !found && (start.fresh || once)
    const reply = booking ? await host.admit(structuredClone(order), recheck) : found
    if (!reply || (booking && reply !== 'refused' && !checked)) return pending
    return host.transact(signal, ({ observations, receipts }, view) => {
      const row = receipts.get(key)
      if (!row || !covers(row.work, order.work) || !same(observations.get(occurrence), { signal, key })) return pending
      const existing = row.receipt
      if (reply === 'refused') {
        if (booking && existing === null) receipts.delete(key)
        return held
      }
      if (reply.key !== key || !text(reply.attempt) || (existing && !same(existing, reply))) return pending
      const receipt = { key, attempt: reply.attempt }
      row.receipt = receipt
      if (!recheck(view) || !matchesHistory(signal, view, receipts)) return held
      return { status: booking ? 'accepted' : 'recovered', receipt: structuredClone(receipt) } as const
    })
  } catch {
    return pending
  }
}

/**
 * Recheck an admitted repair before telling its waiting writer. Never use it to start a reviewer.
 * Supply the original signal and receipt with a fresh, consistent read under the delivery lock.
 * The recipient is the attempt in `signal`. `receipt.attempt` names only the repair admission.
 * @returns Whether this finding may still be sent. An earlier delivery stays with the listener.
 */
export function mayDispatchRepair(signal: ReviewSignal, receipt: Receipt, view: ReviewSnapshot, ledger: ReviewLedger): boolean {
  return admitted('repair', signal, receipt, view, ledger)
}
