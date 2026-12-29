import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { commitQueue, type QueueReceipt, type QueueWriter, type RestoredRank } from './commit.ts'

type Incarnation = { scope: string, ref: string, generation: string }
type Saved = { rank: number, decision: string }

/** A proposal of Ticket Handling for one work key. `restore` is exactly what `checkDeferrals` returned. */
export type RestoreRequest = {
  queue: string, actor: string, work: string, ticket: Incarnation, restore: Saved & { version: string }
}

/** The ticket behind a work key, read under the queue lock. */
export type RestoreTicket = Incarnation & {
  /** The last decision of a person or a policy about the rank. */
  decision: string
  /** The rank and decision that the ended hold with the requested version had saved. */
  ended?: Saved
  /** The answer of `currentProposal` now. */
  proposal?: RestoreRequest['restore']
}

type Transaction = Parameters<Parameters<QueueWriter['transact']>[1]>[0] & {
  /** Read the current ticket of this work key, or nothing if it has none. */
  ticket(work: string, version: string): RestoreTicket | undefined
  /** Save a receipt alone. The queue keeps its document and its revision. */
  note(id: string, receipt: QueueReceipt): void
}

/**
 * The writer of `commitQueue`, whose lock also covers the ticket record. When it saves a receipt with an `applied` rank, it also
 * saves that identity, version and decision as `priority.applied` of the ticket, in the same step. If the callback throws, save nothing.
 * One such writer also serves `commitQueue`. A saved receipt is trusted, so only this writer may change or remove one.
 */
export type RestoreWriter = {
  transact<T extends RestoreResult>(queue: string, decide: (tx: Transaction) => T): T
}

/** `stale` is not the current proposal. Do not send it again. Follow the next check of the ticket. */
export type RestoreResult = QueueReceipt | 'invalid' | 'conflict' | 'denied' | 'stale' | 'unavailable'

const named = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

function apply(request: RestoreRequest, tx: Transaction): RestoreResult {
  const { queue, actor, work, ticket: { scope, ref, generation }, restore } = request, { version, rank, decision } = restore
  const allowed = () => tx.actor === actor && tx.allowed(queue) === true
  if (!allowed()) return 'denied'
  // Not bound to the actor, so a second reader finds the result of the first one.
  const key = JSON.stringify(['restore', scope, ref, generation, version]), id = JSON.stringify([queue, key])
  const digest = createHash('sha256').update(JSON.stringify([id, work, rank, decision])).digest('hex')
  const saved = tx.receipt(id)
  if (!allowed()) return 'denied'
  if (saved) return saved.digest === digest ? structuredClone(saved) : 'conflict'

  const ticket = tx.ticket(work, version)
  if (!allowed()) return 'denied'
  const head = tx.read(queue)
  if (!allowed()) return 'denied'
  if (!ticket || ticket.scope !== scope || ticket.ref !== ref || ticket.generation !== generation || !ticket.ended) return 'stale'
  if (ticket.ended.rank !== rank || ticket.ended.decision !== decision) return 'conflict'
  if (!head || head.queue !== queue || !head.order.includes(work)) return 'conflict'
  // An unreadable value would look like a newer decision or stamp a useless receipt, and a receipt is final.
  if (!named(ticket.decision) || !named(head.revision)) return 'unavailable'
  const receipt = (outcome: RestoredRank['outcome'], revision: string): QueueReceipt =>
    ({ queue, actor, key, digest, revision, restored: { outcome, work, scope, ref, generation, version, decision } })
  const note = (outcome: RestoredRank['outcome']) => {
    const kept = receipt(outcome, head.revision)
    tx.note(id, kept)
    return structuredClone(kept)
  }
  // The place of the ticket proves nothing. Only the decision shows whether its old rank still counts.
  if (ticket.decision !== decision) return note('superseded')
  if (!isDeepStrictEqual(ticket.proposal, restore)) return 'stale'
  const order = head.order.filter(other => other !== work).toSpliced(rank, 0, work)
  // The queue can be shorter now than the old rank.
  if (isDeepStrictEqual(order, head.order)) return note('applied')
  const { holds, weights, weeklyBps } = head
  const result = commitQueue({ queue, actor, key, expected: head.revision, preview: false, change: 'order', order, holds, weights, weeklyBps }, {
    transact: (_, decide) => decide({
      get actor() { return tx.actor }, get nextRevision() { return tx.nextRevision },
      allowed: name => tx.allowed(name), read: () => head, receipt: () => undefined,
      save: (_id, next, { revision }) => tx.save(id, next, receipt('applied', revision)),
    }),
  })
  // The outer transaction must fail too, or it could keep half of an interrupted save.
  if (result === 'unavailable') throw Error('not saved')
  return typeof result === 'object' ? receipt('applied', result.revision) : result
}

/**
 * Put a ticket back at the rank that it had before a hold, once, under the lock of the queue. It never starts work and
 * changes no hold, weight or share. Send the original request again after `unavailable`. Its receipt answers first, also if the
 * queue moved on. A newer decision is recorded as `superseded` and moves nothing.
 */
export function restoreRank(request: RestoreRequest, writer: RestoreWriter): RestoreResult {
  let input: RestoreRequest
  try {
    const { queue, actor, work, ticket: { scope, ref, generation }, restore: { version, rank, decision } } = request
    if (![queue, actor, work, scope, ref, generation, version, decision].every(named) || !Number.isSafeInteger(rank) || rank < 0) return 'invalid'
    input = { queue, actor, work, ticket: { scope, ref, generation }, restore: { version, rank, decision } }
  } catch {
    return 'invalid'
  }
  try {
    return writer.transact<RestoreResult>(input.queue, tx => apply(input, tx))
  } catch {
    return 'unavailable'
  }
}
