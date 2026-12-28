import { createHash } from 'node:crypto'

type Scope = readonly ['factory', project: string, target: string] |
  readonly ['product', product: string, project: string, version: string]
type Sample = { id: string, version: number, unit: 'ms' | 'count' | 'flag' }
type Boundary = 'requested' | 'created' | 'intermediate' | 'merged' | 'verified' | 'cancelled' | 'closed' | 'failed'
/** One factory or product observation with separate occurrence and recording times. */
export type Fact = {
  scope: Scope, source: string, subject: string, occurredMs: number, observedMs: number, correction?: string, event?: string
} & ({ kind: Boundary } | ({ kind: 'sample', value: number | null } & Sample))

/** Measurement window, metric versions and frozen evidence for a single authorized scope. */
export type Query = {
  scope: Scope, fromMs: number, untilMs: number, evidenceDigest: string,
  definitions: readonly { id: string, version: number, unit?: Sample['unit'] }[], facts: readonly Fact[]
}

const merge = 'delivery-speed/creation_to_final_merge'
const verify = 'delivery-speed/request_to_verification'
const text = (value: string) => typeof value === 'string' && value.trim().length > 0
const time = (value: number) => Number.isSafeInteger(value) && value >= 0

type Permit = (scope: Scope) => boolean

function permitted(scope: Scope, permits: Permit) {
  try {
    return Array.isArray(scope) && (scope[0] === 'factory' ? scope.length === 3 : scope[0] === 'product' && scope.length === 4) &&
      scope.every(text) && permits(scope) === true
  } catch { return false }
}

function includes(scope: Scope, fact: Fact) {
  const other = fact.scope
  return Array.isArray(other) && other.length === scope.length &&
    scope.every((value, i) => value === other[i]) && (scope[0] !== 'product' || fact.kind === 'sample')
}

// BO-31 supplies the effective records for this frozen export. A correction
// points to its predecessor. A replay is not a second observation.
function reference(fact: Fact) {
  const { source, subject, occurredMs, observedMs, correction, event, kind } = fact
  const ref = { source, subject, occurredMs, observedMs, correction, event }
  if (kind !== 'sample') return { ...ref, kind }
  const { id, version, unit, value } = fact
  return { ...ref, kind, id, version, unit, value }
}

// The earliest creation claim, also after the cutoff. Null when there is none or one has no usable time.
// An endpoint before it is impossible under every claim, even while the claims disagree.
function birth(facts: readonly Fact[]) {
  const times = facts.filter(f => f.kind === 'created').map(f => f.occurredMs)
  return times.length && times.every(time) ? Math.min(...times) : null
}

// A damaged creation record cannot prove that the ticket came later.
function createdAfter(facts: readonly Fact[], bad: ReadonlySet<Fact>, until: number) {
  return (birth(facts) ?? 0) >= until && !facts.some(f => f.kind === 'created' && bad.has(f))
}

