import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { editQueue, type QueueEdit, type QueueStore } from './queue.ts'

/**
 * One reviewed change to a complete candidate. The original actor must match the authenticated writer.
 * Use change 'groups' for membership alone and 'move' only with a proposal from previewGroupMove.
 */
export type QueueCommit = Omit<QueueEdit, 'preview'> & {
  preview: false, actor: string, change: 'order' | 'weights' | 'weeklyBps' | 'hold' | 'release' | 'groups' | 'move'
}

/** What `restoreRank` did with one version of an ended hold. After `superseded` the queue kept its order. */
export type RestoredRank = {
  outcome: 'applied' | 'superseded', work: string, scope: string, ref: string, generation: string, version: string, decision: string
}

/** Evidence of this exact edit. A replay returns its first revision even if the head has advanced. */
export type QueueReceipt = { queue: string, actor: string, key: string, digest: string, revision: string, restored?: RestoredRank }

type Document = Pick<QueueEdit, 'queue' | 'order' | 'holds' | 'weights' | 'weeklyBps' | 'groups'> & { revision: string }
type Result = QueueReceipt | 'invalid' | 'conflict' | 'denied' | 'unavailable'

type Transaction = QueueStore & {
  actor: string, nextRevision: string
  receipt(id: string): QueueReceipt | undefined
  save(id: string, next: Document, receipt: QueueReceipt): void
}

/** Lock this queue and its current edit grant for the callback. Supply a fresh, never reused revision.
 * Persist the document and its keyed receipt together before returning success. Throw on storage failure. */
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

function commit(edit: QueueCommit, digest: string, tx: Transaction): Result {
  const { queue, actor, key, expected, order, holds, weights, weeklyBps } = edit
  const allowed = () => tx.actor === actor && tx.allowed(queue) === true
  if (!allowed()) return 'denied'
  const id = JSON.stringify([queue, actor, key])
  const saved = tx.receipt(id)
  if (!allowed()) return 'denied'
  if (saved) {
    return saved.queue === queue && saved.actor === actor && saved.key === key && saved.digest === digest
      ? { ...saved } : 'conflict'
  }

  const head = tx.read(queue)
  const preview = editQueue({ ...edit, preview: true }, { allowed, read: () => head })
  if (typeof preview === 'string') return preview
  if (!head || !reviewed(edit, preview.changed, head.holds)) return 'invalid'
  const revision = tx.nextRevision
  if (!named(revision) || revision === expected || revision === head.groups?.revision) return 'unavailable'
  if (!allowed()) return 'denied'
  const receipt = { queue, actor, key, digest, revision }
  const groups = edit.change === 'groups' && edit.groups ? { ...edit.groups, revision } : head.groups
  const values = edit.change === 'move' ? { holds: head.holds, weights: head.weights, weeklyBps: head.weeklyBps }
    : { holds, weights, weeklyBps }
  tx.save(id, { queue, revision, order, ...values, ...(groups && { groups }) }, receipt)
  return { ...receipt }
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
    const { groups, move } = edit
    input = structuredClone({
      queue, actor, key, expected, preview, change, order, holds, weights, weeklyBps,
      ...(groups !== undefined && { groups }), ...(move !== undefined && { move }),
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
