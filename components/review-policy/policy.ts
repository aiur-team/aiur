type Mode = 'required' | 'off'
type Rule = { ticket: string, pr?: number, mode: Mode }

// The host joins each actual Runner receipt to Models' canonical family. Never infer it from a login or a requested route.
type ModelRun = {
  actor: string, principals: readonly string[], attempt: string, receipt: string, family: string | null
}

/**
 * Authenticated authorship and review for the complete diff. The evidence reference covers this
 * subject and current authority. Supply every principal each worker represents, including delegates.
 * A model worker cannot supply a human approval or dismissal, even under a shared account.
 */
export type ModelReview = {
  repository: string, pr: number, author: string, head: string, policyRev: string, branch: string, base: string
  complete: boolean, evidenceRef: string
} & (
  | { kind: 'unassisted' } // positive evidence of no model-written changes
  // Retain the writers even when policy does not require an independent model reviewer.
  | { kind: 'model', writers: readonly ModelRun[], reviewer?: ModelRun & {
    approved: boolean, authorized: boolean, fresh: boolean, readOnly: boolean
  } }
)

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
    /** The trusted target’s review_policy.require_different_model. Off unless selected. */
    requireDifferentModel?: boolean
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
  modelReview?: ModelReview
  attestedHead?: string
  handoffHead?: string
}

const text = (s: unknown): s is string => typeof s === 'string' && s.trim() !== ''
const actor = (s: string) => s.trim().toLowerCase()
const identified = (run: ModelRun) => [run?.actor, run?.attempt, run?.receipt].every(text) &&
  Array.isArray(run.principals) && Array.from(run.principals).every(text)
const represented = (run: ModelRun) => [run.actor, ...run.principals].map(actor)
const identity = (run: ModelRun) => [run.actor, run.attempt, run.receipt, run.family, represented(run)]

function modelEvidence({ modelReview: proof, repository, pr, head, policyRev, author, policy }: ReviewInput) {
  if (!proof || proof.complete !== true || proof.repository !== repository || proof.pr !== pr ||
      proof.head !== head || proof.author !== author || proof.policyRev !== policyRev ||
      ![proof.branch, proof.base, proof.evidenceRef, author].every(text)) return
  const { branch, base, evidenceRef } = proof
  if (proof.kind === 'unassisted' && !('writers' in proof || 'reviewer' in proof))
    return { branch, base, writers: [], excluded: [], key: JSON.stringify([proof.kind, evidenceRef]) }
  if (proof.kind !== 'model') return
  const { writers, reviewer } = proof
  if (!Array.isArray(writers) || !writers.length || !Array.from(writers).every(identified) ||
      writers.some(w => w.family !== null && !text(w.family))) return
  const authors = writers.flatMap(represented)
  const excluded = text(reviewer?.actor) ? [...authors, actor(reviewer.actor)] : authors
  const basis = [proof.kind, evidenceRef, writers.map(identity)]
  if (!policy.requireDifferentModel) return { branch, base, key: JSON.stringify(basis), writers: authors, excluded }
  if (!reviewer || !identified(reviewer) || !text(reviewer.family) || writers.some(w => w.family === null) ||
      reviewer.authorized !== true || reviewer.approved !== true ||
      reviewer.fresh !== true || reviewer.readOnly !== true) return

  const principals = represented(reviewer)
  if (principals.includes(actor(author)) || authors.some(id => principals.includes(id)) ||
      writers.some(w => w.attempt === reviewer.attempt || w.receipt === reviewer.receipt ||
        w.family === reviewer.family)) return
  // An immutable value lets the queue compare fresh evidence without owning another model policy.
  const key = JSON.stringify([...basis, identity(reviewer)])
  return { branch, base, key, writers: authors, excluded }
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
      ('requireDifferentModel' in policy && typeof policy.requireDifferentModel !== 'boolean') ||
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

  const model = modelEvidence(input)
  const reasons: string[] = []
  let approvedBy: string | undefined
  if (mode === 'required') {
    approvedBy = input.approvals.filter(({ by, head: reviewed }) =>
      reviewed === head && by.trim() && by.trim().toLowerCase() !== input.author?.trim().toLowerCase() &&
      !model?.excluded.includes(actor(by)) && policy.humans.includes(by) && (!ownerOnly || by === policy.owner))
      .map(a => a.by).sort()[0]
    if (!approvedBy) reasons.push(ownerOnly ? 'Verified human owner approval required on this head'
      : 'Independent human approval required on this head')
  } else {
    if (input.attestedHead !== head) reasons.push('Worker self-review required on this head')
    if (input.handoffHead !== head) reasons.push('Worker handoff required on this head')
  }
  if (policy.requireDifferentModel && !model)
    reasons.push('Need complete authorship evidence and a fresh independent review from a different model family')
  else if (input.modelReview !== undefined && !model)
    reasons.push('Need complete authorship evidence for this revision')
  return { kind: 'resolved', ...(model && { model }), repository, pr, head, policyRev, mode, source,
    requiresHuman: mode === 'required', approvedBy, reasons } as const
}
