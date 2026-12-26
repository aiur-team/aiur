import { createHash } from 'node:crypto'

/** Identity of the worker or reviewer. Family identifies the actual model family independently of login. */
export type Assignee = { id: string, family?: string }
/** One unit of work, review or human judgment bound to instructions and prerequisites. */
export type Step = {
  id: string, kind: 'work' | 'review' | 'decision', by: Assignee
  needs: readonly string[]
  // The pinned revision of what this step must do.
  instructions: string
  retries: number
  // For a review: the work steps it judges.
  reviews?: readonly string[]
  // Set when project rules ask for another model family than the writer's.
  differentFamily?: boolean
}
/** A completed step for this definition. The caller must first verify its evidence with the owner. */
export type Receipt = { step: string, by: string, definition: string }
type Failure = { error: 'invalidStep' | 'duplicateStep' | 'unknownStep' | 'cycle' | 'selfReview' | 'stale' | 'invalidReceipt', at: string[] }

const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const unique = (names: readonly string[]) => [...new Set(names)].sort()

/**
 * Preview the workflow from approved steps, available assignees and checked receipts.
 * @returns A validation error or a pinned definition with ready, waiting and held steps. Launch still needs permission and capacity.
 */
export function advance({ steps, available, receipts = [] }:
  { steps: readonly Step[], available: ReadonlySet<string>, receipts?: readonly Receipt[] }) {
  // One copy, so the values that were checked are the values in the definition.
  const proofs = structuredClone(receipts)
  const failure = (error: Failure['error'], ...at: string[]): Failure => ({ error, at })
  const graph = new Map<string, Step & { needs: string[], reviews: string[] }>()
  for (const step of structuredClone(steps)) {
    const { id, kind, by, needs, instructions, retries, reviews = [], differentFamily = false } = step
    if (graph.has(id)) return failure('duplicateStep', id)
    if (![id, by.id, instructions, ...needs, ...reviews].every(text) || !['work', 'review', 'decision'].includes(kind) || !Number.isSafeInteger(retries) || retries < 0 ||
        (by.family !== undefined && !text(by.family)) || typeof differentFamily !== 'boolean' || (kind === 'review') !== reviews.length > 0) return failure('invalidStep', id)
    graph.set(id, { ...step, needs: unique(needs), reviews: unique(reviews) })
  }
  const order = [...graph.keys()].sort()
  for (const id of order) for (const need of [...graph.get(id)!.needs, ...graph.get(id)!.reviews]) if (!graph.has(need)) return failure('unknownStep', id, need)

  // Everything each step waits for, directly or not. A step in its own list is a cycle.
  const before = new Map(order.map(id => {
    const found = new Set(graph.get(id)!.needs)
    for (const next of found) for (const need of graph.get(next)!.needs) found.add(need)
    return [id, found]
  }))
  const looped = order.filter(id => before.get(id)!.has(id))
  if (looped.length) return failure('cycle', ...looped)
  for (const id of order) for (const target of graph.get(id)!.reviews) {
    const work = graph.get(target)!
    if (work.kind !== 'work' || !before.get(id)!.has(target)) return failure('invalidStep', id)
    if (work.by.id === graph.get(id)!.by.id) return failure('selfReview', id)
  }

  // The order in which steps or needs were written does not matter. Everything
  // else does, so a new reviewer or pack gives another definition.
  const definition = createHash('sha256').update(JSON.stringify(order.map(id => {
    const { kind, by, needs, instructions, retries, reviews, differentFamily } = graph.get(id)!
    return [id, kind, by.id, by.family ?? null, needs, instructions, retries, reviews, differentFamily === true]
  }))).digest('hex')

  function dependent(id: string) {
    const { by, reviews, differentFamily } = graph.get(id)!, writers = reviews.map(target => graph.get(target)!.by.family)
    if (!differentFamily) return
    if (!by.family || writers.includes(undefined)) return 'unknownFamily'
    if (writers.includes(by.family)) return 'sameFamily'
  }

  const done = new Set(proofs.map(({ step }) => step))
  for (const { step, by, definition: pinned } of proofs) {
    if (pinned !== definition) return failure('stale', step)
    // Permission to merge, or any other person's word, does not finish a review.
    if (!graph.has(step) || graph.get(step)!.by.id !== by || dependent(step) || [...before.get(step)!].some(need => !done.has(need))) return failure('invalidReceipt', step)
  }

  const ready: string[] = [], waiting: { step: string, needs: string[] }[] = []
  const held: { step: string, reason: 'unavailable' | 'sameFamily' | 'unknownFamily' }[] = []
  for (const id of order) {
    if (done.has(id)) continue
    const { by, needs } = graph.get(id)!, reason = dependent(id)
    const open = needs.filter(need => !done.has(need))
    // Show a missing reviewer now, not when the work is finished.
    if (reason) held.push({ step: id, reason })
    else if (!available.has(by.id)) held.push({ step: id, reason: 'unavailable' })
    else if (open.length) waiting.push({ step: id, needs: open })
    else ready.push(id)
  }
  return { error: undefined, definition, ready, waiting, held }
}
