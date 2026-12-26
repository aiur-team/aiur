import { createHash } from 'node:crypto'

type Scope = readonly ['factory', project: string, target: string] |
  readonly ['product', product: string, project: string, version: string]
type Sample = { id: string, version: number, unit: 'ms' | 'count' | 'flag' }
type Boundary = 'requested' | 'created' | 'intermediate' | 'merged' | 'verified' | 'cancelled' | 'closed' | 'failed'
export type Fact = {
  scope: Scope, source: string, subject: string, occurredMs: number, observedMs: number, correction?: string
} & ({ kind: Boundary } | ({ kind: 'sample', value: number | null } & Sample))

export type Query = {
  scope: Scope, fromMs: number, untilMs: number, evidenceDigest: string,
  definitions: readonly { id: string, version: number, unit?: Sample['unit'] }[], facts: readonly Fact[]
}

const merge = 'delivery-speed/creation_to_final_merge'
const verify = 'delivery-speed/request_to_verification'
const text = (value: string) => typeof value === 'string' && value.trim().length > 0
const time = (value: number) => Number.isSafeInteger(value) && value >= 0

// BO-31 supplies the effective records for this frozen export. A correction
// points to its predecessor. A replay is not a second observation.
function reference(fact: Fact) {
  const { source, subject, occurredMs, observedMs, correction, kind } = fact
  const ref = { source, subject, occurredMs, observedMs, correction, kind }
  if (fact.kind !== 'sample') return ref
  const { id, version, unit, value } = fact
  return { ...ref, id, version, unit, value, kind: fact.kind }
}

function ticket(subject: string, facts: Fact[], untilMs: number, gaps: string[], disputed: boolean) {
  let ambiguous = disputed
  const at = (kind: Boundary) => {
    const times = new Set(facts.filter(f => f.kind === kind).map(f => f.occurredMs))
    if (times.size > 1) {
      ambiguous = true
      gaps.push(subject + ': ambiguous ' + kind)
    }
    return times.size === 1 ? [...times][0] : undefined
  }
  const created = at('created'), requested = at('requested'), merged = at('merged'), verified = at('verified')
  const cancelled = at('cancelled'), closed = at('closed')
  const failures = facts.filter(f => f.kind === 'failed').length
  const duration = (start?: number, end?: number) =>
    start !== undefined && end !== undefined && end >= start ? end - start : null
  const mergeMs = duration(created, merged)
  const verificationMs = duration(requested, verified)
  if (ambiguous) return { subject, status: 'unknown', mergeMs: null, verificationMs: null, failures, ageMs: null }
  if (created === undefined || (merged !== undefined && mergeMs === null) ||
      (verified !== undefined && verified < created) ||
      (cancelled !== undefined && (cancelled < created || merged !== undefined || verified !== undefined)) ||
      (closed !== undefined && closed < created)) {
    gaps.push(subject + ': missing or inconsistent timeline')
    return { subject, status: 'unknown', mergeMs: null, verificationMs: null, failures, ageMs: null }
  }
  if (verified !== undefined && verificationMs === null) gaps.push(subject + ': missing or invalid request time')
  const status = cancelled !== undefined ? 'cancelled' : verified !== undefined ? 'verified'
    : merged !== undefined ? 'merged' : closed !== undefined ? 'unverified' : 'open'
  return { subject, status, mergeMs, verificationMs, failures, ageMs: status === 'open' ? untilMs - created : null }
}

// One measurement per subject (a load, check or attempt). Repeat observations
// must agree, even when supplied by different recorders.
function samples(selected: Fact[], definition: Sample, gaps: string[]) {
  const { id, version, unit } = definition
  const values = new Map<string, number | null>()
  for (const fact of selected) {
    if (fact.kind !== 'sample' || fact.id !== id || fact.version !== version) continue
    const { subject, value } = fact
    if (fact.unit !== unit || value === null || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER ||
        (unit === 'flag' && value !== 0 && value !== 1) || (unit === 'count' && !Number.isSafeInteger(value)) ||
        (values.has(subject) && values.get(subject) !== value)) {
      gaps.push(fact.source + ': missing or inconsistent sample')
      values.set(subject, null)
    } else values.set(subject, value)
  }
  return [...values.values()]
}

// The caller binds permits to the current reader. Pass only source references
// and values from the authorized export. No payload access or collection here.
export function measure(query: Query, permits: (scope: Scope) => boolean) {
  const { scope, fromMs, untilMs, evidenceDigest, definitions } = query
  try {
    if (!Array.isArray(scope) || (scope[0] === 'factory' ? scope.length !== 3 : scope[0] !== 'product' || scope.length !== 4) ||
        !scope.every(text) || permits(scope) !== true) return 'forbidden'
  } catch { return 'forbidden' }
  if (!time(fromMs) || !time(untilMs) || fromMs >= untilMs || !text(evidenceDigest)) return 'invalid-window'
  const facts = query.facts
  if (facts.some(f => !Array.isArray(f.scope) || f.scope.length !== scope.length ||
      scope.some((value, i) => value !== f.scope[i]) || (scope[0] === 'product' && f.kind !== 'sample'))) return 'forbidden'

  // Only explicitly supplied sample definitions extend the two built-ins.
  for (const { id, version, unit } of definitions) {
    if (!text(id) || !time(version) || version === 0) return 'unsupported-version'
    if (id === merge || id === verify) {
      if (scope[0] !== 'factory' || version !== 1 || (unit !== undefined && unit !== 'ms')) return 'unsupported-version'
    } else if (!unit || !['ms', 'flag', 'count'].includes(unit)) return 'unsupported-version'
  }

  const gaps: string[] = []
  const records = new Map<string, Fact>()
  const conflicts = new Set<string>(), disputed = new Set<string>()
  let excluded = 0
  for (const fact of facts) {
    const { source, subject, occurredMs, observedMs } = fact
    if (!text(source) || !text(subject) || !time(occurredMs) || !time(observedMs)) {
      gaps.push('invalid source or time')
      continue
    }
    if (occurredMs < fromMs || occurredMs > untilMs) { excluded++; continue }
    const prior = records.get(source)
    if (!prior) records.set(source, fact)
    else if (JSON.stringify(reference(prior)) !== JSON.stringify(reference(fact))) {
      conflicts.add(source)
      disputed.add(prior.subject)
      disputed.add(subject)
      gaps.push(source + ': conflicting record')
    }
  }
  const selected = [...records.values()].filter(f => !conflicts.has(f.source))
  const trail = selected.map(reference)
  const groups = Map.groupBy(selected.filter(f => f.kind !== 'sample'), f => f.subject)
  const tickets = Array.from(groups, ([subject, events]) => ticket(subject, events, untilMs, gaps, disputed.has(subject)))
  const unfinished = tickets.flatMap(({ subject, ageMs }) => ageMs === null ? [] : [{ subject, ageMs }])
  const rows = definitions.map(({ id, version, unit = 'ms' }) => {
    const values = id === merge || id === verify
      ? tickets.map(t => id === merge ? t.mergeMs : t.verificationMs)
      : samples(selected, { id, version, unit }, gaps)
    const known = values.filter(value => value !== null)
    const value = known.length ? known.reduce((sum, n) => sum + n, 0) / known.length : null
    return { id, version, unit, eligible: values.length, observed: known.length, value }
  })
  const cohortDigest = createHash('sha256').update(JSON.stringify(
    [scope, fromMs, untilMs, evidenceDigest, rows, trail, gaps, excluded])).digest('hex')
  return { rows, trail, tickets, unfinished, gaps, excluded, cohortDigest }
}
