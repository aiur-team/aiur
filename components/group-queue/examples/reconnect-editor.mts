import { isDeepStrictEqual } from 'node:util'
import { commitQueue, type QueueCommit, type QueueReceipt } from '../src/commit.ts'
import { syncQueue, type QueueAuthority, type QueueReplica } from '../src/replica.ts'

type Head = NonNullable<ReturnType<QueueAuthority['read']>>
type Priority = NonNullable<QueueCommit['priority']>
export type Choice = { queue: string, actor: string, work: string, peers: string[], nowMs: number, maxAgeMs: number }

/** What the person reads before a second try. `move` is only what they changed, never their old copy of the rest. */
export type Review = {
  head: { revision: string, order: readonly string[], weeklyBps: Head['weeklyBps'] }, move: { work: string, to: number }, order: readonly string[]
  /** Only for a move with a reviewed priority. `affected` names every task that changes rank in the project now. `reason` is the earlier one. */
  priority?: { project: string, reason: string, affected: string[] }
}

export type Editor = {
  choice: Choice, local: QueueReplica, authority?: QueueAuthority, move: { work: string, to: number }
  nextKey(): string
  /**
   * `true` confirms a plain move. A move with a priority needs a new review of this queue from the host: its project, a reason, and the
   * current generation and decision of each affected task. Anything else keeps the move waiting.
   */
  confirm(review: Review): Promise<boolean | Priority>
}

/** Put one task at a position. Every other task keeps its order. */
function place(order: readonly string[], { work, to }: Editor['move']) {
  if (!order.includes(work)) return
  return order.filter(key => key !== work).toSpliced(to, 0, work)
}

/** The same move within the places of one project, because a priority never moves the tasks of another one. */
function within(project: string, placed: readonly string[], { order, projects }: Head) {
  const own = placed.filter(key => projects[key] === project)
  return order.map(key => projects[key] === project ? own.shift()! : key)
}

/**
 * Ask the queue's host whether it would take this review, and save nothing. A refused edit would replace the saved move, and an
 * invalid one would be dropped. So the saved move changes only for a review that the queue would take now.
 */
function check(edit: QueueCommit, { writer }: QueueAuthority) {
  let answer: ReturnType<typeof commitQueue> | undefined
  const reply = !writer ? 'unavailable' : commitQueue(edit, { transact: (queue, decide) => writer.transact(queue, tx => {
    answer = decide({
      actor: tx.actor, nextRevision: tx.nextRevision, allowed: name => tx.allowed(name), read: name => tx.read(name), receipt: id => tx.receipt(id),
      priorities: (project, work) => tx.priorities?.(project, work), save() {},
    })
    return 'conflict'
  }) })
  return answer ?? reply
}

/**
 * Send the saved move again after a reconnect. After a conflict, the person confirms the move on the current queue, which keeps the changes of others.
 * It never confirms by itself, and it never touches a reservation.
 * @returns The receipt of the queue when it has the move, or why it does not have it from this editor yet. `priority.demotions` of the receipt
 * names who to tell. Nothing is sent here. If this editor stops before it uses the receipt, only the queue's host still has it.
 * After `invalid` this move cannot be sent as it is. If the host refused it, it is no longer saved, because a saved invalid one would
 * block every other edit. The person makes it again.
 * A decision about a priority can change while the queue revision stays the same. Then the person reviews that move again at this revision. The local
 * copy keeps the refused move too, because its first send can arrive late. The queue accepts only one of them, and the receipt says which.
 * `needs a newer queue` is for a plain move that was refused at this revision, and for a priority move to another place than the refused one. Nobody is asked, and it stays saved until the next change of the queue.
 */
export async function reconnectEditor(editor: Editor): Promise<QueueReceipt | 'nothing pending' | 'offline' | 'waiting' | 'needs review' | 'needs a newer queue' | 'task is gone' | 'denied' | 'unavailable' | 'invalid'> {
  const { choice, local, authority } = editor, move = { ...editor.move }
  if (!authority) return 'offline'
  const sent = syncQueue({ ...choice, replay: true }, local, authority)
  if (typeof sent === 'string') return sent === 'conflict' ? 'needs review' : sent
  if (typeof sent.submission === 'object') return sent.submission
  if (sent.submission === undefined) return 'nothing pending'
  if (sent.submission === 'denied' || sent.submission === 'invalid') return sent.submission
  if (sent.submission !== 'conflict') return 'waiting'
  const { head, pending } = sent
  if (!head || pending?.change !== 'order') return 'needs review'
  if (pending.expected === head.revision && !pending.priority) return 'needs a newer queue'
  let order = place(head.order, move), full: Head | undefined
  if (!order) return 'task is gone'
  const { revision, weeklyBps, holds, weights, groups } = head, review: Review = { head: structuredClone({ revision, order: head.order, weeklyBps }), move: { ...move }, order }
  if (pending.priority) {
    const { project, reason } = pending.priority
    try { full = authority.read(choice.queue) } catch { return 'needs review' }
    if (full?.revision !== revision) return 'needs review'
    const next = order = within(project, order, full)
    // The local copy takes only the same move again at this revision, so do not ask about another one.
    if (pending.expected === revision && !isDeepStrictEqual(pending.order, next)) return 'needs a newer queue'
    review.priority = { project, reason, affected: full.order.filter((key, i) => key !== next[i]) }
  }
  const answer = await editor.confirm({ ...review, order: [...order] })
  if (full ? typeof answer !== 'object' : answer !== true) return 'needs review'
  // Everything except the order comes from the current queue. If it changed again during the review, this is a new conflict.
  const proposal: QueueCommit = { queue: choice.queue, actor: choice.actor, key: editor.nextKey(), expected: revision, preview: false, change: 'order', order, holds, weights, weeklyBps }
  if (full) {
    Object.assign(proposal, { priority: answer, ...(groups && { groups }) })
    const checked = check(proposal, authority)
    if (typeof checked === 'string') return checked === 'denied' ? checked : checked === 'unavailable' ? 'waiting' : 'needs review'
  }
  const again = syncQueue({ ...choice, proposal, replay: true, ...(full && { replaces: pending }) }, local, authority)
  if (typeof again === 'string') return again === 'conflict' ? 'needs review' : again
  if (typeof again.submission === 'object') return again.submission
  if (again.submission === 'denied' || again.submission === 'invalid') return again.submission
  if (again.submission !== 'conflict') return 'waiting'
  return again.head?.revision === revision && !full ? 'needs a newer queue' : 'needs review'
}
