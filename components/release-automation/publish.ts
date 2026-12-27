import type { ArtifactTarget, planArtifacts } from './plan.ts'
import type { RegistryObservation } from './observe.ts'

/** Frozen output of the planner, including the complete set of required artifacts. */
export type ReleasePlan = Exclude<ReturnType<typeof planArtifacts>, 'invalid'>
type Approval = ReleasePlan & { revision: number }
type Selection = { generation: string, selectedRevision: number | null }
type Upload = 'submitted' | 'refused' | 'rejected' | 'unknown'
type Progress = {
  verified: ArtifactTarget[]
  pending: ArtifactTarget[]
  uncertain: ArtifactTarget[]
  rejected: ArtifactTarget[]
}
type Result = (Progress & { kind: 'pending' | 'promoted' | 'current' | 'withheld' }) |
  'unapproved' | 'stale' | 'digestConflict' | 'uncertain'

/** One publisher's fenced access to the channel and all affected registry destinations. */
export interface PublicationLease {
  /** Unique writer generation at lock acquisition. Never reuse it on takeover. */
  readonly generation: string
  /**
   * Read the current writer, reviewed commit, preflighted approval and selection for this channel.
   * Each positive revision names one immutable approval. Null means the channel has no selection.
   */
  current(): Selection & { reviewedCommit: string, approval?: Approval }
  /** Independently read back the immutable version and its native checksum. */
  read(target: ArtifactTarget): Promise<RegistryObservation>
  /**
   * Share records across publishers, revisions and channels using the registry's version identity.
   * For npm and crates.io neither build metadata nor a platform label separates versions.
   * Null proves no unresolved send. A previous upload may land late. Only the current publisher
   * may retire an open attempt, after proof it was never sent or could not have been accepted.
   * A missing version alone cannot settle a crash between reservation and upload.
   */
  previous(target: ArtifactTarget): { kind: 'open' | 'rejected', digest: string } | null
  /** Persist the digest and state before returning true. Reject stale writers and overlapping sends. */
  record(target: ArtifactTarget, state: 'open' | 'rejected' | null): boolean
  /**
   * Fence submission at the effect and check the packed bytes. Both refused (retryable) and rejected
   * (deterministic input failure) must prove no acceptance. A timeout is unknown.
   * A version can become visible before channel promotion. If it needs another published artifact,
   * the host must withhold the upload until it verifies that dependency or return refused.
   */
  upload(target: ArtifactTarget): Promise<Upload>
  /**
   * Check writer, prior selection and exact approval at the destination, or serialize through one
   * surviving authority. Omit when neither is possible. False means the condition was lost.
   */
  promoteIfCurrent?(approval: Approval, expected: Selection): Promise<boolean>
}

/** Hold all affected destination locks through the callback and keep dispatch records across takeovers. */
export interface Publisher {
  lock(plan: ReleasePlan, run: (lease: PublicationLease) => Promise<Result>): Promise<Result>
}

function matches(a: ArtifactTarget, b: ArtifactTarget) {
  return a.registry === b.registry && a.name === b.name && a.version === b.version &&
    a.platform === b.platform && a.digest === b.digest
}

function approved(plan: ReleasePlan, approval?: Approval): approval is Approval {
  return !!approval && Number.isSafeInteger(approval.revision) && approval.revision > 0 &&
    plan.commit === approval.commit && plan.channel === approval.channel &&
    plan.targets.length === approval.targets.length && plan.targets.every((t, i) => matches(t, approval.targets[i]))
}

function verdict(target: ArtifactTarget, row: RegistryObservation) {
  if (!row?.target || !matches(target, row.target)) return 'uncertain'
  if (row.kind === 'verified') return row.digest === target.digest ? 'verified' : 'digestConflict'
  if (row.kind === 'conflict') return 'digestConflict'
  return row.kind === 'absent' ? 'absent' : 'uncertain'
}

async function read(lease: PublicationLease, target: ArtifactTarget) {
  try {
    return verdict(target, await lease.read(target))
  } catch {
    return 'uncertain'
  }
}

