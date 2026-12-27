import { evaluateReview, type ReviewInput } from './policy.ts'

/** 1 is low and 3 is high. */
export type Risk = 1 | 2 | 3
/** One open finding as the reviewer recorded it. Leave out a finding whose correction was verified. */
export type Finding = {
  id: string
  head: string // the revision on which the reviewer saw it
  risk: Risk
  binding: boolean // the reviewer requires a resolution at any risk
  digest: string // covers the cited lines and the evidence
  // Copy id, head and digest from what the human saw. Never fill them from the current finding.
  dismissal?: { by: string, id: string, head: string, digest: string, rationale: string }
}
/** The review of one revision with its open findings. The host verifies every identity and the coverage. */
export type FindingsInput = ReviewInput & {
  policy: ReviewInput['policy'] & { threshold: Risk }
  findings: readonly Finding[]
}

const isRisk = (value: unknown) => value === 1 || value === 2 || value === 3
const filled = (value: unknown) => typeof value === 'string' && value.trim() !== ''

// Reviewers write this text, so do not trust its shape.
function readable(finding: Finding | null | undefined) {
  return filled(finding?.id) && filled(finding?.head) && filled(finding?.digest) && isRisk(finding?.risk) && typeof finding?.binding === 'boolean'
}

function dismissed({ id, head, digest, dismissal }: Finding, { policy, author, provenance, head: current }: FindingsInput) {
  if (!dismissal || !filled(dismissal.by) || !filled(dismissal.rationale)) return false
  const { by } = dismissal
  // Outside work, or work of an unknown author, needs the owner, as it does for an approval.
  const ownerOnly = provenance !== 'internal' || !filled(author)
  // GitHub names ignore letter case, so another spelling is not another person.
  return head === current && dismissal.head === head && dismissal.id === id && dismissal.digest === digest && policy.humans.includes(by) &&
    by.trim().toLowerCase() !== author?.trim().toLowerCase() && (!ownerOnly || by === policy.owner)
}

/**
 * Add the open findings to the review decision for one head. A finding at or above the threshold, or a binding one,
 * blocks until an authorized independent human dismisses this finding, on this head and evidence, with a reason.
 * @param simulate - Another threshold to try. It changes only `forecast`.
 * @returns The decision of `evaluateReview` with `blocking` and its reasons, or `incompleteEvidence`.
 * It grants no merge authority. Ask again with current facts in the step that lands.
 */
export function reviewFindings(input: FindingsInput, simulate?: Risk) {
  const review = evaluateReview(input), { policy, findings } = input
  if (review.kind !== 'resolved' || !isRisk(policy.threshold) || (simulate !== undefined && !isRisk(simulate)) ||
      !Array.isArray(findings) || !Array.from(findings).every(readable)) return { kind: 'incompleteEvidence' } as const

  const decide = (threshold: Risk) => {
    const blocking = findings.filter(finding => (finding.binding || finding.risk >= threshold) && !dismissed(finding, input))
      .map(({ id, risk, binding }) => ({ id, risk, binding }))
    return { threshold, blocking, requiresHuman: review.requiresHuman || blocking.length > 0,
      reasons: [...review.reasons, ...blocking.map(({ id, risk }) =>
        'Finding ' + JSON.stringify(id) + ' with risk ' + risk + ' needs a documented dismissal by an authorized independent human')] }
  }
  return { ...review, ...decide(policy.threshold), ...(simulate !== undefined && { forecast: decide(simulate) }) }
}
