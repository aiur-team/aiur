import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { assess, type CaseId, type Observation } from '../../group-testing/src/assess.ts'

const kinds = {
  typescript: 'bounded', rust: 'bounded', kani: 'bounded', bash: 'fixture',
  model: 'model', theorem: 'theorem',
} as const

// A trusted project supplies this plan independently of the candidate. The harness
// reference pins its input domain, expected answers, flags and dependencies.
export type Plan = {
  project: string, subject: string, digest: string, operation: string, environment: string,
  rule: string, method: keyof typeof kinds, checker: string, harness: string, producer: string,
  assumptions: string, bounds: string, outside: string, cases?: number,
}
export type Example = { input: string, expected: string, actual: string }
// Local presentation metadata for an authenticated report. Never accept these flags
// from the worker being checked. Native reports stay with the project.
export type Capture = {
  row: Observation, complete: boolean, reachable: boolean, challenged: boolean,
  checked?: number, failure?: Example, advisory?: string, warning?: string,
}

const named = (v: unknown) => typeof v === 'string' && v.trim() !== '' && v.isWellFormed()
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

// The trusted PR reader supplies a selection for this project, head and job
// after checking all pages and reruns. An attempt number is not a run ID.
export type Selection = { view: 'history' } | {
  view: 'pr', selected: Pick<Observation, 'observationId'|'attempt'> | null,
}
export type Summary = Pick<Plan, 'subject'|'digest'|'rule'|'method'|'checker'|'assumptions'|'bounds'|'outside'|'cases'> & {
  view: Selection['view'],
  kind: CaseId['kind'], status: 'passed'|'failed'|'unverified', reason: string,
  checked?: number, failure?: Example, advisory?: string, warning?: string,
}

// Only Tests resolves identities, reruns and results. Narrow what a positive
// observation can claim when the native job skipped cases or had no witness.
export function inspect(approved: Plan, captures: readonly Capture[], selection: Selection = { view: 'history' }): Summary {
  const plan = structuredClone(approved)
  const id = caseFor(plan)
  const { subject, digest, rule, method, checker, assumptions, bounds, outside, cases } = plan
  const base = { subject, digest, rule, method, checker, assumptions, bounds, outside, cases, kind: id.kind, view: selection.view }
  const unknown = (reason: string): Summary => ({ ...base, status: 'unverified', reason })
  if (selection.view === 'pr' && !selection.selected) return unknown('No confirmed current attempt')
  const reports = new Map<string, Capture>()
  for (const run of structuredClone(captures)) {
    const { row } = run
    const previous = reports.get(row.observationId)
    if (previous && !isDeepStrictEqual(previous, run)) return unknown('Conflicting copies of one report')
    reports.set(row.observationId, run)
  }
  const related = [...reports.values()].map(run => run.row).filter(row =>
    row.producer === plan.producer && row.digest === digest && row.id.operation === id.operation && row.id.environment === id.environment)
  if (selection.view === 'pr') {
    const wanted = selection.selected!
    const chosen = related.find(row => row.observationId === wanted.observationId && row.attempt === wanted.attempt)
    if (!chosen || !isDeepStrictEqual(chosen.id, id)) return unknown('Current report missing or scope changed')
    if (related.some(row => row !== chosen && (row.attempt === chosen.attempt || row.order === undefined ||
        chosen.order === undefined || !Number.isSafeInteger(row.order) || row.order >= chosen.order))) {
      return unknown('Cannot confirm the selected attempt')
    }
  } else if (related.some(row => !isDeepStrictEqual(row.id, id))) {
    return unknown('Select one historical check and domain')
  }
  const observations = related.filter(row => isDeepStrictEqual(row.id, id))
  if (!observations.length) return unknown('No matching report')
  const assessment = assess({ digest, required: [id], observations })
  if (assessment === 'invalid_evidence' || assessment.unverified.length) return unknown('No conclusive result')
  // After assess accepts the order, there is one current report for this case.
  const current = observations.reduce((a, b) => (a.order ?? 0) > (b.order ?? 0) ? a : b)
  const { complete, reachable, challenged, checked, failure, advisory, warning } = reports.get(current.observationId)!
  const notes = { advisory: named(advisory) ? advisory : undefined, warning: named(warning) ? warning : undefined }
  const count = Number.isSafeInteger(checked) && checked! > 0 ? checked : undefined
  if (assessment.failed.length) {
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