async function missing(target: ArtifactTarget, lease: PublicationLease, current: () => boolean, selected: boolean) {
  // Absence can change while waiting for the lock. A previous send can still land after another empty read.
  const before = await read(lease, target)
  if (before !== 'absent') return before
  if (selected) return 'uncertain'
  const prior = lease.previous(target)
  if (prior !== null) {
    if (prior?.kind !== 'rejected') return 'uncertain'
    if (prior.digest === target.digest) return 'rejected'
  }
  if (!current()) return 'stale'
  if (lease.record(target, 'open') !== true) return 'uncertain'
  if (!current()) return 'stale'
  let outcome: Upload
  try {
    outcome = await lease.upload(target)
  } catch {
    outcome = 'unknown'
  }
  const after = await read(lease, target)
  if (after === 'verified' || after === 'digestConflict') return after
  if (outcome !== 'refused' && outcome !== 'rejected') return 'uncertain'
  if (!current()) return 'stale'
  if (lease.record(target, outcome === 'rejected' ? 'rejected' : null) !== true) return 'uncertain'
  if (outcome === 'rejected') return 'rejected'
  return after === 'absent' ? 'pending' : 'uncertain'
}

/**
 * Reconcile one immutable release under current authority. No tag is ever removed on a lost reply.
 * @param input - A planner result and trusted observations from exact registry lookups.
 * @param publisher - The owner of durable upload records and conditional channel updates.
 * @returns Verified targets and remaining work, or a refusal. Deployment requires separate evidence.
 */
export async function reconcileRelease(
  input: ReleasePlan & { observed: readonly RegistryObservation[] }, publisher: Publisher,
): Promise<Result> {
  const { commit, channel } = input
  const targets = input.targets.map(({ registry, name, version, platform, digest }) =>
    Object.freeze({ registry, name, version, ...(platform === undefined ? {} : { platform }), digest }))
  const plan = Object.freeze({ commit, channel, targets: Object.freeze(targets) })
  const observations = targets.map(target => {
    const rows = input.observed.filter(row => row?.target && matches(target, row.target))
    return rows.length === 1 ? verdict(target, rows[0]) : 'uncertain'
  })
  try {
    return await publisher.lock(plan, async lease => {
      const generation = lease.generation
      const first = lease.current()
      if (!generation?.trim() || first.generation !== generation) return 'stale'
      if (first.reviewedCommit !== commit || !approved(plan, first.approval)) return 'unapproved'
      const { selectedRevision } = first, { revision } = first.approval
      if (selectedRevision !== null && (!Number.isSafeInteger(selectedRevision) ||
          selectedRevision < 1 || selectedRevision > revision)) return 'stale'
      if (observations.includes('digestConflict')) return 'digestConflict'
      function current() {
        const now = lease.current()
        return now.generation === generation && now.selectedRevision === selectedRevision &&
          now.reviewedCommit === commit && approved(plan, now.approval) && now.approval.revision === revision
      }

      const progress: Progress = { verified: [], pending: [], uncertain: [], rejected: [] }
      for (const [i, target] of targets.entries()) {
        const seen = observations[i]
        const result = seen === 'absent' ? await missing(target, lease, current, selectedRevision === revision) : seen
        if (result === 'stale' || result === 'digestConflict') return result
        progress[result].push(target)
      }
      if (!current()) return 'stale'
      if (progress.verified.length !== targets.length) return { ...progress, kind: 'pending' }
      if (selectedRevision === revision) return { ...progress, kind: 'current' }
      if (!targets.length || !lease.promoteIfCurrent) return { ...progress, kind: 'withheld' }
      const moved = await lease.promoteIfCurrent(Object.freeze({ ...plan, revision }), { generation, selectedRevision })
      return moved === true ? { ...progress, kind: 'promoted' } : 'stale'
    })
  } catch {
    // A lost lock or reply cannot prove non-acceptance. Leave the shared dispatch record in place.
    return 'uncertain'
  }
}
