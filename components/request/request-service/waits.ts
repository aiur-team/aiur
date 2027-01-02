import { createHash } from 'node:crypto'
import { request as questions, type Project } from './open.ts'
import { request as commands, type Command, type Responder } from './respond.ts'
import { intact } from './review.ts'
import { addressed, lostQuestions, missingAnswer, missingAnswers, questionHash, snapshot } from './submission.ts'

/** One addressed revision. The caller supplies no answer, policy or authority. */
export type WaitKey = { project: string, user: string, object: string, revision: number }

/** Current, explicit permission resolved by the host for one routine choice. */
export type StandingInstruction = WaitKey & {
  kind: 'standing', id: string, executor: string, opening: string, step: string
  evidenceHash: string, optionsHash: string, choice: string, expiresMs: number
}

type Protection = 'review' | 'hold' | 'spending'
type Route = 'reachable' | 'unreachable' | 'unknown'

/** The owner of each constraint supplies these facts under the same lock as the Request. */
export type FollowUp = {
  kind: 'routine' | Protection
  route: Route
  remindAtMs: number | null
  instruction?: StandingInstruction
  /**
   * The person who checks the question from `remindAtMs` on while no answer is saved. Resolve the present holder on every read.
   * This gives no right to answer. The responder and the Executor named in the question cannot check on themselves.
   */
  checker?: string
}

/**
 * One authorized user's scope. Index current follow-up facts by opening receipt.
 * Even on reads, supply `signer` only when the host has current `request:respond` permission
 * and effective Executor delegation. Omit it if either is denied or unknown.
 */
export type WaitContext = {
  project: string, user: string, nowMs: number, requests: Project
  followUps: ReadonlyMap<string, FollowUp>, signer?: Responder
}

/**
 * Recheck the caller, current policy, route and delegation on every call.
 * Commit or roll back together. For `listChecks`, supply the facts of every open question in the project, not only those of one person.
 */
export interface WaitAuthority {
  transact<T>(permission: 'request:read' | 'request:respond',
    decide: (scope: WaitContext) => T): T | 'forbidden' | 'unavailable'
}

type Reason = Protection | 'incomplete' | 'no instruction' | 'different scope' | 'expired' | 'delegation required'
type Entry = NonNullable<ReturnType<Project['history']['get']>>[number]

/** An Attention Inbox reference and the reason work is still waiting. No prompt or answer text. */
export type Wait = WaitKey & {
  source: 'requests', open: true, createdMs: number, blocking: true, step: string, fallback: 'stay blocked'
  route: Route, remindAtMs: number | null, reminderDue: boolean, decision: 'covered' | Reason
}

/** One question without a saved answer, for the person who checks it next. No prompt, options or answer text. */
export type Check = {
  project: string, object: string, revision: number, step: string, responder: string
  route: Route, dueAtMs: number | null, due: boolean
}

const text = (s: unknown) => typeof s === 'string' && s.trim().length > 0
const time = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

function identified(s: WaitContext) {
  return text(s.project) && text(s.user) && time(s.nowMs)
}

function matchesOpening(s: WaitContext, entry: Entry) {
  const { input: q, actor, receipt, optionsHash } = entry
  const original = s.requests.receipts.get(JSON.stringify([actor, q.key]))
  if (!text(receipt.receipt) || receipt.request_id !== q.request_id || receipt.revision !== q.revision ||
      original?.receipt !== receipt.receipt || original.request_id !== q.request_id || original.revision !== q.revision) return false
  if (q.review !== undefined || entry.reviewCommand !== undefined) return intact(s.project, entry)
  return text(q.evidenceHash) && Array.isArray(q.options) &&
    createHash('sha256').update(JSON.stringify(q.options)).digest('hex') === optionsHash
}

function permission(s: WaitContext, entry: Entry, policy?: FollowUp, missing?: ReadonlySet<Entry>): StandingInstruction | Reason {
  const { input: q, receipt } = entry
  if (!policy || s.requests.gaps.length || !time(entry.createdMs) || entry.createdMs > s.nowMs) return 'incomplete'
  if (missingAnswer(s.requests, entry, missing) || !matchesOpening(s, entry)) return 'incomplete'
  if (q.review !== undefined) return 'review'
  if (policy.kind === 'hold' || policy.kind === 'review' || policy.kind === 'spending') return policy.kind
  if (policy.kind !== 'routine') return 'incomplete'
  const g = policy.instruction
  if (!g) return 'no instruction'
  const signer = s.signer
  if (signer?.kind !== 'executor' || signer.delegated !== true || !text(signer.id) ||
      signer.id !== q.responder.executor) return 'delegation required'
  if (g.kind !== 'standing' || !text(g.id) || g.executor !== signer.id || g.user !== s.user ||
      g.project !== s.project || g.object !== q.request_id || g.revision !== q.revision ||
      g.opening !== receipt.receipt || g.step !== q.requiredEffect?.step ||
      g.evidenceHash !== q.evidenceHash || g.optionsHash !== entry.optionsHash ||
      !q.options.includes(g.choice)) return 'different scope'
  if (!time(g.expiresMs) || g.expiresMs <= s.nowMs) return 'expired'
  return g
}

