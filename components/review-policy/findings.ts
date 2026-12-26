import { evaluateReview, type ReviewInput } from './policy.ts'

type Threshold = 1 | 2 | 3 // 1 is low risk, 3 is high
export type Finding = {
  id: string, head: string, digest: string // digest covers the finding's current evidence
  binding: boolean // false for a suggestion
  risk?: number
  dismissal?: { by: string, digest: string, rationale: string }
}
export type FindingsInput = Omit<ReviewInput, 'policy'> & {
  policy: ReviewInput['policy'] & { threshold: Threshold }
  // Every finding still on the PR. A reply or a closed thread does not remove one.
  findings: readonly Finding[]
  // Preview another threshold. It never changes the decision.
  simulateThreshold?: number
}
type Blocking = { id: string, digest: string, risk: number, reason: string }

const level = (value: unknown): value is Threshold => value === 1 || value === 2 || value === 3
const text = (value: unknown) => typeof value === 'string' && value.trim() !== ''

// List each finding that still blocks this head. This preview never posts, dismisses or lands anything.
export function reviewFindings(input: FindingsInput) {
  const { head, policyRev, policy, author, findings, simulateThreshold } = input
  // The review policy already checks repository, revision and complete coverage.
  if (evaluateReview(input).kind !== 'resolved') return { kind: 'incompleteEvidence', gaps: ['policy or coverage'] } as const
  const gaps = level(policy.threshold) ? [] : ['threshold']
  for (const [i, finding] of findings.entries()) {
    if (!text(finding.id) || !text(finding.head) || !text(finding.digest) || typeof finding.binding !== 'boolean') gaps.push('findings[' + i + ']')
    // Unknown risk is not low risk. A suggestion needs no risk.
    else if (finding.binding && !level(finding.risk)) gaps.push('risk of ' + finding.id)
  }
  if (gaps.length) return { kind: 'incompleteEvidence', gaps } as const

  const ownerOnly = input.provenance !== 'internal' || !text(author)
  function refusal({ head: found, digest, dismissal }: Finding) {
    if (found !== head) return 'Recheck this finding on the current head'
    if (!dismissal) return 'Independent human dismissal required'
    const { by } = dismissal
    if (by === author) return 'The author cannot dismiss a finding'
    if (!policy.humans.includes(by) || (ownerOnly && by !== policy.owner)) return ownerOnly ? 'Dismissal by the verified human owner required' : 'Dismissal by an authorized human required'
    if (dismissal.digest !== digest) return 'The dismissal is for different evidence'
    if (!text(dismissal.rationale)) return 'The dismissal needs a written reason'
  }
  // Judge each finding alone. Clearing the highest risk says nothing about the others.
  const blockingAt = (threshold: number) => findings.flatMap((finding): Blocking[] => {
    const { id, digest, binding, risk } = finding
    const reason = binding && risk! >= threshold && refusal(finding)
    return reason ? [{ id, digest, risk: risk!, reason }] : []
  })
  return { kind: 'resolved', head, policyRev, threshold: policy.threshold, blocking: blockingAt(policy.threshold),
    ...(simulateThreshold !== undefined && {
      forecast: level(simulateThreshold) ? { threshold: simulateThreshold, blocking: blockingAt(simulateThreshold) } : 'invalid' as const,
    }) } as const
}
