import type { Snapshot } from './health.ts'

type Kind = 'check' | 'status'
type Row = Snapshot['observations'][number]
/** Required checks and their trusted producers for one policy revision. */
export type Policy = { revision: string, required: NonNullable<Snapshot['required']> }
/**
 * One page of attempts. Use a stable provider attempt ID per context and producer,
 * including across workflows. Lookup metadata can vary between copies of a job.
 */
export type Page = {
  rows: readonly Row[]
  next?: string
  // The provider's own count of attempts in this listing, when it gives one.
  total?: number
}
/** Read the branch, policy and check pages under the caller’s access and budget. Reject or return null on failure. */
export interface Reader {
  tip(repo: string, branch: string): Promise<string | null>
  policy(repo: string, branch: string): Promise<Policy | null>
  page(kind: Kind, repo: string, sha: string, cursor?: string): Promise<Page | null>
  now(): number
}
/** A snapshot with any gaps, a changed tip, unavailable evidence or an unknown policy. */
export type Observed =
  // Pass snapshot to health(). gaps names the pages that keep it from being complete.
  | { kind: 'observed', snapshot: Snapshot, gaps: string[] }
  | { kind: 'tipChanged', from: string, to: string }
  | { kind: 'policyUnknown' | 'unavailable' }

const rounds = 2, tries = 2, maxPages = 10

// Give each read one more chance, then report it as missing.
async function attempt<T>(read: () => Promise<T | null>) {
  for (let i = 0; i < tries; i++) {
    const value = await read().catch(() => null)
    if (value) return value
  }
  return null
}

async function collect(reader: Reader, kind: Kind, repo: string, sha: string) {
  const rows: Row[] = [], cursors = new Set<string>(), totals = new Set<number>()
  let cursor: string | undefined
  for (let number = 1; number <= maxPages; number++) {
    const page = await attempt(() => reader.page(kind, repo, sha, cursor))
    // Keep what arrived. An earlier failure still matters when a later page is lost.
    if (!page) return { rows, gap: kind + ' page ' + number + ' unreadable' }
    rows.push(...page.rows)
    if (page.total !== undefined) totals.add(page.total)
    if (!page.next) {
      // A repeated job with a lost workflow lookup still occupies just one place in the listing.
      const found = new Set(rows.map(row => JSON.stringify([row.context, row.producer, row.attempt]))).size
      return { rows, gap: totals.size && (totals.size > 1 || !totals.has(found)) ? kind + ' count changed' : undefined }
    }
    if (cursors.has(page.next)) return { rows, gap: kind + ' page ' + number + ' repeats' }
    cursors.add(page.next)
    cursor = page.next
  }
  return { rows, gap: kind + ' page limit' }
}

/** Collect check evidence under one stable policy and branch tip. Supply the expected tip to detect a newer commit. */
export async function observeTip({ repo, branch, tip }: { repo: string, branch: string, tip?: string }, reader: Reader): Promise<Observed> {
  const readTip = () => attempt(() => reader.tip(repo, branch))
  const readPolicy = () => attempt(() => reader.policy(repo, branch))
  const start = await readTip()
  if (!start) return { kind: 'unavailable' }
  if (tip !== undefined && tip !== start) return { kind: 'tipChanged', from: tip, to: start }

  for (let round = 0; round < rounds; round++) {
    const policy = await readPolicy()
    if (!policy?.revision.trim()) return { kind: 'policyUnknown' }
    const observedAtMs = reader.now()
    const observations: Row[] = [], gaps: string[] = []
    for (const kind of ['check', 'status'] as const) {
      if (!policy.required.some(rule => rule.kind === kind)) continue
      const { rows, gap } = await collect(reader, kind, repo, start)
      observations.push(...rows)
      if (gap) gaps.push(gap)
    }
    // Read the policy and then the tip again, so both cover every page above.
    const policyAfter = await readPolicy(), end = await readTip()
    if (!end) return { kind: 'unavailable' }
    if (end !== start) return { kind: 'tipChanged', from: start, to: end }
    if (JSON.stringify(policyAfter) !== JSON.stringify(policy)) continue
    return { kind: 'observed', gaps, snapshot: { repo, branch, tip: start, policyRev: policy.revision, required: policy.required,
      observations, complete: gaps.length === 0, observedAtMs } }
  }
  // The rules kept changing, so no set of results matches one policy.
  return { kind: 'policyUnknown' }
}
