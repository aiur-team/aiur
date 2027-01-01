import { isDeepStrictEqual } from 'node:util'
import { commitQueue, type QueueCommit, type QueueReceipt, type QueueWriter } from './commit.ts'
import { editQueue, type QueueStore } from './queue.ts'

type Snapshot = NonNullable<ReturnType<QueueStore['read']>>
type Report = { queue: string, peer: string | null, revision: string, observedMs: number }
type Input = {
  queue: string, actor: string, work: string, peers: readonly string[], nowMs: number, maxAgeMs: number
  reports?: readonly Report[], proposal?: QueueCommit, replay?: true
  /**
   * The refused priority move that this proposal replaces after a new review, exactly as it was saved. Only one of the two can be accepted.
   * Without it a proposal needs a newer queue revision, and it is another edit.
   */
  replaces?: QueueCommit
}

/** One editor's private copy and outbox. Only the shared authority can confirm a hold or release. */
export type ReplicaState = {
  queue: string, actor: string, reports: Report[], copy?: Snapshot
  pending?: QueueCommit, conflict?: boolean, accepted?: QueueReceipt
  /** Refused moves that the pending one replaces, oldest first. A late first send of each can still be accepted, until the queue moves on. */
  replaced?: QueueCommit[]
}

/** An authenticated editor's local store. Serialize syncs per scope. Save durably before returning or throw. */
export type QueueReplica = {
  actor: string
  allowed(queue: string): boolean
  read(id: string): ReplicaState | undefined
  save(id: string, state: ReplicaState): void
}

/** An authenticated queue reader, its revision ordering and an optional authorized writer.
 * Compare opaque revision IDs in this queue. Return a negative number for older or undefined if unknown. */
export type QueueAuthority = QueueStore & {
  actor: string, writer?: QueueWriter
  compare(a: string, b: string): number | undefined
}

type Peer = {
  peer: string, revision: string | null, observedMs: number | null
  state: 'applied' | 'pending' | 'stale' | 'unknown' | 'never reported'
  coverage: 'fresh' | 'stale' | 'unknown'
}

const named = (s: unknown) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()
const time = (n: number) => Number.isSafeInteger(n) && n >= 0

function latest(reports: Report[]) {
  const kept: Report[] = []
  for (const rows of Map.groupBy(reports, row => row.peer).values()) {
    const at = rows.reduce((n, row) => Math.max(n, row.observedMs), 0)
    const claims = new Map<string, Report>()
    for (const row of rows) if (row.observedMs === at) claims.set(row.revision, row)
    kept.push(...claims.values())
  }
  return kept
}

function peerState(peer: string, reports: Report[], input: Input, current?: string, authority?: QueueAuthority): Peer {
  const unknown = { peer, revision: null, observedMs: null, coverage: 'unknown', state: 'unknown' } as const
  const rows = reports.filter(row => row.peer === peer)
  const observedMs = rows[0]?.observedMs
  const unnamed = reports.find(row => row.peer === null)
  if (unnamed && (!rows.length || unnamed.observedMs >= observedMs)) return unknown
  if (!rows.length) return { ...unknown, state: 'never reported' }
  if (observedMs > input.nowMs) return unknown
  const fresh = input.nowMs - observedMs <= input.maxAgeMs
  const revision = rows.length === 1 ? rows[0].revision : null
  const state = !current ? 'unknown' : revision === current ? 'applied' :
    rows.some(row => (authority?.compare(row.revision, current) ?? 0) < 0) ? fresh ? 'pending' : 'stale' : 'unknown'
  return { peer, revision, observedMs, state, coverage: fresh ? 'fresh' : 'stale' }
}

function projection(snapshot: Snapshot) {
  const { queue, revision, order, holds, weights, weeklyBps, groups } = snapshot
  return { queue, revision, order, holds, weights, weeklyBps, ...(groups && { groups }) }
}

