// Explain the evidence for one pull request without a worker checkout. Everything comes from the reader.
import { readEvidence, type Storage } from '../src/artifact.ts'
import { latestChecks, type CheckPage, type CheckRule, type CheckRun, type Trigger } from '../src/checks.ts'
import { verify, type Receipt, type Report, type Requirement } from '../src/verify.ts'

/** One required proof. A check can name its workflow, event and ref, so the same job can be required for two events. */
export type Proof = Requirement & { trigger?: Trigger }
/** The pull request as the host shows it now, with the trusted requirements for it. */
export type Revision = { head: string, scopeHash: string, policyRev: string, required: readonly Proof[] }
/** Read access under the caller's budget. A failed read may reject or return null. Uploads are authenticated receipts. */
export type EvidenceReader = {
  revision(repo: string, pr: number): Promise<Revision | null>
  checks(repo: string, head: string): Promise<readonly (CheckPage | null)[] | null>
  uploads(repo: string, pr: number, head: string): Promise<{ receipts: readonly Receipt[], complete: boolean } | null>
  storage: Storage
}

type Verdict = Exclude<keyof Report, 'head' | 'reasons' | 'descriptions'> | 'invalid'
/** One answer per required proof, in the same order. `history` holds every attempt of a check. */
export type Explained = { proof: Proof, verdict: Verdict, reason?: string, history?: CheckRun[] }
export type Inspected =
  | { kind: 'report', repo: string, pr: number, head: string, policyRev: string, proofs: Explained[] }
  | { kind: 'headChanged', from: string, to: string }
  | { kind: 'requirementsChanged' | 'revisionUnknown' | 'invalidEvidence' }

const lists = ['satisfied', 'missing', 'stale', 'failed', 'unknown'] as const

/**
 * Collect the current evidence and read the pull request again before the answer.
 * The report permits nothing. A queue still has to name the head when it lands.
 * @returns A report for one head. `headChanged` and `requirementsChanged` carry no evidence, so start again.
 */
export async function inspectEvidence({ repo, pr }: { repo: string, pr: number }, reader: EvidenceReader): Promise<Inspected> {
  const now = async () => JSON.stringify(await reader.revision(repo, pr).catch(() => null))
  const before = await now(), revision: Revision | null = JSON.parse(before)
  if (!revision) return { kind: 'revisionUnknown' }
  const { head, scopeHash, policyRev, required } = revision
  // An empty list proves nothing, only a check has a trigger, and two proofs with one name could answer for each other.
  const names = required.map(({ kind, context, producer, scope, trigger }) => JSON.stringify([kind, context, producer, scope, trigger?.workflow, trigger?.event, trigger?.ref]))
  if (!required.length || new Set(names).size < names.length || required.some(proof => proof.kind !== 'check' && proof.trigger)) return { kind: 'invalidEvidence' }

  // Ask about one proof at a time. Two events can share the job name, producer and commit.
  function judge({ trigger: _, ...requirement }: Proof, evidence: readonly Receipt[], checksComplete: boolean): { verdict: Verdict, reason?: string } {
    const report = verify({ repo, pr, head, scopeHash, policyRev, required: [requirement], checksComplete, evidence })
    if (report === 'invalidEvidence') return { verdict: 'invalid' }
    return { verdict: lists.find(list => report[list].length)!, ...(report.reasons && { reason: report.reasons[0].reason }) }
  }

  const checks = required.filter(proof => proof.kind === 'check')
  const rules = checks.map(({ context, producer, scope, trigger }): CheckRule => ({ context, producer, ...(scope === 'pr' && { pr }), ...(trigger && { trigger }) }))
  const pages = rules.length ? await reader.checks(repo, head).catch(() => null) : []
  const latest = rules.length ? latestChecks({ repo, head, required: rules, pages: pages ?? [null] }) : []
  if (latest === 'invalidEvidence') return { kind: 'invalidEvidence' }
  const explained = new Map<Proof, Explained>(checks.map((proof, i) => {
    const { receipts, unknown, history } = latest[i]
    return [proof, { proof, ...judge(proof, receipts, true), ...(unknown && { reason: unknown }), history }]
  }))

  const artifacts = required.filter(proof => proof.kind !== 'check')
  const uploads = artifacts.length ? await reader.uploads(repo, pr, head).catch(() => null) : null
  for (const proof of artifacts) {
    const claimed = judge(proof, uploads?.receipts ?? [], uploads?.complete === true)
    explained.set(proof, { proof, ...claimed })
    if (claimed.verdict !== 'satisfied') continue
    // The receipts agree, so the newest one names the required digest. Now the stored bytes must have it, too.
    const upload = uploads!.receipts.find(row => row.repo === repo && row.digest === proof.digest)!
    const stored = await readEvidence(upload, reader.storage)
    if (stored === 'invalidEvidence') explained.set(proof, { proof, verdict: 'invalid', reason: 'changed' })
    else if (stored.unknown) explained.set(proof, { proof, verdict: 'unknown', reason: stored.unknown })
  }

  const after = await now(), current: Revision | null = JSON.parse(after)
  if (!current) return { kind: 'revisionUnknown' }
  if (current.head !== head) return { kind: 'headChanged', from: head, to: current.head }
  if (after !== before) return { kind: 'requirementsChanged' }
  return { kind: 'report', repo, pr, head, policyRev, proofs: required.map(proof => explained.get(proof)!) }
}
