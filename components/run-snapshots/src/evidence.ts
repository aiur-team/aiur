import { snapshot, type Request, type RunEvent, type Snapshot } from './snapshot.ts'

/** One verifier observation. Position is when the journal saved it, regardless of when the check ran. */
export type VerificationCheck = {
  scope: Omit<RunEvent['scope'], 'attempt'> & { attempt: string | null }
  position: number, digest: string | null, verificationScope: string | null
  result: 'pass' | 'fail' | 'unfinished'
}

/** Expected change and inclusive run window, with independently observed target membership and reachability. */
export type MergeRequest = {
  repository: string, target: string, change: string, fromMs: number, untilMs: number
  evidence: {
    position: number, repository: string, target: string, members: readonly string[]
    commit: string, mergedMs: number, targetReachable: boolean
  } | null
}

/** Query one attempt with the runner's output digest and the checks recorded in the same journal. */
export type EvidenceRequest = Omit<Request, 'terminal'> & {
  terminal: (NonNullable<Request['terminal']> & { digest: string | null }) | null
  verificationScope: string, checks: readonly VerificationCheck[], merge?: MergeRequest
}

/** The latest applicable check may be inconclusive. A merge is independent of that check and the exit code. */
export type QualifiedSnapshot = Omit<Snapshot, 'verified'> & {
  digest: string | null, verificationScope: string, verified: boolean | null
  checkPosition: number | null, mergeCommit: string | null
}

const named = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const position = (n: number) => Number.isSafeInteger(n) && n >= 0

function qualifyingCommit({ merge, through }: EvidenceRequest) {
  const proof = merge?.evidence
  if (!proof || proof.position > through || proof.targetReachable !== true) return null
  const { repository, target, change, fromMs, untilMs } = merge
  if (![repository, target, change, proof.commit].every(named) ||
      proof.repository !== repository || proof.target !== target ||
      !Array.isArray(proof.members) || !proof.members.includes(change) ||
      ![fromMs, untilMs, proof.mergedMs].every(Number.isSafeInteger) ||
      proof.mergedMs < fromMs || proof.mergedMs > untilMs) return null
  return proof.commit
}

function verdict(request: EvidenceRequest, digest: string | null) {
  const { project, run, attempt, verificationScope, checks, through } = request
  let checkPosition: number | null = null, verified: boolean | null = null
  if (!digest || !named(verificationScope)) return { checkPosition, verified }
  for (const check of checks) {
    const { scope, position, result } = check
    if (position > through || scope.project !== project || scope.run !== run ||
        (named(scope.attempt) && scope.attempt !== attempt) ||
        (named(check.digest) && check.digest !== digest) ||
        (named(check.verificationScope) && check.verificationScope !== verificationScope)) continue
    // An unnamed check might concern these bytes. It cannot leave an older pass in force.
    const exact = scope.attempt === attempt && check.digest === digest && check.verificationScope === verificationScope
    const answer = exact && (result === 'pass' || result === 'fail') ? result === 'pass' : null
    if (checkPosition === null || position > checkPosition) {
      checkPosition = position
      verified = answer
    } else if (position === checkPosition && answer !== verified) verified = null
  }
  return { checkPosition, verified }
}

/**
 * Project the saved prefix, then qualify verification and optional landing evidence at that same cut.
 * @returns A snapshot with a null verdict for missing, unfinished or conflicting evidence, or the read refusal.
 */
export function qualifyReceipt(request: EvidenceRequest): QualifiedSnapshot | 'bad-position' | 'wrong-scope' {
  const view = snapshot(request)
  if (typeof view === 'string') return view
  const { terminal, verificationScope, checks, merge } = request
  if ((terminal && !position(terminal.position)) || !checks.every(check => position(check.position)) ||
      (merge?.evidence && !position(merge.evidence.position))) return 'bad-position'
  const digest = terminal && terminal.position <= view.position && named(terminal.digest) ? terminal.digest : null
  return { ...view, digest, verificationScope, ...verdict(request, digest), mergeCommit: qualifyingCommit(request) }
}
