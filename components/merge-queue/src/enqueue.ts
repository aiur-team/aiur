import { isDeepStrictEqual } from 'node:util'
import { admitLanding, type Admission } from './admit.ts'

/** The host supplies trusted approval, check and grant references bound to this snapshot. */
export type ReviewRequest = {
  admission: Admission, key: string, provider: string, generation: number, authorityRef: string
  authorized: boolean, paused: boolean, proofRefs: readonly string[]
  mode: 'human' | 'after_approval' | 'automatic', method: 'merge' | 'squash' | 'rebase'
}

/** The destination must enforce this entire ordered request, including the unchanged target base. */
export type QueueIntent = Pick<ReviewRequest, 'key' | 'provider' | 'generation' | 'authorityRef' | 'proofRefs' | 'method'> &
  Pick<Admission, 'repo' | 'branch' | 'base' | 'policyRev' | 'actor' | 'principals' | 'allowAuthorMerge'> & {
    mode: 'after_approval' | 'automatic', action: 'merge_queue', bypassRules: false
    reviews: readonly { author: string, decision?: Admission['members'][number]['review']['decision'] }[]
    members: readonly { pr: number, head: string }[], required: readonly { name: string, producer: string }[]
  }

type Reply = {
  intent: QueueIntent, complete: boolean, errors?: readonly unknown[],
  kind: 'queued' | 'pending' | 'refused', entry?: string, requestId?: string
}
type Observation = { intent: QueueIntent } & (
  | { kind: 'queued', entry: string, requestId?: string }
  | { kind: 'refused' }
  | { kind: 'pending', requestId: string }
  | { kind: 'uncertain', entry?: string, requestId?: string }
)
type Stop = { kind: 'preview' | 'stale' | 'blocked' | 'unsupported', reason: string }

/** Share this journal across writers and restarts. Keep unresolved intents through reconciliation. */
export type QueueJournal = Map<string, Observation>

/**
 * transact persists before returning and serializes all writers for a target.
 * An atomic adapter checks fresh authority on insertion. Repeat allowsProtectedWrite with current
 * review decisions, grants and checks at the final protected write. Decline if either check is unavailable.
 * Both reads and writes report authenticated provider bindings, never an echo of the request.
 * A refusal is final. Missing records, partial transport errors and unsupported results prove no refusal.
 */
export interface ProtectedQueue {
  provider: string, atomic: boolean
  transact<T>(decide: (journal: QueueJournal) => T): T
  enqueue(intent: QueueIntent, allowed: (live: ReviewRequest) => boolean): Promise<Reply | undefined>
  lookup(intent: QueueIntent, requestId?: string): Promise<Reply | undefined>
}

const text = (value: unknown) => typeof value === 'string' && Boolean(value.trim())

function prepare(request: ReviewRequest): Stop | { kind: 'ready', intent: QueueIntent } {
  try {
    return bind(request)
  } catch {
    return { kind: 'blocked', reason: 'Incomplete admission snapshot' }
  }
}

function bind(request: ReviewRequest): Stop | { kind: 'ready', intent: QueueIntent } {
  const { admission, mode, key, provider, generation, proofRefs, authorityRef, method } = request
  const decision = admitLanding(admission)
  if (decision.kind !== 'preview') return decision
  if (mode === 'human' || decision.path !== 'native')
    return { kind: 'preview', reason: 'Prepare for human review' }
  if (typeof admission.allowAuthorMerge !== 'boolean' || !Array.isArray(admission.members) ||
      request.authorized !== true || request.paused !== false || !Number.isSafeInteger(generation) || generation < 1 ||
      (mode !== 'after_approval' && mode !== 'automatic') || !['merge', 'squash', 'rebase'].includes(method) ||
      !Array.isArray(proofRefs) || !proofRefs.length || !Array.isArray(admission.principals) ||
      ![key, provider, authorityRef, ...proofRefs, ...admission.principals].every(text))
    return { kind: 'blocked', reason: 'Need a current writer, grant and bound proofs' }

  if (mode === 'after_approval' && admission.members.some(member => member.review.independentHuman !== true))
    return { kind: 'blocked', reason: 'This merge mode requires independent human approval' }

  const { repo, branch, base, policyRev, members } = decision
  const { actor, principals, allowAuthorMerge } = admission
  const required = admission.required!.map(({ name, producer }) => Object.freeze({ name, producer }))
  const reviews = admission.members.map(({ author, review }) => {
    const { decision } = review
    if (!decision) return Object.freeze({ author })
    const proof = decision.modelReview
    const modelReview = proof && Object.freeze({ key: proof.key, writers: Object.freeze([...proof.writers]) })
    return Object.freeze({ author, decision: Object.freeze({ ...decision, ...(modelReview && { modelReview }) }) })
  })
  return { kind: 'ready', intent: Object.freeze({
    key, provider, generation, mode, method, authorityRef, repo, branch, base, policyRev, actor, allowAuthorMerge,
    action: 'merge_queue', bypassRules: false, principals: Object.freeze([...principals]), proofRefs: Object.freeze([...proofRefs]),
    reviews: Object.freeze(reviews), required: Object.freeze(required), members: Object.freeze(members.map(m => Object.freeze(m))),
  }) }
}

