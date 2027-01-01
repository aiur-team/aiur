import { isDeepStrictEqual } from 'node:util'
import { replay, validOperation, type Batch, type Context, type Permit, type Step } from '../../group-telemetry/examples/invocations.mts'
import { readMeasurement, type MeasurementReceipt } from '../src/measure.ts'
import { sums, type Money } from '../../group-usage/price.ts'

/** Owner-confirmed links. Attempt numbers are public ordinals, never the private identity or the answer. */
type Child = {
  context: Context, parent: number, attempt: number
  state: 'queued' | 'started' | 'returned' | 'failed' | 'unknown'
  startedMs?: number
  returnedMs?: number
  notice?: 'intact' | 'truncated'
  consumption?: 'unread' | 'consumed'
  delivery?: 'verified' | 'failed'
}

/** Match one actual invocation. The owner supplies only permitted references and reported usage. */
export type Evidence = Pick<Step, 'key' | 'atMs' | 'trigger' | 'via'> & {
  child?: Child
  inspect?: boolean
  recovered?: boolean
  charge?: Money | 'unpriced' | 'included'
}

/** The trusted caller supplies the expected operations, coverage and the independent delivery pin. */
export type Ticket = {
  context: Context
  batches: readonly Batch[]
  expected: readonly string[]
  coverage: 'complete' | 'partial'
  cohort?: string
  measurement?: { receipt: MeasurementReceipt, data: string }
  evidence?: { context: Context, usageSnapshot?: string, steps: readonly Evidence[] }
}

function frozen(ticket: Ticket, permits: Permit) {
  const { context, measurement } = ticket
  if (!measurement?.receipt || !context.target || !context.ticket) return
  const { receipt, data } = measurement
  const read = readMeasurement(receipt, data, ([kind, project, target]) =>
    kind === 'factory' && project === context.project && target === context.target && permits({ ...context }) === true)
  if (typeof read === 'string') return
  const byTicket = Map.groupBy(read.report.trail, f => f.subject)
  function outdated(subject: string) {
    const facts = byTicket.get(subject) ?? []
    const proof = facts.find(f => f.kind === 'verified')
    return proof && facts.some(f => f.kind === 'intermediate' && f.occurredMs > proof.occurredMs)
  }
  const { report, ...window } = read
  return { ...window, report, byTicket, outdated, measurement: { receipt: { ...window, digest: receipt.digest }, data } }
}

function delivery(context: Context, read: ReturnType<typeof frozen>) {
  if (!read || !context.ticket) return
  const rows = read.report.tickets.filter(row => row.subject === context.ticket)
  if (rows.length !== 1) return
  const { status, mergeMs, verificationMs } = rows[0]!
  const milestones = read.byTicket.get(context.ticket) ?? []
  // A valid historical duration may predate the change the operator wants to assess.
  if (read.outdated(context.ticket))
    return { status: 'unknown' as const, mergeMs, verificationMs: null, acceptance: 'unknown' as const }
  const checks = milestones.filter(f => f.kind === 'sample' &&
    f.id === 'delivery/acceptance' && f.version === 1 && f.unit === 'flag')
  const check = checks.length === 1 ? checks[0] : undefined
  const ready = status === 'merged' || status === 'verified'
  const score = ready && check?.kind === 'sample' && !read.report.gaps.length &&
    milestones.every(f => f.kind === 'sample' || f.occurredMs <= check.occurredMs)
    ? check.value : null
  const acceptance = score === 1 ? 'passed' : score === 0 ? 'failed' : 'unknown'
  return { status, mergeMs, verificationMs, acceptance }
}

function project(ticket: Ticket, permits: Permit, read: ReturnType<typeof frozen>) {
  const { context, batches, expected, coverage } = ticket
  const view = replay(context, batches, permits)
  if (!view) return
  const { mode, steps } = view
  const executed = steps.filter(s => s.via !== null)
  const seen = new Set(steps.map(s => s.key))
  const plan: readonly string[] = Array.isArray(expected) ? expected : []
  const unseen = [...new Set(plan.filter(validOperation))].filter(key => !seen.has(key))
  const partial = coverage !== 'complete' || !plan.length || !plan.every(validOperation) ||
    view.incomplete || unseen.length > 0 || !steps.length
  const counts = steps.length ? {
    called: executed.length,
    manual: steps.filter(s => s.outcome === 'manual').length,
    retries: executed.filter(s => s.trigger === 'retry').length,
    failed: executed.filter(s => s.outcome === 'failed').length,
    skipped: steps.filter(s => s.outcome === 'skipped').length,
  } : null
  return { mode, steps, unseen, incomplete: view.incomplete, coverage: partial ? 'partial' : 'complete',
    counts, delivery: delivery(context, read) }
}

