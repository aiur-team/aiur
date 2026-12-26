// Names the exact result a reviewer needs. Capture each route or screen size as its own context.
export type Requirement = {
  id: string, kind: string, context: string, producer: string
  // A commit check holds for any PR on that commit. A PR check also binds the PR, its scope and the policy.
  scope: 'commit' | 'pr'
  // The approved case, settings and pinned inputs, resolved by the trusted caller.
  checkRef?: string
  artifact?: boolean // Needs the SHA-256 digest of the reviewed file.
}

// Read from the provider by a trusted caller, never from a PR, log or worker message.
// attempt names one run attempt, unique for its producer. order is the provider's confirmed sequence.
export type Evidence = {
  repo: string, sha: string, kind: string, context: string, producer: string
  attempt: string, order?: number, result: string, digest?: string
  pr?: number, scopeHash?: string, policyRev?: string, checkRef?: string
}

export type Input = {
  repo: string, pr: number, head: string, scopeHash: string, policyRev: string
  required: readonly Requirement[]
  checksComplete: boolean // True only after every page was read.
  evidence: readonly Evidence[]
}

type Verdict = 'satisfied' | 'missing' | 'stale' | 'failed' | 'unknown'
export type Report = { head: string } & Record<Verdict, string[]>

const text = (s: unknown) => typeof s === 'string' && s.trim().length > 0

function classify(need: Requirement, input: Input): Verdict {
  // An unread page could hold a newer attempt.
  if (input.checksComplete !== true) return 'unknown'
  const runs = input.evidence.filter(e => e.repo === input.repo && e.producer === need.producer && e.context === need.context &&
    (need.scope === 'commit' || e.pr === undefined || e.pr === input.pr))
  const ofKind = (e: Evidence) => e.kind === need.kind
  let latest = runs.filter(e => e.sha === input.head)
  if (!latest.some(ofKind)) return runs.some(ofKind) ? 'stale' : 'missing'

  // Choose the newest attempt before looking at what it covers, so a later
  // cancelled, pending or narrower run never exposes an older pass.
  const severalAttempts = () => latest.some(e => e.attempt !== latest[0].attempt)
  if (severalAttempts()) {
    // One missing order gives NaN, which matches no attempt and ends as unknown.
    const newest = Math.max(...latest.map(e => e.order ?? NaN))
    latest = latest.filter(e => e.order === newest)
    if (severalAttempts()) return 'unknown'
  }
  const found = latest.find(ofKind)
  if (!found) return 'unknown'

  const bound: [unknown, unknown][] = need.scope === 'pr'
    ? [[found.pr, input.pr], [found.scopeHash, input.scopeHash], [found.policyRev, input.policyRev]] : []
  if (need.checkRef !== undefined) bound.push([found.checkRef, need.checkRef])
  if (bound.some(([seen]) => seen === undefined)) return 'unknown'
  if (bound.some(([seen, wanted]) => seen !== wanted)) return 'stale'

  if (found.result === 'failure') return 'failed'
  // Skipped, cancelled, timed out, pending and unfamiliar results prove nothing.
  return found.result === 'success' && (!need.artifact || /^sha256:[a-f0-9]{64}$/.test(found.digest ?? '')) ? 'satisfied' : 'unknown'
}

// Match each requirement to its own current evidence. This reports facts. It
// approves nothing, and the caller must check the head again before acting.
export function verify(input: Input): Report | 'invalidEvidence' {
  const { repo, pr, head, scopeHash, policyRev, required, evidence } = input
  // With no requirements, an empty report could be mistaken for a pass.
  if (![repo, scopeHash, policyRev].every(text) || !Number.isSafeInteger(pr) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head) ||
      !required.length || new Set(required.map(need => need.id)).size !== required.length ||
      !required.every(need => [need.id, need.kind, need.context, need.producer, need.checkRef ?? 'none'].every(text) &&
        (need.scope === 'commit' || need.scope === 'pr'))) return 'invalidEvidence'

  // One attempt cannot report two different things. An exact copy adds nothing.
  const seen = new Map<string, string>()
  for (const e of evidence) {
    const key = JSON.stringify([e.repo, e.producer, e.context, e.kind, e.attempt])
    const content = JSON.stringify([e.sha, e.order, e.result, e.digest, e.pr, e.scopeHash, e.policyRev, e.checkRef])
    if (!text(e.attempt) || (seen.get(key) ?? content) !== content) return 'invalidEvidence'
    seen.set(key, content)
  }

  const report: Report = { head, satisfied: [], missing: [], stale: [], failed: [], unknown: [] }
  for (const need of required) report[classify(need, input)].push(need.id)
  return report
}
