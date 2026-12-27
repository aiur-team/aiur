import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { assess, type CaseId, type Observation } from '../../group-testing/src/assess.ts'

const kinds = {
  typescript: 'bounded', rust: 'bounded', kani: 'bounded', bash: 'fixture',
  model: 'model', theorem: 'theorem',
} as const

/** Project-approved scope, checker and harness against which to judge one rule. */
export type Plan = {
  project: string, subject: string, digest: string, operation: string, environment: string,
  rule: string, method: keyof typeof kinds, checker: string, harness: string, producer: string,
  assumptions: string, bounds: string, outside: string, cases?: number,
}
/** Smallest reported input where the observed answer differs from the expected one. */
export type Example = { input: string, expected: string, actual: string }
/** Coverage and diagnostics supplied by a trusted reader after authenticating the report. */
export type Capture = {
  row: Observation, complete: boolean, reachable: boolean, challenged: boolean,
  checked?: number, failure?: Example, advisory?: string, warning?: string,
}

const named = (v: unknown) => typeof v === 'string' && v.trim() !== '' && v.isWellFormed()
/** Bind a Tests case to all scope inputs. Throws for missing pins or invalid bounds. */
export function caseFor(plan: Plan): CaseId {
  const { project, subject, digest, operation, environment, rule, method, checker,
    harness, producer, assumptions, bounds, outside, cases } = plan
  const pins = [project, subject, digest, operation, environment, rule, method, checker,
    harness, producer, assumptions, bounds, outside]
  if (!pins.every(named) || !Object.hasOwn(kinds, method) ||
      (cases !== undefined && (!Number.isSafeInteger(cases) || cases < 1)) ||
      (cases === undefined && ['typescript','rust','bash'].includes(method))) throw Error('invalid plan')
  const hash = createHash('sha256').update(JSON.stringify([...pins, cases ?? null])).digest('hex')
  return { operation, environment, kind: kinds[method], checkRef: 'sha256:' + hash }
}

/** Select history or the confirmed PR attempt, using both the run identity and the attempt number. */
export type Selection = { view: 'history' } | {
  view: 'pr', selected: Pick<Observation, 'observationId'|'attempt'> | null,
}
/** Result for a single rule, including its limits and any usable counterexample. */
export type Summary = Pick<Plan, 'subject'|'digest'|'rule'|'method'|'checker'|'assumptions'|'bounds'|'outside'|'cases'> & {
  view: Selection['view'],
  kind: CaseId['kind'], status: 'passed'|'failed'|'unverified', reason: string,
  checked?: number, failure?: Example, advisory?: string, warning?: string,
}

/** Ask Tests to resolve a result and withhold a pass if the capture lacks coverage or a working control. */
export function inspect(approved: Plan, captures: readonly Capture[], selection: Selection = { view: 'history' }): Summary {
  const plan = structuredClone(approved)
  const id = caseFor(plan)
  const { subject, digest, rule, method, checker, assumptions, bounds, outside, cases } = plan
  const base = { subject, digest, rule, method, checker, assumptions, bounds, outside, cases, kind: id.kind, view: selection.view }
  const unknown = (reason: string): Summary => ({ ...base, status: 'unverified', reason })
  const reports = new Map<string, Capture>()
  for (const run of structuredClone(captures)) {
    const { row } = run
    const previous = reports.get(row.observationId)
    if (previous && !isDeepStrictEqual(previous, run)) return unknown('Conflicting copies of one report')
    reports.set(row.observationId, run)
  }
  const related = [...reports.values()].map(run => run.row).filter(row =>
    row.producer === plan.producer && row.digest === digest && row.id.operation === id.operation && row.id.environment === id.environment)
  const mismatch = selectionError(related, id, selection)
  if (mismatch) return unknown(mismatch)
  if (!related.length) return unknown('No matching report')
  const assessment = assess({ digest, required: [id], observations: related })
  if (assessment === 'invalid_evidence' || assessment.unverified.length) return unknown('No conclusive result')
  // After assess accepts the order, there is one current report for this case.
  const current = assessment.history.reduce((a, b) => (a.order ?? 0) > (b.order ?? 0) ? a : b)
  return summarize(base, reports.get(current.observationId)!, assessment.failed.length > 0)
}

function selectionError(related: Observation[], id: CaseId, selection: Selection) {
  if (selection.view === 'pr') {
    const wanted = selection.selected
    if (!wanted) return 'No confirmed current attempt'
    const chosen = related.find(row => row.observationId === wanted.observationId && row.attempt === wanted.attempt)
    if (!chosen || !isDeepStrictEqual(chosen.id, id)) return 'Current report missing or scope changed'
    const prior = new Set<string>()
    for (const row of related) {
      if (row === chosen) continue
      if (row.attempt === chosen.attempt || row.order === undefined || chosen.order === undefined ||
          !Number.isSafeInteger(row.order) || row.order >= chosen.order) return 'Cannot confirm the selected attempt'
      // A changed domain can hide a disputed attempt from the current case's verdict.
      const key = JSON.stringify([row.attempt, row.id.kind, row.id.checkRef])
      if (prior.has(key)) return 'Conflicting reports for an earlier attempt'
      prior.add(key)
    }
  } else if (related.some(row => !isDeepStrictEqual(row.id, id))) {
    return 'Select one historical check and domain'
  }
}

function summarize(base: Omit<Summary, 'status' | 'reason'>, capture: Capture, failed: boolean): Summary {
  const { cases } = base
  const { complete, reachable, challenged, checked, failure, advisory, warning } = capture
  const unknown = (reason: string): Summary => ({ ...base, status: 'unverified', reason })
  const notes = { advisory: named(advisory) ? advisory : undefined, warning: named(warning) ? warning : undefined }
  const count = Number.isSafeInteger(checked) && checked! > 0 ? checked : undefined
  if (failed) {
    const example = failure && [failure.input, failure.expected, failure.actual].every(named)
      && failure.expected !== failure.actual ? { input: failure.input, expected: failure.expected, actual: failure.actual } : undefined
    return { ...base, ...notes, status: 'failed', reason: 'Rule violated', checked: count, failure: example }
  }
  if (warning !== undefined || (advisory !== undefined && !named(advisory))) {
    return { ...unknown('Unresolved premise or invalid warning'), ...notes }
  }
  if (failure !== undefined || complete !== true || reachable !== true || challenged !== true ||
      (checked !== undefined && !count) || (cases !== undefined && cases !== count)) {
    return unknown('Incomplete coverage or missing control')
  }
  return { ...base, ...notes, status: 'passed', reason: 'Checked within the stated scope', checked: count }
}
