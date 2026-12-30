import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { editQueue, type QueueEdit, type QueueStore } from './queue.ts'

type Previous = { generation: string, decision: string }
type Review = { project: string, reason: string, prior: Readonly<Record<string, Previous>> }
type Position = { work: string, from: number, to: number }
type Change = Position & Previous & { setter: string }
type Demotion = Position & {
  project: string, generation: string, actor: string, reason: string, recipient: string, messageId: string
}
type Decision = { project: string, reason: string, changes: Change[], demotions: Demotion[] }
type Head = NonNullable<ReturnType<QueueStore['read']>>

/**
 * One reviewed change to a complete candidate. The original actor must match the authenticated writer.
 * Use change 'groups' for membership alone and 'move' only with a proposal from previewGroupMove.
 * For a project reorder, supply priority with a shareable reason and the reviewed generation and decision
 * of every work key changing project rank. The owner alone supplies the previous setters.
 */
export type QueueCommit = Omit<QueueEdit, 'preview'> & {
  preview: false, actor: string, change: 'order' | 'weights' | 'weeklyBps' | 'hold' | 'release' | 'groups' | 'move'
  priority?: Review
}

/** What `restoreRank` did with one version of an ended hold. After `superseded` the queue kept its order. */
export type RestoredRank = {
  outcome: 'applied' | 'superseded', work: string, scope: string, ref: string, generation: string, version: string, decision: string
}

/**
 * Private evidence of this exact edit, including previous setters and decisions for an explicit priority change.
 * Ranks start at zero within the project. Each demotion is addressed separately. Check current access to that
 * work and generation before handing it to Delivery. Replaying the receipt grants no permission to send.
 */
export type QueueReceipt = {
  queue: string, actor: string, key: string, digest: string, revision: string, restored?: RestoredRank
  priority?: Decision
}

type Document = Pick<QueueEdit, 'queue' | 'order' | 'holds' | 'weights' | 'weeklyBps' | 'groups'> & { revision: string }
type Result = QueueReceipt | 'invalid' | 'conflict' | 'denied' | 'unavailable'

type Transaction = QueueStore & {
  actor: string, nextRevision: string
  receipt(id: string): QueueReceipt | undefined
  /** Read one current decision per requested key under the queue lock. Return undefined for incomplete evidence. */
  priorities?(project: string, work: readonly string[]): readonly (Previous & { project: string, work: string, setter: string })[] | undefined
  save(id: string, next: Document, receipt: QueueReceipt): void
}

/**
 * Lock this queue and its current edit and receipt access for the callback. Supply a fresh, never reused revision.
 * Save the document and keyed receipt together. For priority edits include the protected owner in the same lock
 * and save the receipt actor and revision as the new setter and decision for each change. In a mixed queue,
 * invalidate affected setters atomically on manual reorders without priority evidence. Throw on failure.
 */
export type QueueWriter = {
  transact(queue: string, decide: (tx: Transaction) => Result): Result
}

const named = (text: string) => typeof text === 'string' && text.trim() !== '' && text.isWellFormed()

// Map insertion order is not part of a review. Preserve the order of work keys.
function fingerprint(edit: QueueCommit) {
  const json = JSON.stringify(edit, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
  })
  if (!isDeepStrictEqual(edit, JSON.parse(json))) return
  return createHash('sha256').update(json).digest('hex')
}

function reviewed(edit: QueueCommit, changed: string[], held: readonly string[]) {
  if (changed.length !== 1 || (edit.change === 'move') !== (edit.move !== undefined)) return false
  switch (edit.change) {
    case 'hold': return changed[0] === 'holds' && held.every(key => edit.holds.includes(key))
    case 'release': return changed[0] === 'holds' && edit.holds.every(key => held.includes(key))
    case 'move': return changed[0] === 'order'
    case 'groups': case 'order': case 'weights': case 'weeklyBps': return changed[0] === edit.change
    default: return false
  }
}