type View = NonNullable<ReturnType<typeof project>>

function pair(baseline: Ticket, current: Ticket, first: View | undefined, next: View | undefined, permits: Permit) {
  const a = baseline.context, b = current.context
  if (typeof baseline.cohort !== 'string' || !baseline.cohort.trim() || baseline.cohort !== current.cohort || a.mode !== 'live' ||
      b.mode !== 'live' || a.project !== b.project || a.target !== b.target || !a.ticket || !b.ticket ||
      a.ticket === b.ticket || a.run === b.run) return
  function observed(view: View | undefined) {
    if (view?.coverage !== 'complete' || !view.counts || !view.delivery ||
        view.delivery.status !== 'verified' || view.delivery.verificationMs === null ||
        view.delivery.acceptance === 'unknown') return
    return { ms: view.delivery.verificationMs, acceptance: view.delivery.acceptance, ...view.counts }
  }
  const left = observed(first), right = observed(next)
  if (!left || !right) return
  const plan = new Set(baseline.expected)
  if (plan.size !== new Set(current.expected).size || !current.expected.every(key => plan.has(key))) return
  try {
    if (permits({ ...a }) !== true || permits({ ...b }) !== true) return
  } catch { return }
  return {
    pairs: 1, verificationDeltaMs: right.ms - left.ms, manualDelta: right.manual - left.manual,
    retryDelta: right.retries - left.retries, acceptance: [left.acceptance, right.acceptance],
  }
}

/** One non-reused host revision covering all permissions for this reading. Null means unavailable. */
export type GrantRevision = () => string | null

// A later permission check can invalidate an earlier one. Without a revision the host holds a fixed grant.
function underGrant<T>(revision: GrantRevision | undefined, read: () => T) {
  if (revision === undefined) return read()
  try {
    const before = revision()
    if (typeof before !== 'string' || !before.trim()) return
    const result = read()
    if (revision() === before) return result
  } catch { return }
}

/** One descriptive pair, current minus baseline. A missing or restricted comparison is never a zero. */
export function compare(baseline: Ticket, current: Ticket, permits: Permit, revision?: GrantRevision) {
  const prior = pin(baseline), ticket = pin(current)
  return underGrant(revision, () => pair(prior, ticket, reading(prior, permits), reading(ticket, permits), permits))
}

const dated = (ms?: number): ms is number => ms !== undefined && Number.isSafeInteger(ms) && ms >= 0 && ms <= 8_640_000_000_000_000
const instant = (ms: number) => dated(ms) ? new Date(ms).toISOString() : 'time unavailable'

function cohort(read: ReturnType<typeof frozen>, matched: boolean) {
  if (!read) return
  const { tickets, later, gaps } = read.report
  const eligible = tickets.filter(t => t.verificationEligible)
  const verified = eligible.filter(t => t.verificationMs !== null && !read.outdated(t.subject))
  return [
    'Factory cohort', instant(read.fromMs) + ' to ' + instant(read.untilMs),
    'Evidence as of ' + instant(read.knownAtMs),
    tickets.length + (tickets.length === 1 ? ' ticket' : ' tickets'),
    eligible.length ? verified.length + '/' + eligible.length + ' verified' : 'verification coverage unknown',
    (tickets.length - (matched ? 2 : 0)) + ' unmatched',
    later.length && later.length + ' created later', gaps.length && 'incomplete measurement',
  ].filter(Boolean).join(' · ')
}

function same(a: Context, b: Context) {
  return a.project === b?.project && a.run === b.run && a.ticket === b.ticket &&
    a.attempt === b.attempt && a.target === b.target && a.mode === b.mode
}

