type Source = { kind: 'check' | 'artifact', context: string, producer: string }

/** One required result. checkRef pins approved inputs and the checker. A file must match its expected digest. */
export type Requirement = Source & {
  scope: 'commit' | 'pr', checkRef?: string, digest?: string
  /** Only for a description check. Pin the host's current revision and use null when unavailable. */
  descriptionRev?: string | null
}

/** Authenticated source observation. Only supply a digest after checking the artifact bytes. */
export type Receipt = Source & {
  repo: string, sha: string, attempt: string, result: string, order?: number
  pr?: number, scopeHash?: string, policyRev?: string, checkRef?: string, digest?: string
  /** The authenticated revision the check actually inspected, even for a late result. */
  descriptionRev?: string
}

/** One trusted head snapshot. Keep independent checks on their own scope when only the description changes. */
export type Inspection = {
  repo: string, pr: number, head: string, scopeHash: string, policyRev: string
  required: readonly Requirement[], checksComplete: boolean, evidence: readonly Receipt[]
}

type Gap = 'incomplete listing' | 'source' | 'attempt order' | 'scope' | 'checker' | 'artifact' |
  'cancelled' | 'pending' | 'unverified result' | 'description'
type Verdict = 'satisfied' | 'missing' | 'stale' | 'failed'

/** One request for the existing CI check. The key covers its trusted inputs without the text itself. */
export type DescriptionRequest = Pick<Inspection, 'repo' | 'pr' | 'head' | 'scopeHash' | 'policyRev'> & {
  context: string, producer: string, checkRef: string, descriptionRev: string, key: string
}

/**
 * Each requirement appears once, named by the JSON text of [kind, context, producer].
 * Reasons qualify unknown entries only.
 */
export type Report = Record<Verdict | 'unknown', string[]> & {
  /** Pass the successful reference to BO-11 and recompute it at the protected write. */
  descriptions?: ({ kind: 'checked', requirement: string, proofRef: string } |
    { kind: 'refresh', requirement: string, request: DescriptionRequest })[]
  head: string, reasons?: { requirement: string, reason: Gap }[]
}

const text = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim())
const number = (value: number) => Number.isSafeInteger(value) && value > 0
// Both names can hold any punctuation, so a plain separator would let two requirements share one name.
const names = (rule: Requirement) => JSON.stringify([rule.kind, rule.context, rule.producer])

function valid(rule: Requirement) {
  return (rule?.kind === 'check' || rule?.kind === 'artifact') &&
    (rule.scope === 'pr' || rule.scope === 'commit') && text(rule.context) &&
    text(rule.producer) && (!Object.hasOwn(rule, 'descriptionRev') ||
      rule.kind === 'check' && rule.scope === 'pr' && rule.digest === undefined) &&
    (rule.checkRef === undefined || text(rule.checkRef))
}

function sameSource(row: Receipt, rule: Requirement, input: Inspection) {
  return row.repo === input.repo && row.kind === rule.kind && row.context === rule.context &&
    row.producer === rule.producer && (rule.scope === 'commit' || row.pr === input.pr)
}

// An unattributed newer attempt might supersede our pass. Exclude only known foreign records.
function possiblyOurs(row: Receipt, rule: Requirement, input: Inspection) {
  return (!text(row.repo) || row.repo === input.repo) && (!text(row.kind) || row.kind === rule.kind) &&
    (!text(row.context) || row.context === rule.context) && (!text(row.producer) || row.producer === rule.producer) &&
    (rule.scope === 'commit' || row.pr === undefined || !number(row.pr) || row.pr === input.pr)
}

const fields = ['repo', 'sha', 'kind', 'context', 'producer', 'result', 'pr', 'scopeHash', 'policyRev',
  'checkRef', 'digest', 'descriptionRev'] as const

// Each question looks at the whole group, so the order of the receipts never decides.
function newest(rows: Receipt[]) {
  if (rows.some(({ attempt, order }) => !text(attempt) || order !== undefined && (!Number.isSafeInteger(order) || order < 0)))
    return 'attempt order'
  const placed = new Map<string, Receipt>()
  for (const row of rows) {
    const place = JSON.stringify([row.attempt, row.order]), prior = placed.get(place)
    if (prior && fields.some(field => prior[field] !== row[field])) return 'invalidEvidence'
    placed.set(place, prior ?? row)
  }
  const [first, ...others] = placed.values()
  const attempts = new Set(rows.map(row => row.attempt)), orders = new Set(rows.map(row => row.order))
  if (others.length && (attempts.size < placed.size || orders.size < placed.size || orders.has(undefined))) return 'attempt order'
  return others.reduce((latest, row) => row.order! > latest.order! ? row : latest, first)
}

