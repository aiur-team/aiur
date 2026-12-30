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
  /** Project the saved start revision and current eligibility of this version. Null means missing evidence. */
  batch?: 'single' | { revision: string, state: 'pending' | 'applied' | 'retired' } | null
}

type Transaction = Parameters<Parameters<QueueWriter['transact']>[1]>[0] & {
  /** Read the current ticket of this work key, or nothing if it has none. */
  ticket(work: string, version: string): RestoreTicket | undefined
  /** Read the protected pre-demotion order with the holds linked to it. Batch-aware hosts label independent holds single. */
  before?(revision: string): Before | undefined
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

type Member = Pick<RestoreRequest, 'work' | 'ticket' | 'restore'>
type Before = { queue: string, revision: string, complete: boolean, order: readonly string[], members: readonly Member[] }

function identity(queue: string, { work, ticket: { scope, ref, generation }, restore: { rank, decision, version } }: Member) {
  const key = JSON.stringify(['restore', scope, ref, generation, version]), id = JSON.stringify([queue, key])
  const digest = createHash('sha256').update(JSON.stringify([id, work, rank, decision])).digest('hex')
  return { key, id, digest }
}

function sameTicket(a: Incarnation, b: Incarnation) {
  return a.scope === b.scope && a.ref === b.ref && a.generation === b.generation
}

function valid(member: Member) {
  const { work, ticket: { scope, ref, generation }, restore: { rank, decision, version } } = member
  return [work, scope, ref, generation, version, decision].every(named) && Number.isSafeInteger(rank) && rank >= 0
}

function sibling(queue: string, original: Member, revision: string, tx: Transaction, allowed: () => boolean) {
  const { work, restore, ticket } = original
  const live = tx.ticket(work, restore.version)
  if (!allowed()) return 'denied'
  if (!live || !named(live.decision) || !live.batch || live.batch === 'single' || live.batch.revision !== revision) return 'unavailable'
  if (live.batch.state === 'retired') return 'leave'
  if (!sameTicket(live, ticket)) return 'unavailable'
  // A different decision is only meaningful after checking the original one against its evidence.
  if (live.ended && (live.ended.rank !== restore.rank || live.ended.decision !== restore.decision)) return 'unavailable'
  if (live.proposal && (!live.ended || !isDeepStrictEqual(live.proposal, restore))) return 'unavailable'
  const { id, key, digest } = identity(queue, original)
  const saved = tx.receipt(id)
  if (!allowed()) return 'denied'
  const effect = saved?.restored
  if (saved && (!live.ended || saved.digest !== digest || saved.queue !== queue || saved.key !== key ||
    !named(saved.actor) || !named(saved.revision) || !effect || !['applied', 'superseded'].includes(effect.outcome) ||
    effect.work !== work || !sameTicket(effect, ticket) || effect.version !== restore.version ||
    effect.decision !== restore.decision)) return 'unavailable'
  const newer = live.decision !== restore.decision
  if (live.batch.state === 'pending') {
    if (effect?.outcome === 'applied') return 'unavailable'
    if (newer) return 'leave'
    return saved ? 'unavailable' : 'pending'
  }
  if (live.batch.state !== 'applied' || live.proposal || effect?.outcome !== 'applied') return 'unavailable'
  return newer ? 'leave' : 'place'
}

// Fill the saved positions once, keeping all other work in its current relative order.
function weave(current: readonly string[], original: readonly string[], returned: Set<string>) {
  const rest = current.filter(work => !returned.has(work))
  const next: string[] = []
  let i = 0
  for (const [rank, work] of original.entries()) {
    if (!returned.has(work)) continue
    while (next.length < rank && i < rest.length) next.push(rest[i++])
    next.push(work)
  }
  return next.concat(rest.slice(i))
}

function restoreOrder(request: RestoreRequest, revision: string | undefined, current: readonly string[], tx: Transaction, allowed: () => boolean) {
  const { queue, work, restore } = request
  if (revision === undefined) return current.filter(other => other !== work).toSpliced(restore.rank, 0, work)
  const before = tx.before?.(revision)
  if (!allowed()) return 'denied'
  if (!before || before.complete !== true || before.queue !== queue || before.revision !== revision ||
    !Array.isArray(before.order) || !Array.isArray(before.members)) return 'unavailable'
  const prior = new Set(before.order), now = new Set(current)
  if (prior.size !== before.order.length || !before.order.every(named) || now.size !== current.length) return 'unavailable'
  const returned = new Set<string>(), seen = new Set<string>(), tickets = new Set<string>()
  for (const member of before.members) {
    const { scope, ref, generation } = member.ticket
    const key = JSON.stringify([scope, ref, generation])
    if (!valid(member) || !prior.has(member.work) || seen.has(member.work) || tickets.has(key)) return 'unavailable'
    seen.add(member.work)
    tickets.add(key)
    if (member.work === work) {
      if (!sameTicket(request.ticket, member.ticket) || !isDeepStrictEqual(member.restore, restore)) return 'unavailable'
    } else {
      const status = sibling(queue, member, revision, tx, allowed)
      if (status === 'leave') continue
      if (status === 'denied' || status === 'unavailable') return status
      if (!now.has(member.work)) return 'unavailable'
      if (status === 'pending') continue
    }
    returned.add(member.work)
  }
  return returned.has(work) ? weave(current, before.order, returned) : 'unavailable'
}

function apply(request: RestoreRequest, tx: Transaction): RestoreResult {
  const { queue, actor, work, ticket: { scope, ref, generation }, restore } = request, { version, rank, decision } = restore
  const allowed = () => tx.actor === actor && tx.allowed(queue) === true
  if (!allowed()) return 'denied'
  // Not bound to the actor, so a second reader finds the result of the first one.
  const { key, id, digest } = identity(queue, request)
  const saved = tx.receipt(id)
  if (!allowed()) return 'denied'
  if (saved) return saved.digest === digest ? structuredClone(saved) : 'conflict'

  const ticket = tx.ticket(work, version)
  if (!allowed()) return 'denied'
  const head = tx.read(queue)
  if (!allowed()) return 'denied'
  if (!ticket || !sameTicket(ticket, request.ticket)) return 'stale'
  // Unknown closure also hides the proposal. Retry that read before declaring the request obsolete.
  const { batch } = ticket
  let revision: string | undefined
  if (batch !== 'single' && (batch !== undefined || tx.before)) {
    if (!batch || !named(batch.revision)) return 'unavailable'
    if (batch.state === 'retired') return 'stale'
    if (batch.state !== 'pending' || !tx.before) return 'unavailable'
    revision = batch.revision
  }
  if (!ticket.ended) return 'stale'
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
  const superseded = ticket.decision !== decision
  if (!superseded && !isDeepStrictEqual(ticket.proposal, restore)) return 'stale'
  const order = restoreOrder(request, revision, head.order, tx, allowed)
  if (typeof order === 'string') return order
  if (!allowed()) return 'denied'
  if (superseded) return note('superseded')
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
    input = { queue, actor, work, ticket: { scope, ref, generation }, restore: { version, rank, decision } }
    if (!named(queue) || !named(actor) || !valid(input)) return 'invalid'
  } catch {
    return 'invalid'
  }
  try {
    return writer.transact<RestoreResult>(input.queue, tx => apply(input, tx))
  } catch {
    return 'unavailable'
  }
}
