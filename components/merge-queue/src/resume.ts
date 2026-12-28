import { isDeepStrictEqual as same } from 'node:util'
import { enqueueReviewed, type ProtectedQueue, type QueueJournal, type ReviewRequest } from './enqueue.ts'
import { confirmLanding, observedHeads, type LandingRead, type Submission } from './observe-landing.ts'

type Observation = QueueJournal extends Map<string, infer Row> ? Row : never
type Queued = Extract<Observation, { kind: 'queued' }>
type Resolution = ReturnType<typeof confirmLanding>
type Operation = { request: ReviewRequest, observation: Observation, settlement?: Resolution, associatedAt?: string }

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
      if (observation && observation !== existing?.observation && !(existing?.associatedAt && observation.kind === 'refused'))
        operations.set(key, { ...(existing ?? { request }), observation })
      return result
    }),
  }
}

// A group read may have waited behind another observer. Check every saved approval under the same lock.
function settleGroup(operations: QueueRecord['operations'], original: Submission, read: LandingRead) {
  const { admissions } = read
  if (!Array.isArray(admissions) || admissions.length < 2) return
  const group = new Map<string, Operation>()
  for (const item of admissions) {
    const sibling = operations.get(item?.key)
    if (!sibling || sibling.observation.kind !== 'queued' || !same(submission(sibling.observation), item) ||
        group.has(item.key) || item.provider !== original.provider || item.generation !== original.generation ||
        item.repo !== original.repo || item.branch !== original.branch || item.base !== original.base) return
    group.set(item.key, sibling)
  }
  const current = group.get(original.key)
  if (!current) return

  // The host can retain group metadata on a departure. Its receipt covers only the named entry.
  if (read.exit) {
    const result = confirmLanding(original, read, resolution(current))
    if (result.kind === 'left') {
      if (!current.associatedAt) current.settlement = result
      return
    }
  }

  const updates = new Map<Operation, Resolution>()
  for (const item of admissions) {
    const sibling = group.get(item.key)!
    const prior = resolution(sibling)
    if (prior?.kind === 'left') return
    const result = confirmLanding(item, read, prior)
    if (result.kind !== 'landed' || result.commit !== read.history?.path?.[0]?.commit) return
    updates.set(sibling, result)
  }
  for (const [row, result] of updates) row.settlement = result
}

// A PR may already appear on the target before its enqueue receipt arrives. Preserve that fact across lookup.
function rememberMembership(operations: QueueRecord['operations'], original: Submission, read: LandingRead) {
  const seen = observedHeads(original, read)
  if (!seen) return
  for (const row of operations.values()) {
    const { intent, kind } = row.observation
    if (kind === 'refused' || row.associatedAt || settled(row)) continue
    if (intent.provider !== original.provider || intent.generation !== original.generation ||
        intent.repo !== original.repo || intent.branch !== original.branch || intent.base !== original.base) continue
    if (intent.members.some(a => seen.members.some(b => same(a, b)))) row.associatedAt = seen.commit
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
    if (!current || !same(current.observation, observation)) return
    rememberMembership(operations, original, read)
    if (settled(current)) return
    const { admissions } = read
    if (admissions !== undefined) {
      if (!Array.isArray(admissions)) return
      if (admissions.length > 1) return settleGroup(operations, original, read)
      if (admissions.length === 1 && !same(admissions[0], original)) return
    }
    const result = confirmLanding(original, read, resolution(current))
    if (result.kind !== 'left' || !current.associatedAt) current.settlement = result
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