/** Whether the provider reports an active check. An unrecognized result never establishes success or idleness. */
export function isActiveCheck(result: string): boolean {
  return ['queued', 'pending', 'in_progress', 'running', 'waiting', 'requested'].includes(result)
}

function classify(rule: Requirement, input: Inspection): Exclude<Verdict, 'satisfied'> | Receipt | Gap | 'invalidEvidence' {
  if (Object.hasOwn(rule, 'descriptionRev')) {
    if (!text(rule.descriptionRev)) return 'description'
    if (!text(rule.checkRef)) return 'checker'
  }
  if (input.checksComplete !== true) return 'incomplete listing'
  const source = input.evidence.filter(row => possiblyOurs(row, rule, input))
  const rows = source.filter(row => !text(row.sha) || row.sha === input.head)
  if (!source.length) return 'missing'
  if (!rows.length) return source.some(row => sameSource(row, rule, input)) ? 'stale' : 'source'

  const row = newest(rows)
  if (typeof row === 'string') return row
  if (!sameSource(row, rule, input) || row.sha !== input.head) return 'source'
  if (rule.scope === 'pr') {
    if (!text(row.scopeHash) || !text(row.policyRev)) return 'scope'
    if (row.scopeHash !== input.scopeHash || row.policyRev !== input.policyRev) return 'stale'
  }
  if (rule.checkRef !== undefined && row.checkRef !== rule.checkRef)
    return text(row.checkRef) ? 'stale' : 'checker'

  if (rule.descriptionRev !== undefined && row.descriptionRev !== rule.descriptionRev)
    return text(row.descriptionRev) ? 'stale' : 'description'

  switch (row.result) {
    case 'failure': return 'failed'
    case 'cancelled': return 'cancelled'
    case 'success':
      if (rule.kind === 'check' && rule.digest === undefined) return row
      if (!text(rule.digest) || !text(row.digest)) return 'artifact'
      return row.digest === rule.digest ? row : 'invalidEvidence'
    default: return isActiveCheck(row.result) ? 'pending' : 'unverified result'
  }
}

function description(input: Inspection, rule: Requirement, verdict: ReturnType<typeof classify>) {
  const { context, producer, checkRef, descriptionRev } = rule
  if (!text(checkRef) || !text(descriptionRev)) return
  const { repo, pr, head, scopeHash, policyRev } = input
  const key = JSON.stringify(['description', repo, pr, head, scopeHash, policyRev, context, producer, checkRef, descriptionRev])
  const requirement = names(rule)
  if (typeof verdict === 'object')
    return { kind: 'checked', requirement, proofRef: JSON.stringify([key, verdict.attempt]) } as const
  if (verdict === 'missing' || verdict === 'stale') {
    // A newer rerun for older text can coexist with a check already running for this revision.
    if (verdict === 'stale' && input.evidence.some(row => classify(rule, { ...input, evidence: [row] }) === 'pending')) return
    const request = { key, repo, pr, head, scopeHash, policyRev, context, producer, checkRef, descriptionRev }
    return { kind: 'refresh', requirement, request } as const
  }
}

/**
 * Classify trusted receipts for one head without granting approval or fetching evidence.
 * Only an explicit failure is red. Cancellation leaves the comparison unverified.
 * @param input - The host authenticates receipts and supplies the complete attempt listing or flags gaps.
 * @returns A partition in requirement order, or invalidEvidence for invalid policy or contradictory receipts.
 */
export function verify(input: Inspection): Report | 'invalidEvidence' {
  if (!text(input?.repo) || !number(input.pr) || !text(input.head) || !text(input.scopeHash) ||
      !text(input.policyRev) || !Array.isArray(input.required) || !input.required.length ||
      !Array.isArray(input.evidence)) return 'invalidEvidence'
  for (const row of input.evidence) if (!row || typeof row !== 'object') return 'invalidEvidence'

  const seen = new Set<string>()
  const report: Report = { head: input.head, satisfied: [], missing: [], stale: [], failed: [], unknown: [] }
  for (const rule of input.required) {
    if (!valid(rule)) return 'invalidEvidence'
    const requirement = names(rule)
    if (seen.has(requirement)) return 'invalidEvidence'
    seen.add(requirement)
    const verdict = classify(rule, input)
    if (verdict === 'invalidEvidence') return verdict
    const binding = description(input, rule, verdict)
    if (binding) (report.descriptions ??= []).push(binding)
    const outcome = typeof verdict === 'object' ? 'satisfied' : verdict
    if (outcome === 'satisfied' || outcome === 'missing' || outcome === 'stale' || outcome === 'failed') {
      report[outcome].push(requirement)
    } else {
      report.unknown.push(requirement)
      report.reasons ??= []
      report.reasons.push({ requirement, reason: outcome })
    }
  }
  return report
}
