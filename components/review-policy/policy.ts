type Mode = 'required' | 'off'
type Rule = { ticket: string, pr?: number, mode: Mode }

/**
 * Trusted target policy, identities and evidence for one PR revision. Only linked references come from
 * editable PR text.
 */
export type ReviewInput = {
  repository: string
  pr: number
  head: string
  policyRev: string
  policy: {
    repository: string
    revision: string
    mode: Mode
    humanOnly: boolean
    owner: string
    humans: readonly string[]
    tickets: readonly Rule[]
  }
  ticket?: string // independently verified assignment in the target repository
  linked: readonly { repository: string, ticket: string }[]
  author: string
  provenance: 'internal' | 'external' | 'fork' | 'donor' | 'unknown'
  coverage: { reviews: boolean, threads: boolean, findings: boolean }
  approvals: readonly { by: string, head: string }[] // standing approvals on this PR
  attestedHead?: string
  handoffHead?: string
}

/**
 * Explain which review policy applies and which approvals are missing for this head. The result grants no
 * merge authority. The host supplies authenticated account IDs. An alternate spelling can only deny independence.
 */
export function evaluateReview(input: ReviewInput) {
  const { repository, pr, head, policyRev, policy, coverage, ticket } = input
  if (!repository?.trim() || !head?.trim() || !policyRev?.trim() ||
      !Number.isSafeInteger(pr) || pr < 1 || policy.repository !== repository ||
      policy.revision !== policyRev || !['required', 'off'].includes(policy.mode) ||
      policy.tickets.some(rule => !['required', 'off'].includes(rule.mode)) ||
      typeof policy.humanOnly !== 'boolean' || coverage?.reviews !== true ||
      coverage.threads !== true || coverage.findings !== true) {
    return { kind: 'incompleteEvidence' } as const
  }

  const linked = new Set(input.linked.filter(link => link.repository === repository)
    .map(link => link.ticket))
  // A linked ticket can only add review, so its required rule counts on any PR.
  const required = policy.tickets.filter(rule => rule.mode === 'required' &&
    (linked.has(rule.ticket) || (rule.ticket === ticket && (rule.pr === undefined || rule.pr === pr))))
    .map(rule => rule.ticket).sort()
  const exception = ticket?.trim() && policy.tickets.some(rule =>
    rule.mode === 'off' && rule.ticket === ticket && rule.pr === pr)

  let mode = policy.mode
  let source = repository + ' repository'
  const ownerOnly = input.provenance !== 'internal' || !input.author?.trim()
  if (ownerOnly) {
    mode = 'required'
    source = repository + ' verified owner policy'
  } else if (policy.humanOnly) {
    mode = 'required'
    source = repository + ' human-only policy'
  } else if (required.length) {
    mode = 'required'
    source = repository + ' ticket #' + required[0]
  } else if (exception) {
    mode = 'off'
    source = repository + ' ticket #' + ticket
  }

  const reasons: string[] = []
  let approvedBy: string | undefined
  if (mode === 'required') {
    approvedBy = input.approvals.filter(({ by, head: reviewed }) =>
      reviewed === head && by.trim() && by.trim().toLowerCase() !== input.author?.trim().toLowerCase() &&
      policy.humans.includes(by) && (!ownerOnly || by === policy.owner)).map(a => a.by).sort()[0]
    if (!approvedBy) reasons.push(ownerOnly ? 'Verified human owner approval required on this head'
      : 'Independent human approval required on this head')
  } else {
    if (input.attestedHead !== head) reasons.push('Worker self-review required on this head')
    if (input.handoffHead !== head) reasons.push('Worker handoff required on this head')
  }
  return { kind: 'resolved', repository, pr, head, policyRev, mode, source,
    requiresHuman: mode === 'required', approvedBy, reasons } as const
}
