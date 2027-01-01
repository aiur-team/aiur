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

function dismissed({ id, head, digest, dismissal }: Finding, { policy, author, provenance, head: current }: FindingsInput,
  excluded: readonly string[] = []) {
  if (!dismissal || !filled(dismissal.by) || !filled(dismissal.rationale)) return false
  const { by } = dismissal
  // Outside work, or work of an unknown author, needs the owner, as it does for an approval.
  const ownerOnly = provenance !== 'internal' || !filled(author)
  // GitHub names ignore letter case, so another spelling is not another person.
  return head === current && dismissal.head === head && dismissal.id === id && dismissal.digest === digest && policy.humans.includes(by) &&
    !excluded.includes(by.trim().toLowerCase()) && by.trim().toLowerCase() !== author?.trim().toLowerCase() && (!ownerOnly || by === policy.owner)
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
    const blocking = findings.filter(finding => (finding.binding || finding.risk >= threshold) && !dismissed(finding, input, review.model?.excluded))
      .map(({ id, risk, binding }) => ({ id, risk, binding }))
    return { threshold, blocking, requiresHuman: review.requiresHuman || blocking.length > 0,
      reasons: [...review.reasons, ...blocking.map(({ id, risk }) =>
        'Finding ' + JSON.stringify(id) + ' with risk ' + risk + ' needs a documented dismissal by an authorized independent human')] }
  }
  return { ...review, ...decide(policy.threshold), ...(simulate !== undefined && { forecast: decide(simulate) }) }
}

/**
 * Bind the review to the target the worker or reviewer saw. Supply authenticated facts again at submission.
 * @returns `evaluated` names the ticket that the host gave as the assignment, or null. Linked tickets never count as one.
 * It stays outside the receipt, whose decision a queue saves and compares. It does not prove that the assignment is still current.
 */
export function reviewForLanding(input: FindingsInput, scope: {
  branch: string, base: string, queued: boolean, dropsOldApprovals: boolean, objections: readonly string[]
}) {
  const incomplete = { kind: 'incompleteEvidence' } as const
  if (!filled(scope?.branch) || !filled(scope.base) || typeof scope.queued !== 'boolean' ||
      typeof scope.dropsOldApprovals !== 'boolean' || !Array.isArray(scope.objections) ||
      !Array.from(scope.objections).every(filled) || !filled(input?.policy?.owner) ||
      !filled(input.author) || !Array.isArray(input.policy.humans) || !Array.from(input.policy.humans).every(filled) ||
      !Array.isArray(input.approvals) || !Array.from(input.approvals).every(a => filled(a?.by) && filled(a?.head)) ||
      !Array.isArray(input.linked) || !Array.from(input.linked).every(link => filled(link?.repository) && filled(link?.ticket)) ||
      !Array.isArray(input.policy.tickets) || !Array.from(input.policy.tickets).every(rule => filled(rule?.ticket))) return incomplete

  const review = reviewFindings(input)
  if (review.kind !== 'resolved') return incomplete
  const { head, pr, repository: repo, policyRev, source, mode, approvedBy } = review
  const { author, provenance } = input
  const { branch, base, queued } = scope
  const reasons = [...review.reasons]
  const reviewers = new Set([input.policy.owner, ...input.policy.humans].map(id => id.trim().toLowerCase()))
  const reviewer = input.modelReview?.kind === 'model' ? input.modelReview.reviewer : undefined
  if (reviewer?.authorized === true && filled(reviewer.actor)) reviewers.add(reviewer.actor.trim().toLowerCase())
  for (const by of scope.objections) {
    if (reviewers.has(by.trim().toLowerCase()))
      reasons.push('Changes requested by ' + by)
  }
  if (mode === 'required' && queued && !scope.dropsOldApprovals) reasons.push('The queue keeps old approvals')
  if (review.model && (review.model.branch !== branch || review.model.base !== base))
    reasons.push('Model review covers a different target')
  const modelReview = review.model && { key: review.model.key, writers: review.model.writers }
  const identity = { source, author, provenance, queued, ...(modelReview && { modelReview }) }
  const decision = mode === 'required' ? { ...identity, mode, reviewer: approvedBy }
    : { ...identity, mode, attestedHead: input.attestedHead, handoffHead: input.handoffHead }
  const receipt = { repo, branch, base, pr, head, policyRev, approved: !reasons.length,
    independentHuman: approvedBy !== undefined, decision }
  // The policy ignores a blank ticket, so it is no assignment here either.
  const ticket = input.ticket?.trim() ? input.ticket : null
  return { kind: 'resolved', reasons, receipt, evaluated: { repository: repo, ticket } } as const
}