function relationship(parent: Context, child: Child, permits: Permit) {
  const { context, state, notice, consumption, delivery } = child
  if (context?.project !== parent.project || context.target !== parent.target || context.mode !== parent.mode ||
      ![context.run, context.attempt].every(s => typeof s === 'string' && s.trim()) ||
      (context.run === parent.run && context.attempt === parent.attempt) ||
      ![child.parent, child.attempt].every(n => Number.isSafeInteger(n) && n > 0) ||
      !['queued', 'started', 'returned', 'failed', 'unknown'].includes(state) || permits({ ...context }) !== true) return
  const label = 'Parent attempt ' + child.parent + ' → child attempt ' + child.attempt
  const start = dated(child.startedMs) ? 'started ' + instant(child.startedMs) : undefined
  if (state !== 'returned') return [label, state === 'started' && start ? start : state, 'delivery unknown'].join(' · ')
  const returned = dated(child.returnedMs) && child.returnedMs >= (child.startedMs ?? 0)
    ? 'returned ' + instant(child.returnedMs) : 'returned'
  const receipt = consumption === 'unread' ? 'unread' :
    consumption === 'consumed' && notice === 'intact' ? 'consumed' : 'consumption unknown'
  return [label, start, returned, 'notice ' + (notice === 'truncated' || notice === 'intact' ? notice : 'unknown'),
    receipt, 'delivery ' + (delivery === 'verified' || delivery === 'failed' ? delivery : 'unknown')].filter(Boolean).join(' · ')
}

type Note = { relation?: string, inspect: boolean, recovered: boolean, usage?: string }
type ChildReading = { scope: Context, note: Note, charge?: Money }

// Usage writes equal amounts alike, so 0.7500 and 0.75 agree and no digit is lost. A label is only equal to itself.
const value = ({ note, charge }: ChildReading) => charge ? JSON.stringify(sums([{ name: charge.currency, amount: charge.amount }])) : note.usage

// A retried lookup can return the same child's one charge. Disagreement leaves attribution unknown.
function reconcileCharges(children: ChildReading[]) {
  const attempts = Map.groupBy(children, ({ scope }) => JSON.stringify([scope.project, scope.run, scope.attempt]))
  for (const group of attempts.values()) {
    const rows = group.filter(({ note }) => note.usage !== undefined)
    if (rows.length < 2) continue
    const first = value(rows[0]!), conflict = rows.some(row => value(row) !== first)
    for (const { note } of rows.slice(conflict ? 0 : 1)) note.usage = conflict ? undefined : 'same child'
  }
}

// Public steps omit private stream IDs. Two matching starts in a millisecond cannot support a link.
function annotations(ticket: Ticket, steps: Step[], permits: Permit) {
  const { context, evidence } = ticket
  const children: ChildReading[] = []
  if (!evidence || !same(context, evidence.context) || !Array.isArray(evidence.steps)) return { notes: [], children }
  const identity = (s: Evidence) => JSON.stringify([s.key, s.atMs, s.trigger, s.via])
  const observed = Map.groupBy(steps, identity)
  const linked = Map.groupBy<string, Evidence>(evidence.steps, identity)
  const ledger = typeof evidence.usageSnapshot === 'string' && !!evidence.usageSnapshot.trim()
  const notes = steps.map(step => {
    const id = identity(step), candidates = linked.get(id)
    if (!step.via || observed.get(id)?.length !== 1 || candidates?.length !== 1) return
    const { child: link, charge, recovered, inspect } = candidates[0]!
    const child = link && { ...link, context: { ...link.context } }
    const relation = child && relationship(context, child, permits)
    if (child && !relation) return
    const note: Note = { relation, inspect: inspect === true, recovered: recovered === true && step.outcome === 'passed' }
    const row: ChildReading | undefined = child && { scope: child.context, note }
    if (row) children.push(row)
    if (!ledger || child?.state === 'queued' || child?.state === 'unknown') return note
    if (charge === 'unpriced') note.usage = 'unpriced'
    else if (charge === 'included') note.usage = relation ? 'included in parent' : undefined
    else if (charge && typeof charge.currency === 'string' && /^[A-Z]{3}$/.test(charge.currency) && typeof charge.amount === 'string' &&
        /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(charge.amount)) {
      note.usage = charge.currency + ' ' + charge.amount
      // Permission checks of later children can run host code. Compare what is shown.
      if (row) row.charge = { ...charge }
    }
    return note
  })
  reconcileCharges(children)
  return { notes, children }
}

// Keep every permission check on the same run and attempt as the original reading.
function pin(ticket: Ticket): Ticket {
  return { ...ticket, context: { ...ticket.context } }
}

/**
 * Show observed work, independently checked delivery and optional baseline from the same authorized export.
 * A partial report lists the visible work but never claims zero unobserved retries.
 */
export function activity(selected: Ticket, permits: Permit, baseline?: Ticket, revision?: GrantRevision) {
  const ticket = pin(selected)
  const prior = baseline && pin(baseline)
  return underGrant(revision, () => reading(ticket, permits, prior))
}