// Keep every foreign slot fixed, including when projects are interleaved.
function positions(head: Head, order: readonly string[], project: string) {
  const keys = new Set(head.order)
  if (keys.size !== head.order.length || keys.size !== order.length) return
  const next = new Map<string, number>()
  for (const [index, work] of order.entries()) {
    if (!keys.has(work)) return
    if (head.projects[work] === project) next.set(work, next.size)
    else if (head.order[index] !== work) return
  }
  const moved: Position[] = []
  let from = 0
  for (const work of head.order) {
    const to = next.get(work)
    if (to === undefined) continue
    if (from !== to) moved.push({ work, from, to })
    from++
  }
  return moved
}

function addressed(edit: QueueCommit, review: Review, revision: string, changes: Change[]) {
  const { project, reason } = review, demotions: Demotion[] = []
  for (const { work, from, to, setter, generation } of changes) {
    if (to <= from) continue
    const id = JSON.stringify(['queue-demotion', edit.queue, revision, project, work, generation])
    const messageId = createHash('sha256').update(id).digest('hex')
    demotions.push({ work, from, to, project, generation, actor: edit.actor, reason, recipient: setter, messageId })
  }
  return demotions
}

function priorityChange(edit: QueueCommit, review: Review, head: Head, revision: string,
  tx: Transaction, allowed: () => boolean): Decision | Exclude<Result, QueueReceipt> {
  const { project, reason, prior } = review
  if (!named(project) || !named(reason) || Object.keys(review).length !== 3 ||
      !prior || typeof prior !== 'object' || Array.isArray(prior) ||
      !(edit.change === 'order' || edit.change === 'move')) return 'invalid'
  if (head.groups && !edit.groups) return 'conflict'
  const moved = positions(head, edit.order, project)
  if (!moved?.length || moved.length !== Object.keys(prior).length) return 'invalid'
  for (const { work } of moved) {
    const ref = prior[work]
    if (!Object.hasOwn(prior, work) || !ref || !named(ref.generation) || !named(ref.decision) ||
        Object.keys(ref).length !== 2) return 'invalid'
  }
  const rows = tx.priorities?.(project, moved.map(row => row.work))
  if (!allowed()) return 'denied'
  if (!Array.isArray(rows) || rows.length !== moved.length) return 'unavailable'
  const byWork = new Map(rows.map(row => [row.work, row]))
  const changes: Change[] = []
  for (const position of moved) {
    const { work } = position, row = byWork.get(work)
    if (!row || row.project !== project || !named(row.generation) || !named(row.setter) || !named(row.decision)) return 'unavailable'
    const { generation, decision, setter } = row
    if (generation !== prior[work].generation || decision !== prior[work].decision) return 'conflict'
    if (decision === revision) return 'unavailable'
    changes.push({ ...position, generation, decision, setter })
  }
  return { project, reason, changes, demotions: addressed(edit, review, revision, changes) }
}

// Members must have been adjacent in the same order. A plain edit also preserves group order.
function sameGroups({ order, move, groups }: QueueCommit, original: string[]) {
  if (!groups) return !move
  const { byWork } = groups, positions = new Map(original.map((key, index) => [key, index]))
  let previous = -1, group: string | undefined
  for (const key of order) {
    if (!Object.hasOwn(byWork, key)) continue
    const at = positions.get(key)!
    if ((byWork[key] === group && at !== previous + 1) || (!move && at <= previous)) return false
    previous = at
    group = byWork[key]
  }
  if (!move) return true
  // Remove the named group and everything else must be in exactly the same order.
  const retained = (key: string) => byWork[key] !== move.id
  const anchor = order.findLastIndex(key => !retained(key)) + 1
  return (move.before === null || order[anchor] === move.before) &&
    isDeepStrictEqual(original.filter(retained), order.filter(retained))
}