// Undefined means no event. Null means conflicting or invalid evidence.
// facts holds the events before the cutoff and, for creations, requests and ends, every later claim too.
function ticket(subject: string, facts: Fact[], bad: Set<Fact>, gaps: string[], from: number, until: number) {
  const at = (kind: Boundary) => {
    const matches = facts.filter(f => f.kind === kind)
    // Under every claim it is not in the window. With an earlier one beside it, the record is ambiguous.
    if (matches.every(f => time(f.occurredMs) && f.occurredMs >= until)) return undefined
    if (matches.some(f => bad.has(f))) return null
    const times = new Set(matches.map(f => f.occurredMs))
    if (times.size <= 1) return matches[0]?.occurredMs
    gaps.push(subject + ': ambiguous ' + kind)
    return null
  }
  const born = birth(facts), absent = createdAfter(facts, bad, until)
  const early = (at: number | null | undefined) => born !== null && at != null && at < born
  const created = absent ? null : at('created'), requested = at('requested'), merged = at('merged'), verified = at('verified')
  const cancelled = at('cancelled'), closed = at('closed')
  const failures = new Set(facts.filter(f => f.kind === 'failed' && f.occurredMs >= from && !bad.has(f))
    .map(f => f.event ?? f.source)).size
  const badClose = early(closed) || early(cancelled) || (cancelled != null && (merged != null || verified != null))
  const invalidMerge = merged != null && (early(merged) ||
    facts.some(f => f.kind === 'intermediate' && !bad.has(f) && f.occurredMs > merged))
  const invalidProof = verified != null && (early(verified) ||
    (merged != null && verified < merged) || (requested != null && verified < requested))
  if (badClose || invalidMerge || invalidProof) gaps.push(subject + ': inconsistent endpoint order')
  if (created == null) gaps.push(subject + (absent ? ': created after the cutoff' : ': missing creation time'))
  const mergeMs = created != null && merged != null && merged >= from && !badClose && !invalidMerge
    ? merged - created : null
  const verificationMs = requested != null && verified != null && verified >= requested &&
    verified >= from && !invalidProof && !badClose ? verified - requested : null
  if (verified != null && verified >= from && !invalidProof && verificationMs === null)
    gaps.push(subject + ': missing or invalid request time')
  const status = badClose ? 'unknown' : cancelled != null ? 'cancelled' : verified != null && !invalidProof ? 'verified'
    : merged != null && !invalidMerge ? 'merged' : closed != null ? 'unverified'
    : created == null || invalidMerge || invalidProof || [merged, verified, closed, cancelled].includes(null) ? 'unknown' : 'open'
  const ageMs = status === 'open' && created != null ? until - created : null
  // Closing an issue at merge does not cancel a pending verification.
  // A later endpoint still counts after a native close (e.g. a reopen).
  // An impossible end finished nothing, so it cannot leave the work out.
  const prior = (kind: Boundary, impossible = false) => {
    const rows = facts.filter(f => f.kind === kind)
    return !impossible && rows.some(f => !early(f.occurredMs)) && rows.every(f => time(f.occurredMs) && f.occurredMs < from)
  }
  const mergedBefore = prior('merged', invalidMerge), verifiedBefore = prior('verified', invalidProof)
  const ended = prior('cancelled') || verifiedBefore || (prior('closed') && merged === undefined)
  const mergeEligible = !mergedBefore && (!ended || merged !== undefined)
  const verificationEligible = !verifiedBefore && (verified !== undefined ||
    (!ended && (!mergedBefore || requested !== undefined)))
  return { subject, status, mergeMs, verificationMs, failures, ageMs, mergeEligible, verificationEligible }
}

// One measurement per subject (a load, check or attempt). Repeat observations
// must agree, even when supplied by different recorders.
function samples(selected: Fact[], definition: Sample, gaps: string[], bad: Set<Fact>) {
  const { id, version, unit } = definition
  const values = new Map<string, number | null>()
  for (const fact of selected) {
    if (fact.kind !== 'sample' || fact.id !== id || fact.version !== version) continue
    const { subject, value } = fact
    if (bad.has(fact) || fact.unit !== unit || value === null || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER ||
        (unit === 'flag' && value !== 0 && value !== 1) || (unit === 'count' && !Number.isSafeInteger(value)) ||
        (values.has(subject) && values.get(subject) !== value)) {
      gaps.push(fact.source + ': missing or inconsistent sample')
      values.set(subject, null)
    } else values.set(subject, value)
  }
  return [...values.values()]
}

/**
 * Measure a frozen, authorized factory or product export over a half-open time window.
 * The caller binds `permits` to the current reader. Supply only scoped facts and source references.
 * The report keeps missing observations, unfinished work and evidence gaps visible.
 * An end claimed both before and after the cutoff gives a gap and no duration. Claims only after it are not in the window.
 * Beside a disputed end another valid one decides the status: cancelled, then verified, then merged, then closed.
 * later names each ticket that had only a request before the cutoff and was created after it.
 */
