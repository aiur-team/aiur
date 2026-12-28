import { isDeepStrictEqual } from 'node:util'
import { commitQueue, type QueueCommit, type QueueReceipt, type QueueWriter } from './commit.ts'
import { editQueue, type QueueStore } from './queue.ts'

type Snapshot = NonNullable<ReturnType<QueueStore['read']>>
type Report = { queue: string, peer: string | null, revision: string, observedMs: number }
type Input = {
  queue: string, actor: string, work: string, peers: readonly string[], nowMs: number, maxAgeMs: number
  reports?: readonly Report[], proposal?: QueueCommit, replay?: true
}

/** One editor's private copy and outbox. Only the shared authority can confirm a hold or release. */
export type ReplicaState = {
  queue: string, actor: string, reports: Report[], copy?: Snapshot
  pending?: QueueCommit, conflict?: boolean, accepted?: QueueReceipt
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

function stage(state: ReplicaState, proposal: QueueCommit) {
  if (!proposal || typeof proposal !== 'object') return 'invalid'
  if (proposal.actor !== state.actor || proposal.queue !== state.queue) return 'denied'
  if (proposal.preview !== false) return 'invalid'
  if (state.pending) {
    if (!state.conflict) return isDeepStrictEqual(proposal, state.pending) ? undefined : 'conflict'
    if (proposal.key === state.pending.key || proposal.expected === state.pending.expected) return 'conflict'
  }
  const check = editQueue({ ...proposal, preview: true }, { allowed: () => true, read: () => state.copy })
  if (typeof check === 'string') return check
  state.pending = proposal
  delete state.conflict
}

function submit(state: ReplicaState, writer?: QueueWriter) {
  if (!state.pending) return
  if (state.conflict) return 'conflict'
  if (!writer) return 'pending-local'
  // A delayed answer from a different transaction cannot settle this proposal.
  let decision: ReturnType<typeof commitQueue> | undefined
  const reply = commitQueue(state.pending, {
    transact: (queue, decide) => writer.transact(queue, tx => {
      const result = decide(tx)
      decision = structuredClone(result)
      return result
    }),
  })
  if (reply === 'denied') return reply
  if (reply === 'unavailable' || !isDeepStrictEqual(reply, decision)) return 'pending-local'
  if (reply === 'conflict') state.conflict = true
  else {
    if (typeof reply === 'object') state.accepted = reply
    delete state.pending
  }
  return reply
}

function valid(row: Report, queue: string) {
  return row && row.queue === queue && (row.peer === null || named(row.peer)) && named(row.revision) && time(row.observedMs)
}

/**
 * Save a reviewed edit locally. Set replay to send the stored proposal once through the queue writer.
 * The current authority alone supplies head and hold eligibility. Peer times refer to observation in
 * milliseconds, never arrival. Free means no queue hold. Ticket readiness and tracker writes need separate checks.
 */
export function syncQueue(input: Input, local: QueueReplica, authority?: QueueAuthority) {
  if (!input) return 'invalid'
  const { queue, actor, work, peers, reports = [], proposal, replay } = input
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
      const error = stage(state, structuredClone(proposal))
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