function reading(ticket: Ticket, permits: Permit, prior?: Ticket) {
  const read = frozen(ticket, permits)
  const view = project(ticket, permits, read)
  if (!view) return
  const comparison = prior && read && isDeepStrictEqual(prior.measurement, read.measurement)
    ? pair(prior, ticket, project(prior, permits, read), view, permits) : undefined
  try {
    const { notes, children } = annotations(ticket, view.steps, permits)
    if (permits({ ...ticket.context }) !== true) return
    if (children.some(({ scope }) => permits({ ...scope }) !== true)) return
    if (children.length && permits({ ...ticket.context }) !== true) return
    if (comparison && prior && permits({ ...prior.context }) !== true) return
    return { ...view, notes, comparison, cohort: view.delivery && cohort(read, !!comparison) }
  } catch { return }
}

type Report = NonNullable<ReturnType<typeof activity>>

function charges({ notes, counts }: Report) {
  const observed = notes.flatMap(note => note?.usage ? [note.usage] : [])
  if (!observed.length || !counts) return 'Charges unknown'
  const unpriced = observed.filter(value => value === 'unpriced').length
  const included = observed.filter(value => value === 'included in parent').length
  const repeated = observed.filter(value => value === 'same child').length
  const priced = observed.length - included - unpriced - repeated, missing = counts.called - observed.length
  return ['Reported charges', priced && priced + ' priced', unpriced && unpriced + ' unpriced',
    included && included + ' included in parent', repeated && repeated + (repeated === 1 ? ' repeated child link' : ' repeated child links'),
    missing && missing + ' unknown'].filter(Boolean).join(' · ')
}

/** The public text shared by CLI and ticket details. Missing and partial activity are never totals. */
export function readout(view: Report) {
  const duration = (ms?: number | null) => ms == null ? 'unknown' : ms === 0 ? '<1 ms' : ms + ' ms'
  const { delivery, counts } = view
  const summary = counts ? [
    counts.called && counts.called + (counts.called === 1 ? ' observed call' : ' observed calls'),
    counts.failed && counts.failed + ' failed',
    counts.retries && counts.retries + (counts.retries === 1 ? ' retry' : ' retries'),
    counts.manual && counts.manual + ' manual',
    counts.skipped && counts.skipped + ' skipped',
  ].filter(Boolean).join(' · ') : 'No activity evidence'
  const outcome = delivery ? [delivery.status === 'merged' && delivery.mergeMs !== null ? '' : 'Status ' + delivery.status,
    'Time to merge ' + duration(delivery.mergeMs), 'verification ' + duration(delivery.verificationMs),
    'acceptance ' + delivery.acceptance].filter(Boolean).join(' · ') : 'Outcome unknown'
  const operations = view.steps.map(({ key, via, atMs, elapsedMs, trigger, outcome }, index) => {
    const note = view.notes[index]
    return {
      key, when: instant(atMs), route: [trigger, via].filter(Boolean).join(' · '),
      result: [outcome, elapsedMs === null ? '' : duration(elapsedMs),
        outcome === 'running' && 'result unknown', note?.recovered && 'recovered'].filter(Boolean).join(' · '),
      detail: [note?.relation, note?.usage].filter(Boolean).join(' · '),
      inspect: note?.inspect === true,
    }
  })
  const pair = view.comparison
  const comparison = pair ? ['1 matched live pair, current minus baseline', 'verification ' + pair.verificationDeltaMs + ' ms',
    'manual ' + pair.manualDelta, 'retries ' + pair.retryDelta, 'acceptance ' + pair.acceptance.join(' → '),
    pair.acceptance[0] === 'passed' && pair.acceptance[1] === 'failed' && 'quality regression',
    'Descriptive only, no causal inference'].filter(Boolean).join(' · ') : 'No matched comparison'
  return { mode: view.mode, coverage: view.coverage, summary, operations, unseen: view.unseen,
    incomplete: view.incomplete, outcome, acceptance: delivery?.acceptance ?? 'unknown',
    cohort: view.cohort ?? 'Cohort unknown', charges: charges(view), comparison }
}

/** Compact ticket detail for the terminal. Timestamps are UTC. No host or project fields are printed. */
export function describe(view: Report) {
  const report = readout(view)
  return [
    [report.mode, report.coverage, report.summary].join(' · '),
    ...report.operations.map(row => [row.when, row.key, row.route, row.result, row.detail].filter(Boolean).join(' · ')),
    ...report.unseen.map(key => key + ' · unobserved'),
    report.incomplete && 'Missing or incomplete observations',
    report.outcome, report.cohort, report.charges, report.comparison,
  ].filter(Boolean).join('\n')
}
