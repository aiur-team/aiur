import { decide, type Snapshot } from './decide.ts'

// The claim generation fences the writer. The ticket generation changes on reopen.
// The two numbers are unrelated and are never compared.
export type Closure = {
  ref: string, scope: string, generation: string, proof: string
  claim: { holder: string, generation: string }
}
export type Proof = { ref: string, scope: string, generation: string, outcome: 'merged' | 'noChange' | 'cancelled' }
export type Edit = {
  ref: string, scope: string, expectedRevision: string, expectedGeneration: string
  claimGeneration: string, outcome: Proof['outcome'], proof: string, key: string
}
export type Tracker = {
  // A fresh read, including the proof saved with an existing closure.
  read(ref: string, scope: string): Promise<Snapshot | null>
  // Looked up from the landing owner, or from the owner's recorded cancellation.
  proof(id: string): Promise<Proof | null>
  // The current lease by the claim authority's own clock, or null once it has expired.
  claim(ref: string, scope: string): Promise<{ holder: string, generation: string } | null>
  permitted(outcome: Proof['outcome'], ref: string, scope: string): Promise<boolean>
  // Supply this only if the destination checks the revision, generation and claim during the edit.
  close?(edit: Edit): Promise<'changed' | 'stale'>
}
export type Closed = { kind: 'closed', wrote: boolean, delivered: boolean | null }
type Result = Closed | { kind: 'stale' | 'held' | 'forbidden' | 'unsupported' | 'uncertain', reason: string }

export async function closeIfCurrent(request: Closure, tracker: Tracker): Promise<Result> {
  const { ref, scope, generation, claim } = request
  const stop = (kind: Exclude<Result['kind'], 'closed'>, reason: string): Result => ({ kind, reason })
  const current = (row: { ref: string, scope: string, generation: string }) =>
    row.ref === ref && row.scope === scope && row.generation === generation
  const read = () => tracker.read(ref, scope).catch(() => null)

  const before = await read()
  if (!before) return stop('uncertain', 'ticket unavailable')
  if (!current(before)) return stop('stale', 'ticket generation')
  // Report how it was really closed, not how this caller hoped to close it.
  if (before.evidence.closed) return { kind: 'closed', wrote: false, delivered: decide(before).delivered }

  const proof = await tracker.proof(request.proof).catch(() => null)
  if (!proof) return stop('uncertain', 'proof unavailable')
  if (!current(proof)) return stop('stale', 'proof')
  const { outcome } = proof
  const lease = await tracker.claim(ref, scope).catch(() => null)
  if (!lease || lease.holder !== claim.holder || lease.generation !== claim.generation) return stop('stale', 'claim')
  if (await tracker.permitted(outcome, ref, scope).catch(() => false) !== true) return stop('forbidden', outcome)

  if (outcome === 'cancelled') {
    // The owner may cancel held or unfinished work, but never from under a live attempt.
    const { complete, attempt } = before.evidence
    if (!complete) return stop('held', 'incomplete snapshot')
    if (attempt !== 'none' && attempt !== 'stopped') return stop('held', 'attempt ' + attempt)
  } else {
    const { action, reason } = decide({ ...before, evidence: { ...before.evidence, proof: outcome } })
    if (action !== 'close') return stop('held', reason)
  }
  if (!tracker.close) return stop('unsupported', 'conditional close')

  const written = await tracker.close({
    ref, scope, expectedRevision: before.revision, expectedGeneration: generation, claimGeneration: claim.generation,
    outcome, proof: request.proof, key: JSON.stringify([scope, ref, generation, 'close', request.proof]),
  }).catch(() => 'lost' as const)
  if (written === 'stale') return stop('stale', 'changed before the write')

  // A reply alone proves nothing, and a lost reply is never sent again here.
  const after = await read()
  if (!after || !current(after) || !after.evidence.closed || after.evidence.proof !== outcome) return stop('uncertain', 'closure not confirmed')
  return { kind: 'closed', wrote: true, delivered: decide(after).delivered }
}