export function measure(query: Query, permits: (scope: Scope) => boolean) {
  const { scope, fromMs, untilMs, evidenceDigest, definitions } = query
  if (!permitted(scope, permits)) return 'forbidden'
  if (!time(fromMs) || !time(untilMs) || fromMs >= untilMs || !text(evidenceDigest)) return 'invalid-window'
  const facts = query.facts
  if (!facts.every(f => includes(scope, f))) return 'forbidden'

  // Only explicitly supplied sample definitions extend the two built-ins.
  for (const { id, version, unit } of definitions) {
    if (!text(id) || !time(version) || version === 0) return 'unsupported-version'
    if (id === merge || id === verify) {
      if (scope[0] !== 'factory' || version !== 1 || (unit !== undefined && unit !== 'ms')) return 'unsupported-version'
    } else if (!unit || !['ms', 'flag', 'count'].includes(unit)) return 'unsupported-version'
  }

  const gaps: string[] = []
  // Source is the original record ID, not a recorder name. Check the whole
  // export before applying the cutoff so an inconsistent copy cannot hide.
  const unique = new Map<string, Fact>(), bad = new Set<Fact>()
  const records = new Map<string, Fact>()
  for (const fact of facts) {
    const raw = JSON.stringify({ ...reference(fact), observedMs: undefined })
    // Preserve the first observation, including an invalid timestamp. A
    // correction needs a distinct source, not a more convenient replay.
    if (unique.has(raw)) continue
    unique.set(raw, fact)
    const { source, subject, occurredMs, observedMs } = fact
    if (!text(source) || !text(subject) || !time(occurredMs) || !time(observedMs) || observedMs < occurredMs) {
      gaps.push('invalid source or time')
      bad.add(fact)
    }
    const prior = records.get(source)
    if (prior) {
      gaps.push(source + ': conflicting record')
      bad.add(prior)
      bad.add(fact)
    } else if (text(source)) records.set(source, fact)
  }
  // Keep the history of work crossing the window. Periods are half-open.
  const available = [...unique.values()].filter(f => text(f.subject) && (!time(f.occurredMs) ||
    (f.occurredMs < untilMs && (f.kind !== 'sample' || f.occurredMs >= fromMs))))
  const groups = Map.groupBy(available.filter(f => f.kind !== 'sample'), f => f.subject)
  const creations = Map.groupBy([...unique.values()].filter(f => f.kind === 'created'), f => f.subject)
  const afterwards = Map.groupBy([...unique.values()].filter(f => time(f.occurredMs) && f.occurredMs >= untilMs &&
    !['sample', 'created', 'intermediate', 'failed'].includes(f.kind)), f => f.subject)
  const later: string[] = []
  const tickets = Array.from(groups).flatMap(([subject, known]) => {
    const claims = creations.get(subject) ?? []
    if (known.every(f => f.kind === 'requested') && createdAfter(claims, bad, untilMs)) {
      later.push(subject)
      return []
    }
    const events = [...known.filter(f => f.kind !== 'created'), ...claims, ...afterwards.get(subject) ?? []]
    const issues: string[] = []
    const row = ticket(subject, events, bad, issues, fromMs, untilMs)
    if (!row.mergeEligible && !row.verificationEligible) return []
    gaps.push(...issues)
    return [row]
  })
  const included = new Set([...later, ...tickets.map(t => t.subject)])
  const selected = available.filter(f => f.kind === 'sample' || included.has(f.subject))
  for (const f of selected) {
    if (f.kind === 'sample' && definitions.some(d => d.id === f.id) &&
        !definitions.some(d => d.id === f.id && d.version === f.version))
      gaps.push(f.source + ': different sample version')
  }
  const excluded = unique.size - selected.length
  const trail = selected.filter(f => !bad.has(f)).map(reference)
  const unfinished = tickets.flatMap(({ subject, ageMs }) => ageMs === null ? [] : [{ subject, ageMs }])
  const rows = definitions.map(({ id, version, unit = 'ms' }) => {
    const values = id === merge || id === verify
      ? tickets.filter(t => id === merge ? t.mergeEligible : t.verificationEligible)
        .map(t => id === merge ? t.mergeMs : t.verificationMs)
      : samples(selected, { id, version, unit }, gaps, bad)
    const known = values.filter(value => value !== null)
    const value = known.length ? known.reduce((sum, n) => sum + n, 0) / known.length : null
    return { id, version, unit, eligible: values.length, observed: known.length, value }
  })
  const cohortDigest = createHash('sha256').update(JSON.stringify(
    [scope, fromMs, untilMs, evidenceDigest, rows, [...unique.values()].map(reference), gaps, excluded])).digest('hex')
  return { rows, trail, tickets, later, unfinished, gaps, excluded, cohortDigest }
}

