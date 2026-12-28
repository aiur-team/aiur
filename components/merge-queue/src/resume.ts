import { isDeepStrictEqual as same } from 'node:util'
import { enqueueReviewed, type ProtectedQueue, type QueueJournal, type ReviewRequest } from './enqueue.ts'
import { confirmLanding, type LandingRead, type Submission } from './observe-landing.ts'

type Observation = QueueJournal extends Map<string, infer Row> ? Row : never
type Queued = Extract<Observation, { kind: 'queued' }>
type Resolution = ReturnType<typeof confirmLanding>
type Operation = { request: ReviewRequest, observation: Observation, settlement?: Resolution }

/** Keep every original admission and its resolution together, including departed entries. */
export type QueueRecord = { operations: Map<string, Operation> }

/** Share one trusted record across observers and writers for a target. Serialize and persist before returning. */
export type QueueStore = { transact<T>(decide: (saved: QueueRecord) => T): T }

/** Supply current authenticated history and membership for the original submission. A missing read settles nothing. */
export type QueueHost = Pick<ProtectedQueue, 'provider' | 'atomic' | 'enqueue' | 'lookup'> & {
  landing(submission: Submission): Promise<LandingRead | undefined>
}

/** A verified departure identifies one follow-up. Only a complete landing resolves every member. */
export type QueueLine = {
  key: string, members: Submission['members'], entry?: string
  state: Awaited<ReturnType<typeof enqueueReviewed>>['kind'] | Resolution['kind']
  commit?: string, reason?: string, followUp?: Extract<Resolution, { kind: 'left' }>['followUp']
}

function submission({ intent, entry }: Queued): Submission {
  const { action, key, provider, generation, repo, branch, base, policyRev, authorityRef, proofRefs, method, members } = intent
  return { action, key, provider, entry, generation, repo, branch, base, policyRev, authorityRef, proofRefs, method, members }
}

function resolution({ observation, settlement }: Operation) {
  if (settlement && observation.kind === 'queued' && same(settlement.request, submission(observation))) return settlement
}

function settled(operation: Operation) {
  const kind = resolution(operation)?.kind
  return kind === 'landed' || kind === 'left'
}

// Reuse admission's reservation rules. A final entry frees the target but never frees its own key.
function writer(store: QueueStore, host: QueueHost, request: ReviewRequest, recovering = false): ProtectedQueue {
  const { key } = request
  return {
    provider: host.provider, atomic: host.atomic,
    enqueue: host.enqueue?.bind(host), lookup: host.lookup?.bind(host),
    transact: decide => store.transact(({ operations }) => {
      const existing = operations.get(key)
      if (recovering && !existing) throw new Error('Original reservation unavailable')
      const journal: QueueJournal = new Map()
      if (existing) journal.set(key, existing.observation)
      else for (const [id, row] of operations) if (!settled(row)) journal.set(id, row.observation)
      const result = decide(journal)
      const observation = journal.get(key)
      if (observation && observation !== existing?.observation)
        operations.set(key, { ...(existing ?? { request }), observation })
      return result
    }),
  }
}

// A group read may have waited behind another observer. Check every saved approval under the same lock.
function settleGroup(operations: QueueRecord['operations'], original: Submission, read: LandingRead) {
  const { admissions } = read
  if (!Array.isArray(admissions) || admissions.length < 2 || read.exit ||
      !admissions.some(item => same(item, original))) return false

  const updates = new Map<Operation, Resolution>()
  for (const item of admissions) {
    const sibling = operations.get(item?.key)
    if (!sibling || sibling.observation.kind !== 'queued' || !same(submission(sibling.observation), item)) return false
    const prior = resolution(sibling)
    if (prior?.kind === 'left') return false
    const result = confirmLanding(item, read, prior)
    if (result.kind !== 'landed' || result.commit !== read.history?.path?.[0]?.commit) return false
    updates.set(sibling, result)
  }
  if (updates.size !== admissions.length) return false
  for (const [row, result] of updates) row.settlement = result
  return true
}

// A partial association can mention another queued PR. That evidence must survive its next read too.
function rememberMembership(operations: QueueRecord['operations'], original: Submission, read: LandingRead) {
  const evidence = { ...read, admissions: undefined, exit: undefined }
  for (const row of operations.values()) {
    if (row.observation.kind !== 'queued' || settled(row)) continue
    const plan = submission(row.observation)
    if (plan.provider !== original.provider || plan.generation !== original.generation ||
        plan.repo !== original.repo || plan.branch !== original.branch || plan.base !== original.base) continue
    const held = confirmLanding(plan, evidence, resolution(row))
    if (held.kind === 'uncertain' && held.observed) row.settlement = held
  }
}

async function settle(store: QueueStore, host: QueueHost, observation: Queued) {
  const original = submission(observation)
  let read: LandingRead | undefined
  try {
    read = structuredClone(await host.landing(structuredClone(original)))
  } catch {
    return
  }
  if (!read) return
  store.transact(({ operations }) => {
    const current = operations.get(original.key)
    if (!current || settled(current) || !same(current.observation, observation)) return
    if (read.admissions && read.admissions.length > 1) {
      if (!settleGroup(operations, original, read)) rememberMembership(operations, original, read)
      return
    }
    const result = confirmLanding(original, read, resolution(current))
    current.settlement = result
    if (result.kind === 'uncertain' && result.observed && !read.exit) rememberMembership(operations, original, read)
  })
}

function line(key: string, row: Operation): QueueLine {
  const { observation } = row, result = resolution(row)
  const { kind: state, intent: { members } } = observation
  const identity = { key, members, ...('entry' in observation && { entry: observation.entry }) }
  if (!result || result.kind === 'uncertain') return { ...identity, state }
  if (result.kind === 'left') return { ...identity, state: 'left', followUp: result.followUp }
  return { ...identity, state: result.kind, commit: result.commit }
}

/**
 * Recover original submissions by lookup and reconcile their target history before any new admissions.
 * @param next - Explicit requests with current approval and checks. Pass an empty list to observe only.
 * @returns Saved outcomes and any unsent requests. An exit never closes or resubmits a pull request.
 */
export async function resumeQueue(store: QueueStore, host: QueueHost, next: readonly ReviewRequest[]): Promise<QueueLine[]> {
  const requests = structuredClone(next)
  const known = store.transact(({ operations }) => structuredClone([...operations]))
  for (const [, row] of known) {
    if (settled(row) || row.observation.kind === 'refused' || row.observation.intent.provider !== host.provider) continue
    const observation = row.observation.kind === 'queued' ? row.observation
      : await enqueueReviewed(row.request, writer(store, host, row.request, true))
    if (observation.kind === 'queued') await settle(store, host, observation)
  }
  const refused: QueueLine[] = []
  for (const request of requests) {
    const answer = await enqueueReviewed(request, writer(store, host, request))
    if (!('intent' in answer)) {
      const members = request.admission.members.map(({ pr, head }) => ({ pr, head }))
      refused.push({ key: request.key, members, state: answer.kind, reason: answer.reason })
    }
  }
  const saved = store.transact(({ operations }) => structuredClone([...operations].map(([key, row]) => line(key, row))))
  return [...saved, ...refused]
}
