import { isDeepStrictEqual } from 'node:util'
import { commitQueue, type QueueWriter } from '../../group-queue/src/commit.ts'
import { readQueueGroups, previewGroupMove, type QueueStore } from '../../group-queue/src/queue.ts'
import { projectPriority, type PriorityScope } from '../../build-activity-board/src/priority.ts'
import type { Move, Outcome, PriorityRow, QueueRead } from './build-priority-data.ts'

type Pin = { actor: string, project: string, queueRevision: string, expiresAtMs: number }
type Grant<S> = Pick<PriorityScope, 'queue'|'members'|'groups'> & { stamp: S, editable: boolean }

/**
 * The server authenticates the caller and supplies the full public Build stamp and its exact admission bindings.
 * Return null on loss. Change the stamp on any binding or grant change. Keep current() safe under the queue lock.
 */
export type PriorityOwner<S extends Pin> = {
  current(): Grant<S> | null
  now(): number
  store: QueueStore
  writer?: QueueWriter
}

const named = (value: string) => typeof value === 'string' && !!value.trim()

function live<S extends Pin>(host: PriorityOwner<S>, pin: Grant<S>) {
  const current = host.current(), now = host.now()
  return Number.isSafeInteger(now) && now >= 0 && now < pin.stamp.expiresAtMs && isDeepStrictEqual(pin, current)
}

function load<S extends Pin>(host: PriorityOwner<S>) {
  const pin = structuredClone(host.current())
  if (!pin) return 'denied'
  const { stamp, queue } = pin
  if (![queue, stamp.actor, stamp.project, stamp.queueRevision].every(named) ||
      !Number.isSafeInteger(stamp.expiresAtMs) || !live(host, pin) || host.store.allowed(queue) !== true) return 'denied'
  const head = host.store.read(queue)
  if (!head || head.queue !== queue || head.revision !== stamp.queueRevision) return 'conflict'
  const project = stamp.project
  const keys = [...head.order,...head.holds]
  if (keys.some(key=>!Object.hasOwn(head.projects,key))) return 'denied'
  const scope = { queue, project, expected:stamp.queueRevision }
  const page = readQueueGroups(scope, { allowed:q=>host.store.allowed(q), read:()=>head })
  if (typeof page === 'string') return page
  const holds = head.holds.filter(key=>head.projects[key] === project)
  const rows = projectPriority({ ...pin, project, revision:stamp.queueRevision },page,holds)
  if (!rows || !live(host,pin) || host.store.allowed(queue) !== true) return 'denied'
  const complete = page.order.length === head.order.length && holds.length === head.holds.length
  return { pin, head, rows, scope, complete }
}

// UI destinations are ranks. The Queue owner accepts a canonical insertion boundary.
function startOf(rows: readonly PriorityRow[], rank: number) {
  let offset = 0
  for (let i = 0; i < rank; i++) offset += rows[i].group?.members.length ?? 1
  return offset
}

/**
 * Connect one authorized Build view to its Queue owner. Read returns only scoped display rows.
 * Move rechecks the original view and grant, then submits a single order change through commitQueue.
 * A receipt acknowledges a revision. Rebuild the planning projection from the owner before displaying it.
 */
export function priorityQueue<S extends Pin>(host: PriorityOwner<S>) {
  function read(): QueueRead<S> | null {
    try {
      const saved = load(host)
      if (typeof saved === 'string') return null
      const { pin, rows } = saved
      return { stamp: pin.stamp, editable: saved.complete && pin.editable === true && !!host.writer, rows }
    } catch { return null }
  }

  function move(input: Move<S>): Outcome {
    try {
      const writer = host.writer
      if (!writer) return 'denied'
      const { stamp, key, id, generation, to } = input
      const saved = load(host)
      if (typeof saved === 'string') return saved
      const { pin, head, rows, scope, complete } = saved
      if (!complete || pin.editable !== true) return 'denied'
      if (!isDeepStrictEqual(pin.stamp, stamp)) return 'conflict'
      const from = rows.findIndex(row => row.id === id && row.generation === generation && !!row.group === (input.group === true))
      if (from < 0 || from === to || !Number.isSafeInteger(to) || to < 0 || to >= rows.length) return 'invalid'
      const { queue, order, holds, weights, weeklyBps } = head
      const index = startOf(rows,to > from ? to + 1 : to)
      const start = startOf(rows,from)
      const proposal = input.group === true
        ? previewGroupMove({ ...scope, key, id, membership:generation, before:order[index] ?? null },host.store)
        : { queue, key, expected:scope.expected, change:'order' as const, holds, weights, weeklyBps,
          order:order.toSpliced(start,1).toSpliced(to > from ? index - 1 : index,0,order[start]) }
      if (typeof proposal === 'string') return proposal
      const result = commitQueue({ ...proposal, actor:pin.stamp.actor, preview:false }, {
        transact: (name, decide) => writer.transact(name, tx => decide({
          actor: tx.actor, nextRevision: tx.nextRevision, receipt: id => tx.receipt(id),
          read: q => tx.read(q), save: (id, next, receipt) => tx.save(id, next, receipt),
          allowed: q => tx.allowed(q) === true && live(host, pin),
        })),
      })
      return typeof result === 'string' ? result : { key: result.key, revision: result.revision }
    } catch { return 'unavailable' }
  }
  return { read, move }
}
