import { isDeepStrictEqual } from 'node:util'
import { advance, type Receipt, type Step } from './graph.ts'

/** A round of one review step. Tickets owns the saved notification and current grant. */
export type ReviewHandoff = {
  scope: string, repoId: string, ref: string, generation: string, claimGeneration: string
  definition: string, step: string, pull: { id: string, base: string, head: string }
  round: number, notification: string, writer: string, reviewer: string, key: string
}

type Target = Omit<ReviewHandoff, 'key' | 'notification'> & { notification: string | null }
type Source = { target: Target, change: string, feedback: string }
type Finding = { id: string, revision: string }
type Observation = Finding & (
  | { publication: 'posted', comment: string, thread: string }
  | { publication: 'draft' | 'unknown' | 'human' })
type Answer = Finding & { head: string } & (
  | { outcome: 'fixed', commit: string, test: string }
  | { outcome: 'disputed' }
  | { outcome: 'adjudicated', decision: string })

// The host groups authenticated observations and answers by their originating round.
// A draft is confirmed unposted. Human findings supplement the final reviewer report.
type Prior = {
  handoff: ReviewHandoff, change: string, attempt: string
  stop: { attempt: string, confirmed: boolean } | null
  report: { attempt: string, complete: boolean, findings: readonly Finding[] } | null
  observed: readonly Observation[], answers: readonly Answer[]
}

/** Verified writer handback and current authorized read. Change identifies the contribution
 * independently of the base. Feedback pins all pages, edits and decisions across prior rounds.
 * Set target.notification to null only for a verified absence. It cannot authorize a handoff. */
export type ReviewInput = {
  steps: readonly Step[], available: ReadonlySet<string>, receipts: readonly Receipt[]
  approved: Source, current: Source | null
  open: boolean, ready: boolean, eligible: boolean, complete: boolean
  previous: readonly Prior[]
}

const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

// A valid target without a current notice (null) can still need a human. Invalid targets return undefined.
function identify(target: Target): ReviewHandoff | null | undefined {
  if (!target) return
  const { scope, repoId, ref, generation, claimGeneration, definition, step, pull, round, notification, writer, reviewer } = target
  if (!pull || !Number.isSafeInteger(round) || round < 1 || writer === reviewer ||
      ![scope, repoId, ref, generation, claimGeneration, definition, step, pull.id, pull.base, pull.head, writer, reviewer].every(text)) return
  if (notification === null) return null
  if (!text(notification)) return
  const { id, base, head } = pull
  // A new grant, read time or delivery of the same event cannot create another run.
  const key = JSON.stringify(['review', scope, repoId, ref, generation, definition, step, id, round, base, head])
  return { scope, repoId, ref, generation, claimGeneration, definition, step, pull: { id, base, head }, round, notification, writer, reviewer, key }
}

// Identical observations may arrive twice. Conflicting versions require reconciliation.
function index<T extends Finding>(rows: readonly T[]) {
  if (!Array.isArray(rows)) return
  const byId = new Map<string, T>()
  for (const row of rows) {
    if (!text(row?.id) || !text(row.revision) || byId.has(row.id) && !isDeepStrictEqual(byId.get(row.id), row)) return
    byId.set(row.id, row)
  }
  return byId
}

function reconcile({ attempt, stop, report, observed, answers }: Prior, head: string) {
  if (!text(attempt) || stop?.attempt !== attempt || stop.confirmed !== true) return 'stop'
  if (report?.attempt !== attempt || report.complete !== true) return 'report'
  const original = index(report.findings), seen = index(observed), replies = index(answers)
  if (!original || !seen || !replies) return 'conflict'
  for (const { id, revision } of original.values()) {
    const row = seen.get(id)
    if (row?.revision !== revision || row.publication === 'human') return 'feedback'
  }
  const comments = new Set<string>()
  for (const row of seen.values()) {
    const { id, publication } = row
    if (publication !== 'human' && !original.has(id)) return 'feedback'
    if (row.publication === 'posted') {
      if (!text(row.comment) || !text(row.thread) || comments.has(row.comment)) return 'publication'
      comments.add(row.comment)
    } else if (publication !== 'draft' && publication !== 'human') return 'publication'
  }
  let incomplete = replies.size !== seen.size, disputed = false
  for (const answer of replies.values()) {
    const finding = seen.get(answer.id)
    if (!finding || !text(answer.head)) return 'conflict'
    if (answer.revision !== finding.revision || answer.head !== head) {
      incomplete = true
      continue
    }
    if (answer.outcome === 'fixed' && text(answer.commit) && text(answer.test)) continue
    if (answer.outcome === 'adjudicated' && text(answer.decision)) continue
    if (answer.outcome !== 'disputed') return 'conflict'
    disputed = true
  }
  if (disputed) return 'disputed'
  if (incomplete) return 'answers'
}

/**
 * Match a verified handback against one complete, authenticated project snapshot.
 * @returns A stable run identity, a dispute for human judgment or a hold. Recheck at
 * reservation and dispatch. A handoff alone never authorizes a start or a merge.
 */
export function reviewRound(input: ReviewInput) {
  const { approved, current, open, ready, eligible, complete, previous, steps, available, receipts } = structuredClone(input)
  if (!current || open !== true || ready !== true || eligible !== true || complete !== true ||
      !isDeepStrictEqual(current, approved) || !text(current.change) || !text(current.feedback))
    return { status: 'held' as const, reason: 'source' as const }
  const target = current.target
  const handoff = identify(target)
  if (handoff === undefined || !Array.isArray(previous) || target.round !== previous.length + 1)
    return { status: 'held' as const, reason: 'round' as const }

  const plan = advance({ steps, available, receipts })
  const review = steps.find(step => step.id === target.step)
  if (plan.error || plan.definition !== target.definition || !plan.ready.includes(target.step) ||
      review?.kind !== 'review' || review.by.id !== target.reviewer ||
      !review.reviews?.every(id => steps.find(step => step.id === id)?.by.id === target.writer))
    return { status: 'held' as const, reason: 'workflow' as const }

  const attempts = new Set<string>()
  const heads = new Set<string>()
  let pending: 'disputed' | 'answers' | undefined
  for (const [i, prior] of previous.entries()) {
    const old = prior?.handoff
    if (!text(old?.key) || identify(old)?.key !== old.key || old.round !== i + 1 || !text(prior.change) ||
        old.scope !== target.scope || old.repoId !== target.repoId || old.ref !== target.ref ||
        old.generation !== target.generation || old.step !== target.step || old.pull.id !== target.pull.id ||
        attempts.has(prior.attempt) || heads.has(old.pull.head))
      return { status: 'held' as const, reason: 'history' as const }
    attempts.add(prior.attempt)
    heads.add(old.pull.head)
    const reason = reconcile(prior, target.pull.head)
    // Missing answers cannot hide a dispute. Validate the whole history before escalating.
    if (reason === 'disputed') pending = reason
    else if (reason === 'answers') pending ??= reason
    else if (reason) return { status: 'held' as const, reason }
  }
  if (pending === 'disputed') return { status: 'human' as const, reason: pending }
  if (pending) return { status: 'held' as const, reason: pending }
  if (handoff === null) return { status: 'held' as const, reason: 'round' as const }
  if (heads.has(target.pull.head)) return { status: 'held' as const, reason: 'reviewed' as const }
  if (previous.at(-1)?.change === current.change) return { status: 'held' as const, reason: 'unchanged' as const }
  return { status: 'ready' as const, handoff }
}