function current(state: ReplicaState, authority: QueueAuthority) {
  const { queue, copy, accepted } = state
  try {
    const next = authority.read(queue)
    if (!next || next.queue !== queue) return
    for (const known of [copy?.revision, accepted?.revision]) {
      if (!known || known === next.revision) continue
      const delta = authority.compare(next.revision, known)
      if (delta === undefined || !Number.isFinite(delta) || delta <= 0) return
    }
    if (copy?.revision === next.revision && !isDeepStrictEqual(projection(copy), projection(next))) return
    const check = editQueue({ ...next, key: 'read', preview: true, expected: next.revision },
      { allowed: () => true, read: () => next })
    if (typeof check !== 'string') return structuredClone(next)
  } catch {
    return undefined
  }
}

/** A priority move in the same project, and exactly the same one if it is for the same queue revision. The queue checks its evidence. */
function reviewedAgain(old: QueueCommit, next: QueueCommit) {
  return old.change === 'order' && next.change === 'order' && !!old.priority && old.priority.project === next.priority?.project &&
    (old.expected !== next.expected || isDeepStrictEqual(old.order, next.order))
}

function stage(state: ReplicaState, proposal: QueueCommit, replaces?: QueueCommit) {
  if (!proposal || typeof proposal !== 'object') return 'invalid'
  if (proposal.actor !== state.actor || proposal.queue !== state.queue) return 'denied'
  if (proposal.preview !== false) return 'invalid'
  let replaced: QueueCommit[] | undefined
  if (state.pending) {
    if (!state.conflict) return isDeepStrictEqual(proposal, state.pending) ? undefined : 'conflict'
    const older = [...state.replaced ?? [], state.pending]
    if (older.some(edit => edit.key === proposal.key)) return 'conflict'
    // Another window can have changed the saved move during the review.
    if (replaces ? !isDeepStrictEqual(replaces, state.pending) || !reviewedAgain(state.pending, proposal)
      : proposal.expected === state.pending.expected) return 'conflict'
    replaced = replaces && older
  } else if (replaces) return 'conflict'
  const check = editQueue({ ...proposal, preview: true }, { allowed: () => true, read: () => state.copy })
  if (typeof check === 'string') return check
  state.pending = proposal
  delete state.conflict
  delete state.replaced
  if (replaced) state.replaced = replaced
}

type Transaction = Parameters<Parameters<QueueWriter['transact']>[1]>[0]

/** Ask for the receipt of an edit inside this transaction, and accept nothing. Undefined means that the queue has not accepted it. */
function accepted(edit: QueueCommit, tx: Transaction) {
  let fresh = false
  const answer = commitQueue(edit, { transact: (_, decide) => decide({
    actor: tx.actor, nextRevision: tx.nextRevision, allowed: name => tx.allowed(name), read: name => tx.read(name), receipt: id => tx.receipt(id),
    priorities: (project, work) => tx.priorities?.(project, work), save() { fresh = true },
  }) })
  return fresh || answer === 'conflict' || answer === 'invalid' ? undefined : answer
}

function submit(state: ReplicaState, writer?: QueueWriter) {
  const { pending, conflict } = state
  if (!pending) return
  // Only a priority move can be refused and still be accepted later, because its evidence can change while the queue stays the same.
  if (conflict && (!writer || !pending.priority)) return 'conflict'
  if (!writer) return 'pending-local'
  const older = [...state.replaced ?? [], ...(conflict ? [pending] : [])]
  // A delayed answer from a different transaction cannot settle this proposal.
  let decision: ReturnType<typeof commitQueue> | undefined, late: QueueReceipt | undefined, open = older
  const reply = commitQueue(pending, {
    transact: (queue, decide) => writer.transact(queue, tx => {
      const answer = () => {
        // In one transaction with the new move, so that the queue never accepts both.
        for (const edit of older) {
          const found = accepted(edit, tx)
          if (typeof found === 'object') late = structuredClone(found)
          if (found) return typeof found === 'object' ? 'conflict' : found
        }
        open = older.filter(edit => edit.expected === tx.read(queue)?.revision)
        return conflict ? 'conflict' : decide(tx)
      }
      const result = answer()
      decision = structuredClone(result)
      return result
    }),
  })
  if (reply === 'denied') return reply
  if (reply === 'unavailable' || !isDeepStrictEqual(reply, decision)) return 'pending-local'
  const receipt = late ?? (typeof reply === 'object' ? reply : undefined)
  delete state.replaced
  if (receipt || reply === 'invalid') {
    delete state.pending
    delete state.conflict
  }
  if (receipt) {
    state.accepted = receipt
    return receipt
  }
  if (reply === 'conflict') state.conflict = true
  // An invalid move ends alone. The one before it waits again.
  else if (open.length) Object.assign(state, { pending: open.at(-1), conflict: true })
  const rest = open.filter(edit => edit !== state.pending)
  if (rest.length) state.replaced = rest
  return reply
}