type Window = Pick<Query, 'scope' | 'fromMs' | 'untilMs' | 'evidenceDigest'> & { knownAtMs: number }
type Measurement = Exclude<ReturnType<typeof measure>, string>

/** Keep this receipt with the trusted owner. The digest identifies the result and its exact window, not the reader. */
export type MeasurementReceipt = Window & { digest: string }

function windowOf(input: Window, permits: Permit): Window | null {
  const original = input.scope
  if (!Array.isArray(original)) return null
  const scope = Object.freeze([...original]) as Scope
  if (!permitted(scope, permits)) return null
  const { fromMs, untilMs, knownAtMs, evidenceDigest } = input
  return { scope, fromMs, untilMs, knownAtMs, evidenceDigest }
}

function digest(window: Window, data: string) {
  return createHash('sha256').update('measurement/v1\n').update(JSON.stringify(window)).update(data).digest('hex')
}

/**
 * Save one measurement for replay without reading the sources again.
 * @param query - Supply the owner's effective export at knownAtMs, inclusive, and its evidence digest.
 * The event window is [fromMs, untilMs). A later correction requires its own export.
 * @param permits - Check the current reader for this exact factory or product scope.
 * @returns A trusted receipt and private report bytes. An incompatible export needs the original evidence.
 */
export function freezeMeasurement(query: Query & { knownAtMs: number }, permits: Permit) {
  const window = windowOf(query, permits)
  if (!window) return 'forbidden'
  if (!time(window.knownAtMs) || window.knownAtMs < window.untilMs) return 'invalid-window'
  const supplied = Array.from(query.facts)
  if (!supplied.every(f => includes(window.scope, f))) return 'forbidden'
  const facts = supplied.map(f => ({ scope: window.scope, ...reference(f) }))
  // Filtering newer records could erase the only version of a corrected observation.
  if (facts.some(f => !time(f.observedMs) || f.observedMs > window.knownAtMs)) return 'incompatible-export'
  const report = measure({ ...window, facts, definitions: query.definitions }, permits)
  if (typeof report === 'string') return report
  const data = JSON.stringify(report)
  return { receipt: { ...window, digest: digest(window, data) }, data }
}

/**
 * Read the original measurement without loading facts or recalculating.
 * @param receipt - Obtain the original pin independently from the trusted owner. A digest alone grants no access.
 * @param data - The unchanged JSON string returned by freezeMeasurement.
 * @param permits - Recheck this viewer against the pinned scope on each read.
 * @returns A fresh copy of the report and its cutoffs, or a refusal without measurements.
 */
export function readMeasurement(receipt: MeasurementReceipt, data: string, permits: Permit) {
  const window = windowOf(receipt, permits)
  if (!window) return 'forbidden'
  if (typeof data !== 'string' || digest(window, data) !== receipt.digest) return 'invalid-report'
  try {
    return { ...window, report: JSON.parse(data) as Measurement }
  } catch { return 'invalid-report' }
}