/** Read active blocking cases for the authenticated person. Recheck before any reminder or decision. */
export function listWaits(host: WaitAuthority) {
  return host.transact('request:read', (s): { complete: boolean, items: Wait[] } | 'unavailable' => {
    if (!identified(s)) return 'unavailable'
    const page = questions.list({
      project: s.project, transact: (_, run) => run(s.requests, s.user, s.nowMs),
    }, { limit: Number.MAX_SAFE_INTEGER })
    if (typeof page === 'string') return 'unavailable'
    const missing = missingAnswers(s.requests)
    const items: Wait[] = []
    for (const { request_id: object, revision, createdMs } of page.items) {
      const rows = s.requests.history.get(object)!
      const entry = rows.at(-1)!, q = entry.input
      if (q.responder.user !== s.user || !q.blocking) continue
      if (q.blocking !== true || !text(q.requiredEffect?.step) || revision !== rows.length) return 'unavailable'
      const policy = s.followUps.get(entry.receipt.receipt)
      const grant = permission(s, entry, policy, missing)
      const route = policy?.route === 'reachable' || policy?.route === 'unreachable' ? policy.route : 'unknown'
      const remindAtMs = time(policy?.remindAtMs) ? policy.remindAtMs : null
      const reminderDue = route === 'reachable' && remindAtMs !== null && remindAtMs <= s.nowMs &&
        typeof grant === 'string' && grant !== 'incomplete' && page.coverage.complete
      items.push({ project: s.project, user: s.user, source: 'requests', object, revision, open: true, createdMs,
        blocking: true, step: q.requiredEffect!.step, fallback: 'stay blocked', route, remindAtMs, reminderDue,
        decision: typeof grant === 'string' ? grant : 'covered' })
    }
    return { complete: page.coverage.complete, items }
  })
}

/** A saved answer ends the check only if the opened question offered that choice and a permitted person or Executor gave it. */
function answered(s: WaitContext, entry: Entry, contents: string) {
  const { input: q, command, reviewCommand, optionsHash } = entry
  if (q.review !== undefined || reviewCommand !== undefined) return reviewCommand !== undefined && intact(s.project, entry)
  return text(command?.command_id) && text(command!.receipt) && [q.responder.user, q.responder.executor].includes(command!.responder) &&
    q.options.includes(command!.choice) && contents === optionsHash
}

/** Nothing suggests that an answer existed, and the opening is the one that was saved. */
function plainlyOpen(s: WaitContext, entry: Entry, missing: ReadonlySet<Entry>) {
  return !entry.command && !entry.reviewCommand && !missingAnswer(s.requests, entry, missing) &&
    matchesOpening(s, entry) && time(entry.createdMs) && entry.createdMs <= s.nowMs
}

/**
 * Read the blocking questions that the authenticated person checks next. It reminds, answers and assigns nothing.
 * An unreachable responder or an unused standing instruction does not stop a check from being due.
 * @returns Complete means that this person has nothing else to check. It does not mean that nothing is overdue in the project.
 * A question without an independent checker, or with a doubtful record, makes the page of every reader incomplete without naming it.
 */
export function listChecks(host: WaitAuthority) {
  return host.transact('request:read', (s): { complete: boolean, items: Check[] } | 'unavailable' => {
    if (!identified(s)) return 'unavailable'
    const missing = missingAnswers(s.requests), items: Check[] = []
    let complete = !s.requests.gaps.length && !lostQuestions(s.requests).size
    // The general list leaves out a question with a damaged answer, so look at every saved question.
    for (const [object, rows] of [...s.requests.history].sort(([a], [b]) => a < b ? -1 : 1)) {
      const entry = rows.at(-1), q = entry?.input
      // Check every question before one is left out, because a damaged one could hide an open wait.
      if (!entry || !q || q.request_id !== object || q.revision !== rows.length || !addressed(q) || !text(entry.receipt?.receipt)) return 'unavailable'
      const contents = questionHash(s.project, q)
      if (!contents) return 'unavailable'
      const { step } = q.requiredEffect ?? {}, responder = q.responder.user
      if (!step) {
        // A question that now looks optional but was opened with other contents could have been a blocking one.
        if (contents !== entry.optionsHash) complete = false
        continue
      }
      if (answered(s, entry, contents)) continue
      const policy = s.followUps.get(entry.receipt.receipt), checker = policy?.checker
      const independent = text(checker) && checker !== responder && checker !== q.responder.executor
      if (!independent || !plainlyOpen(s, entry, missing)) complete = false
      if (!independent || checker !== s.user) continue
      const dueAtMs = time(policy?.remindAtMs) ? policy.remindAtMs : null
      if (dueAtMs === null) complete = false
      items.push({ project: s.project, object, revision: q.revision, step, responder,
        route: policy?.route === 'reachable' || policy?.route === 'unreachable' ? policy.route : 'unknown',
        dueAtMs, due: dueAtMs !== null && dueAtMs <= s.nowMs })
    }
    return { complete, items }
  })
}

/** Apply current standing permission to one wait or recover its Command, without sending a reminder or waking a worker. */
export function applyStanding(host: WaitAuthority, target: WaitKey) {
  const ref = snapshot(target)
  if (!ref || !text(ref.object) || !Number.isSafeInteger(ref.revision) || ref.revision < 1) return 'invalid'
  return host.transact('request:respond', (s): Command | Reason | 'invalid' | 'forbidden' | 'unavailable' | 'stale' | 'conflict' => {
    if (!identified(s) || s.user !== ref.user || s.project !== ref.project) return 'forbidden'
    const rows = s.requests.history.get(ref.object), entry = rows?.at(-1)
    if (!entry || entry.input.responder.user !== s.user) return 'unavailable'
    if (entry.input.revision !== ref.revision || rows?.length !== ref.revision) return 'stale'
    if (entry.input.request_id !== ref.object || entry.input.blocking !== true || !text(entry.input.requiredEffect?.step)) return 'invalid'
    const grant = permission(s, entry, s.followUps.get(entry.receipt.receipt))
    if (typeof grant === 'string') return grant
    return commands.respond({ project: s.project, transact: (_, run) => run(s.requests, s.signer!) }, {
      request_id: ref.object, revision: ref.revision, choice: grant.choice,
      key: JSON.stringify(['standing', grant.id, grant.opening]),
    })
  })
}