// A partial read must not be filled in from today's setter or generation.
function completeReceipt(edit: QueueCommit, saved: QueueReceipt) {
  const review = edit.priority, prior = saved.priority
  if (!review) return prior === undefined
  if (!prior || !named(saved.revision) || saved.revision === edit.expected ||
      saved.revision === edit.groups?.revision || saved.revision === edit.move?.membership ||
      prior.project !== review.project || prior.reason !== review.reason ||
      !Array.isArray(prior.changes) || prior.changes.length !== Object.keys(review.prior).length) return false
  const slots = new Map<number, string>(), targets = new Map<string, number>()
  for (const { work, generation, decision, setter, from, to } of prior.changes) {
    if (targets.has(work) || slots.has(from) || decision === saved.revision ||
        !Object.hasOwn(review.prior, work) || !named(setter) ||
        generation !== review.prior[work].generation || decision !== review.prior[work].decision ||
        !Number.isSafeInteger(from) || from < 0 || !Number.isSafeInteger(to) || to < 0 || from === to) return false
    slots.set(from, work)
    targets.set(work, to)
  }
  // The same slots must fit the reviewed order. A project rank can advance by at most one per queue slot.
  const original = [...edit.order]
  let lastRank = -1, lastIndex = -1
  for (const [index, work] of edit.order.entries()) {
    const rank = targets.get(work)
    if (rank === undefined) continue
    const old = slots.get(rank)
    if (!old || rank <= lastRank || rank - lastRank > index - lastIndex) return false
    original[index] = old
    slots.delete(rank)
    lastRank = rank
    lastIndex = index
  }
  return slots.size === 0 && sameGroups(edit, original) &&
    isDeepStrictEqual(prior.demotions, addressed(edit, review, saved.revision, prior.changes))
}

function commit(edit: QueueCommit, digest: string, tx: Transaction): Result {
  const { queue, actor, key, expected, order, holds, weights, weeklyBps } = edit
  const allowed = () => tx.actor === actor && tx.allowed(queue) === true
  if (!allowed()) return 'denied'
  const id = JSON.stringify([queue, actor, key])
  const saved = tx.receipt(id)
  if (!allowed()) return 'denied'
  if (saved) {
    if (saved.queue !== queue || saved.actor !== actor || saved.key !== key || saved.digest !== digest) return 'conflict'
    return completeReceipt(edit, saved) ? structuredClone(saved) : 'unavailable'
  }

  const head = tx.read(queue)
  const preview = editQueue({ ...edit, preview: true }, { allowed, read: () => head })
  if (typeof preview === 'string') return preview
  if (!head || !reviewed(edit, preview.changed, head.holds)) return 'invalid'
  const revision = tx.nextRevision
  if (!named(revision) || revision === expected || revision === head.groups?.revision) return 'unavailable'
  if (!allowed()) return 'denied'
  const receipt: QueueReceipt = { queue, actor, key, digest, revision }
  if (edit.priority !== undefined) {
    const priority = priorityChange(edit, edit.priority, head, revision, tx, allowed)
    if (typeof priority === 'string') return priority
    receipt.priority = priority
  }
  const groups = edit.change === 'groups' && edit.groups ? { ...edit.groups, revision } : head.groups
  const values = edit.change === 'move' || edit.priority ? { holds: head.holds, weights: head.weights, weeklyBps: head.weeklyBps }
    : { holds, weights, weeklyBps }
  if (!allowed()) return 'denied'
  tx.save(id, { queue, revision, order, ...values, ...(groups && { groups }) }, receipt)
  return structuredClone(receipt)
}

/**
 * Revalidate a complete proposal changing one named field and save it once with its receipt.
 * Retry unavailable with the original key and input. Review again at the current head after a conflict.
 */
export function commitQueue(edit: QueueCommit, writer: QueueWriter): Result {
  let input, digest
  try {
    const { queue, actor, key, expected, preview, change, order, holds, weights, weeklyBps } = edit
    if (preview !== false || !named(actor) || !named(queue) || !named(key) || !named(expected)) return 'invalid'
    const { groups, move, priority } = edit
    if (priority === null) return 'invalid'
    input = structuredClone({
      queue, actor, key, expected, preview, change, order, holds, weights, weeklyBps,
      ...(groups !== undefined && { groups }), ...(move !== undefined && { move }), ...(priority !== undefined && { priority }),
    })
    digest = fingerprint(input)
  } catch {
    return 'invalid'
  }
  if (!digest) return 'invalid'
  try {
    return writer.transact(input.queue, tx => commit(input, digest, tx))
  } catch {
    return 'unavailable'
  }
}