/**
 * Rebuild the current admission inside the protected write, including after a queue restart.
 * Compare against the original journaled intent. A host unable to enforce this through landing must decline.
 */
export function allowsProtectedWrite(intent: QueueIntent, live: ReviewRequest): boolean {
  const fresh = prepare(live)
  return fresh.kind === 'ready' && isDeepStrictEqual(intent, fresh.intent)
}

function reserve(journal: QueueJournal, intent: QueueIntent): Stop | Observation | { kind: 'send' } {
  const prior = journal.get(intent.key)
  if (prior) return isDeepStrictEqual(prior.intent, intent) ? prior : { kind: 'stale', reason: 'Key already bound' }
  for (const { intent: old, kind } of journal.values()) {
    if (old.repo !== intent.repo || old.branch !== intent.branch || kind === 'refused') continue
    if (kind !== 'queued' || old.provider !== intent.provider || old.generation !== intent.generation ||
        old.members.some(m => intent.members.some(next => m.pr === next.pr)))
      return { kind: 'blocked', reason: 'Reconcile the original queue request first' }
  }
  journal.set(intent.key, { kind: 'uncertain', intent: structuredClone(intent) })
  return { kind: 'send' }
}

function observe(previous: Observation, reply?: Reply): Observation {
  if (previous.kind === 'queued' || previous.kind === 'refused') return previous
  const { intent, requestId } = previous
  const entry = previous.kind === 'uncertain' ? previous.entry : undefined
  const unknown = { kind: 'uncertain', intent, requestId, entry } as const
  if (!reply || !isDeepStrictEqual(reply.intent, intent) || (requestId && requestId !== reply.requestId) ||
      (entry && entry !== reply.entry) || (reply.requestId !== undefined && !text(reply.requestId))) return unknown
  const hints = { ...unknown, requestId: reply.requestId, entry: text(reply.entry) ? reply.entry : undefined }
  if (reply.complete !== true || (reply.errors !== undefined && (!Array.isArray(reply.errors) || reply.errors.length)))
    return hints
  if (reply.kind === 'queued' && reply.entry && text(reply.entry))
    return { kind: 'queued', intent, entry: reply.entry, requestId: reply.requestId }
  if (reply.kind === 'pending' && reply.requestId && reply.entry === undefined)
    return { kind: 'pending', intent, requestId: reply.requestId }
  if (reply.kind === 'refused' && reply.entry === undefined) return { kind: 'refused', intent }
  return hints
}

/**
 * Persist an intent, submit it at most once, and recover an unresolved reply only by lookup.
 * @returns A provider receipt, a reason to stop or an unresolved intent. Admission never proves landing.
 */
export async function enqueueReviewed(request: ReviewRequest, queue: ProtectedQueue): Promise<Stop | Observation> {
  const plan = prepare(request)
  if (plan.kind !== 'ready') return plan
  const { intent } = plan
  if (!queue || queue.provider !== intent.provider || queue.atomic !== true ||
      ![queue.enqueue, queue.lookup, queue.transact].every(method => typeof method === 'function'))
    return { kind: 'unsupported', reason: 'Need a protected writer with durable readback' }

  const transact = queue.transact.bind(queue)
  const enqueue = queue.enqueue.bind(queue), lookup = queue.lookup.bind(queue)
  try {
    const start = transact(journal => structuredClone(reserve(journal, intent)))
    if (start.kind !== 'send' && start.kind !== 'uncertain' && start.kind !== 'pending') return start
    let reply: Reply | undefined
    let allowed: boolean | undefined
    try {
      if (start.kind === 'send') {
        reply = await enqueue(intent, live => {
          allowed = allowed === undefined && allowsProtectedWrite(intent, live)
          return allowed
        })
        if (reply?.kind === 'queued' && !allowed) reply = undefined
      } else {
        reply = await lookup(intent, start.requestId)
      }
    } catch {
      // A transport failure may follow a committed write. Read the latest journal before reporting it.
    }
    return transact(journal => {
      const latest = journal.get(intent.key)
      if (!latest || !isDeepStrictEqual(latest.intent, intent)) return { kind: 'uncertain', intent } as const
      const observation = observe(latest, reply)
      journal.set(intent.key, observation)
      return structuredClone(observation)
    })
  } catch {
    return { kind: 'uncertain', intent }
  }
}
