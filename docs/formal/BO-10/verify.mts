// The decision of BO-10 about receipts that were already read. The model checks it, and the PR evidence check compares its own with it.

export type Requirement = { kind: 'check' | 'artifact', context: string, producer: string, scope: 'commit' | 'pr', checkRef?: string, descriptionRev?: string | null }
export type Receipt = { repo: string, sha: string, kind: 'check' | 'artifact', context: string, producer: string, attempt: string, order?: number,
  result: 'success' | 'failure' | 'cancelled' | 'queued', pr?: number, scopeHash?: string, policyRev?: string, checkRef?: string, digest?: string, descriptionRev?: string }
export type Subject = { repo: string, pr: number, head: string, scopeHash: string, policyRev: string }
export type Bytes = 'match' | 'changed' | 'unreadable'
export type List = 'satisfied' | 'missing' | 'stale' | 'failed' | 'unknown'
export type Report = { head: string } & Record<List, string[]>
export type Weaker = 'repo' | 'head' | 'pr' | 'scopeHash' | 'policyRev' | 'checkRef' | 'kind' | 'context' | 'producer' | 'result' | 'bytes' |
  'any success wins' | 'checker before newest' | 'a gap is nothing' | 'guess the order' | 'drop a run without its PR' |
  'zero is another PR' | 'a negative order counts' | 'only empty text is blank' | 'a blank is another name'
const fields = ['attempt', 'order', 'repo', 'sha', 'pr', 'kind', 'context', 'producer', 'result', 'scopeHash', 'policyRev', 'checkRef', 'digest', 'descriptionRev'] as const
export const nameOf = (r: Requirement) => JSON.stringify([r.kind, r.context, r.producer])

/** Put each requirement in one list. A weaker name that is a field means: do not compare this field. */
export function verify(subject: Subject, required: readonly Requirement[], receipts: readonly Receipt[], complete: boolean,
  bytes: (digest: string) => Bytes, weaker?: Weaker): Report | 'invalidEvidence' {
  const report: Report = { head: subject.head, satisfied: [], missing: [], stale: [], failed: [], unknown: [] }
  const blank = [subject.repo, subject.head, subject.scopeHash, subject.policyRev, ...required.flatMap(r => [r.context, r.producer, r.checkRef ?? 'none'])].some(text => !text.trim())
  // Two requirements with one source would let one run satisfy both.
  if (!required.length || blank || !Number.isSafeInteger(subject.pr) || subject.pr < 1 || new Set(required.map(nameOf)).size !== required.length) return 'invalidEvidence'
  let broken = false
  // The same receipt can arrive twice.
  const single = receipts.filter((e, i) => !receipts.slice(0, i).some(other => fields.every(key => other[key] === e[key])))
  // Blank text names no attempt and no checker.
  const named = (text?: string) => weaker === 'a blank is another name' ? text !== undefined : Boolean(weaker === 'only empty text is blank' ? text : text?.trim())
  const place = (r: Requirement): List => {
    if (!complete && weaker !== 'a gap is nothing') return 'unknown'
    if (r.descriptionRev !== undefined && (!r.descriptionRev?.trim() || !r.checkRef?.trim())) return 'unknown'
    // Another known identity excludes a run. An absent one does not.
    const known = (key: 'repo' | 'sha' | 'pr' | 'kind' | 'context' | 'producer', e: Receipt) => key === 'pr' ?
      Number.isSafeInteger(e.pr) && e.pr! >= (weaker === 'zero is another PR' ? 0 : 1) : e[key] !== undefined && String(e[key]).trim() !== ''
    const fits = (key: Parameters<typeof known>[0], wanted: string | number, e: Receipt) => weaker === (key === 'sha' ? 'head' : key) || e[key] === wanted ||
      (!known(key, e) && weaker !== 'drop a run without its PR')
    const names = ['repo', 'sha', 'kind', 'context', 'producer', ...(r.scope === 'pr' ? ['pr'] as const : [])] as const
    const certain = (e: Receipt) => names.every(key => known(key, e) || weaker === (key === 'sha' ? 'head' : key))
    const source = single.filter(e => (['kind', 'context', 'producer'] as const).every(key => fits(key, r[key], e)) && fits('repo', subject.repo, e) &&
      (r.scope === 'commit' || fits('pr', subject.pr, e)))
    let own = source.filter(e => fits('sha', subject.head, e))
    if (!own.length) return source.some(certain) ? 'stale' : source.length ? 'unknown' : 'missing'
    if (weaker === 'any success wins') own = own.filter(e => e.result === 'success').concat(own).slice(0, 1)
    if (weaker === 'checker before newest' && own.some(e => e.checkRef === r.checkRef)) own = own.filter(e => e.checkRef === r.checkRef)
    const orders = new Set(own.map(e => e.order)), attempts = new Set(own.map(e => e.attempt))
    const placed = (order: number) => Number.isSafeInteger(order) && (order >= 0 || weaker === 'a negative order counts')
    if (own.some(e => !named(e.attempt) || (e.order !== undefined && !placed(e.order)))) return 'unknown'
    // Exact copies are gone. One attempt at one place in the order cannot have two contents.
    if (own.some((e, i) => own.slice(0, i).some(other => other.attempt === e.attempt && other.order === e.order))) {
      broken = true
      return 'unknown'
    }
    if (own.length > 1 && weaker !== 'guess the order' && (orders.has(undefined) || orders.size < own.length || attempts.size < own.length)) return 'unknown'
    const newest = own.reduce((a, b) => (b.order ?? 0) >= (a.order ?? 0) ? b : a)
    if (!certain(newest)) return 'unknown'
    if (r.scope === 'pr') {
      const parts = (['scopeHash', 'policyRev'] as const).filter(key => weaker !== key)
      if (parts.some(key => !newest[key]?.trim())) return 'unknown'
      if (parts.some(key => newest[key] !== subject[key])) return 'stale'
    }
    if (r.checkRef !== undefined && newest.checkRef !== r.checkRef && weaker !== 'checkRef') return named(newest.checkRef) ? 'stale' : 'unknown'
    if (r.descriptionRev !== undefined && r.descriptionRev !== newest.descriptionRev) return newest.descriptionRev?.trim() ? 'stale' : 'unknown'
    if (newest.result !== 'success' && weaker !== 'result') return newest.result === 'failure' ? 'failed' : 'unknown'
    if (r.kind === 'artifact' && weaker !== 'bytes') {
      const read = newest.digest === undefined ? 'unreadable' : bytes(newest.digest)
      if (read === 'changed') broken = true
      if (read !== 'match') return 'unknown'
    }
    return 'satisfied'
  }
  for (const r of required) report[place(r)].push(nameOf(r))
  return broken ? 'invalidEvidence' : report
}