function valid(row: Report, queue: string) {
  return row && row.queue === queue && (row.peer === null || named(row.peer)) && named(row.revision) && time(row.observedMs)
}

/**
 * Save a reviewed edit locally. Set replay to send the stored proposal once through the queue writer. After a conflict, replay only asks
 * whether a late send of a priority move was accepted after all. The receipt can then be that of a move which a later review replaced.
 * The current authority alone supplies head and hold eligibility. Peer times refer to observation in
 * milliseconds, never arrival. Free means no queue hold. Ticket readiness and tracker writes need separate checks.
 */
export function syncQueue(input: Input, local: QueueReplica, authority?: QueueAuthority) {
  if (!input) return 'invalid'
  const { queue, actor, work, peers, reports = [], proposal, replay, replaces } = input
  if (!named(queue) || !named(actor) || !named(work) || !time(input.nowMs) || !time(input.maxAgeMs) ||
      !Array.isArray(peers) || !peers.every(named) || !Array.isArray(reports) || !reports.every(row => valid(row, queue)) ||
      (replay !== undefined && replay !== true)) return 'invalid'
  const id = JSON.stringify([queue, actor])
  const allowed = () => local.actor === actor && local.allowed(queue) === true &&
    (!authority || (authority.actor === actor && authority.allowed(queue) === true))
  try {
    if (!allowed()) return 'denied'
    let prev = local.read(id)
    const state: ReplicaState = prev ? structuredClone(prev) : { queue, actor, reports: [] }
    if (!allowed() || state.queue !== queue || state.actor !== actor ||
        (state.pending && (state.pending.queue !== queue || state.pending.actor !== actor))) return 'denied'
    // A skewed clock invalidates this reading without masking later reports across restarts.
    const visible = latest([...state.reports, ...reports])
    state.reports = reports.some(row => row.observedMs > input.nowMs)
      ? latest([...state.reports, ...reports.filter(row => row.observedMs <= input.nowMs)])
      : visible
    if (proposal !== undefined) {
      if (!state.copy && authority) state.copy = current(state, authority)
      const error = stage(state, structuredClone(proposal), replaces)
      if (error) return error
      if (!allowed()) return 'denied'
      prev = structuredClone(state)
      local.save(id, prev)
    }
    if (!allowed()) return 'denied'
    const submission = submit(state, replay ? authority?.writer : undefined)
    if (!allowed()) return 'denied'
    const fresh = authority && current(state, authority)
    if (!allowed()) return 'denied'
    if (fresh) {
      state.copy = fresh
      delete state.accepted
    }
    const head = fresh && projection(fresh)
    const eligibility = !fresh || !Object.hasOwn(fresh.projects, work) ? 'unknown' :
      fresh.holds.includes(work) ? 'held' : 'free'
    const rows = [...new Set(peers)].map(peer => peerState(peer, visible, input, head?.revision, authority))
    if (!allowed()) return 'denied'
    if (!isDeepStrictEqual(prev, state)) {
      local.save(id, structuredClone(state))
      if (!allowed()) return 'denied'
    }
    return { head, eligibility, peers: rows, pending: state.pending, submission } as const
  } catch {
    return 'unavailable'
  }
}
