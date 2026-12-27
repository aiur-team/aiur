import { summarize } from '../src/summary.ts'
import type { TrialSheet } from '../src/trials.ts'

type Summary = Exclude<ReturnType<typeof summarize>, string>
type Unit = Summary['units'][number]
type Spec = {
  experiment_id: string, design: 'independent-two-group', assignments: Readonly<Record<string, readonly string[]>>
  cutoff_ms: number, min_samples: number, primary_metrics: readonly string[]
  metrics: readonly { id: string, kind: 'duration', unit: 'ms', direction: 'lower_is_better', method: 'sample median' }[]
}
type Snapshot = {
  experiment_id: string, groups: string[], metrics: Record<string, {
    kind: 'duration', rows: { unit_id: string, group: string, value: number, censored: false }[]
  }>
}

type Options = {
  history?: boolean
  /** The host must verify the saved specification against this digest before returning it. */
  readSpec?: (specDigest: string) => Spec | undefined
  analyze?: (spec: Spec, snapshot: Snapshot, request: { design: 'independent-two-group', family: string[] }) => unknown
}

function cell(value: string) {
  const escaped = value.replace(/[\x00-\x1f]/g, ' ').replace(/[\\|`*_[\]~]/g, '\\$&')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[@#:]/g, c => '&#' + c.charCodeAt(0) + ';')
    .replace(/\b(www)\./gi, '$1&#46;')
  return /[@#]|\bwww\.|:\/\//i.test(value) ? '<code>' + escaped + '</code>' : escaped
}

function evidence(ref: string | null) {
  if (!ref) return 'unknown'
  return /^(?:[\w-]+\/)+[\w-]+(?:\.[\w-]+)*$/.test(ref) ? '[receipt](' + ref + ')' : cell(ref)
}

function reason(report: Summary, budget: number, failures: number) {
  const reasons = []
  if (report.failed + report.timedOut > failures) reasons.push('failure limit exceeded')
  if (BigInt(report.knownCostMicros) > BigInt(budget)) reasons.push('budget exceeded')
  if (!report.complete) reasons.push('incomplete register')
  if (report.unknownCost) reasons.push('unknown cost')
  if (report.held && !reasons.length) reasons.push('outcome pending')
  if (report.assigned < report.planned) reasons.push('unissued plans')
  if (report.incomplete) reasons.push('incomplete delivery')
  if (report.exposureCheck === 'inconclusive') reasons.push('incomplete or mismatched exposure')
  return reasons.join(', ')
}

// This example supports just the frozen, single-metric sample median. BO-61 owns all estimates.
function sample(spec: Spec, metric: string, cutoff: number, units: Unit[]): Snapshot | undefined {
  const groups = Object.keys(spec.assignments)
  const [measure] = spec.metrics
  if (typeof spec.experiment_id !== 'string' || !spec.experiment_id.trim() || spec.design !== 'independent-two-group' ||
      groups.length !== 2 || groups.some(g => /^\d+$/.test(g)) ||
      spec.cutoff_ms !== cutoff || !Number.isSafeInteger(spec.min_samples) || spec.min_samples < 1 ||
      spec.primary_metrics.length !== 1 || spec.primary_metrics[0] !== metric || spec.metrics.length !== 1 ||
      measure.id !== metric || measure.kind !== 'duration' || measure.unit !== 'ms' ||
      measure.direction !== 'lower_is_better' || measure.method !== 'sample median') return
  const byId = new Map(units.map(unit => [unit.unitId, unit]))
  const rows = []
  for (const group of groups) {
    const ids = spec.assignments[group]
    if (!Array.isArray(ids) || !ids.length) return
    for (const id of ids) {
      const u = byId.get(id)
      if (!u || u.assigned !== group || u.status !== 'verified' || u.durationMs === null) return
      rows.push({ unit_id: id, group, value: u.durationMs, censored: false as const })
      byId.delete(id)
    }
  }
  if (byId.size) return
  rows.sort((a, b) => a.unit_id < b.unit_id ? -1 : 1)
  return { experiment_id: spec.experiment_id, groups, metrics: { [metric]: { kind: 'duration', rows } } }
}

/**
 * Render an offline synthetic worksheet. Only verified durations enter differences or the optional sample.
 * @param sheet - Frozen study, independent register and journal. Use null for unknown fields or omit the whole report.
 * @param options - Mark before/after history explicitly. Supply a local statistics fixture only for independent tasks.
 * @returns Markdown with its reconciled counts, pair differences and duration gaps, or the worksheet refusal.
 */
export async function renderStudy(sheet: TrialSheet, options: Options = {}) {
  const summary = summarize(sheet)
  if (typeof summary === 'string') return summary
  const { plan, order } = sheet.study
  const { design, metric, specDigest, cutoffMs, budgetMicros, maxFailures } = plan
  const issued = new Map(summary.units.map(u => [u.unitId, u]))
  const units = order.flatMap(id => issued.get(id) ?? [])
  const arms = [...new Set(plan.units.map(u => u.assigned))].sort()
  const gaps = units.filter(u => u.durationMs === null).map(u => u.unitId)
  const problems = reason(summary, budgetMicros, maxFailures)
  const state = summary.stopped ? 'Stopped' : summary.held ? 'Held' : 'Incomplete'
  const register = summary.complete ? 'issued units verified.' : 'recorded starts verified. Total starts unknown.'
  const lines = [
    '# Synthetic study · ' + cell(plan.question), '',
    'Project ' + cell(summary.project) + ' · ' + design + ' · ' + cell(metric), '',
    summary.verified + ' of ' + summary.assigned + ' ' + register + ' ' + summary.planned + ' planned.', '',
    ...(problems ? [state + ' · ' + problems + '. Comparison inconclusive.', ''] : []),
    '- Known cost ' + summary.knownCostMicros + ' micros. Units without a cost receipt · ' + summary.unknownCost,
    '- Cutoff ' + cutoffMs + ' ms. Budget ' + budgetMicros + ' micros. Allowed failures · ' + maxFailures,
    '- Stop rule · ' + cell(plan.stopRule),
    '- Study digest · ' + summary.studyDigest, '',
    '| Arm | Planned | Issued | Verified | Failed | Timed out | Missing | Unverified |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const arm of arms) {
    const rows = units.filter(u => u.assigned === arm)
    const count = (status: Unit['status']) => rows.filter(u => u.status === status).length
    const planned = plan.units.filter(u => u.assigned === arm).length
    lines.push('| ' + [cell(arm), planned, rows.length, count('verified'), count('failed'), count('timedOut'),
      count('missing'), count('unverified')].join(' | ') + ' |')
  }

  const pairs = []
  if (design === 'paired') {
    const [left, right] = arms
    lines.push('', '## Verified time by task', '', 'Difference in ms · ' + cell(right) + ' − ' + cell(left), '')
    const grouped = Map.groupBy(plan.units, task => task.pairId!)
    for (const pairId of [...grouped.keys()].sort()) {
      const tasks = grouped.get(pairId)!
      const duration = (arm: string) => issued.get(tasks.find(t => t.assigned === arm)!.unitId)?.durationMs
      const a = duration(left), b = duration(right)
      const differenceMs = a == null || b == null ? null : b - a
      pairs.push({ pairId, differenceMs })
      lines.push('- ' + cell(pairId) + ' · ' + (differenceMs === null ? 'incomplete pair' : differenceMs + ' ms'))
    }
  }

  lines.push('', '## Issued evidence', '',
    '| Unit | Trial | Outcome | Reported ms | Verified ms | Censored ms | Cost in micros | Evidence |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | --- |')
  for (const u of units) {
    const status = u.status === 'timedOut' ? 'timed out' : u.status
    lines.push('| ' + [cell(u.unitId), cell(u.trialId ?? 'unknown'), status, u.elapsedMs ?? 'unknown',
      u.durationMs ?? '—', u.censoredMs ?? '—', u.costMicros ?? 'unknown', evidence(u.evidence)].join(' | ') + ' |')
  }
  lines.push('', '## Exposure', '',
    '| Unit | Task | Assigned | Expected build | Served | Actual build | Exposure |',
    '| --- | --- | --- | --- | --- | --- | --- |')
  for (const u of units) {
    lines.push('| ' + [cell(u.unitId), cell(u.pairId ?? '—'), cell(u.assigned), cell(u.expectedBuildDigest),
      cell(u.served ?? 'unknown'), cell(u.servedBuildDigest ?? 'unknown'), u.exposure].join(' | ') + ' |')
  }

  let method: 'descriptive' | 'statistics owner' = 'descriptive'
  let message = 'Descriptive only.'
  const complete = summary.complete && !summary.held && !summary.stopped && summary.verified === summary.planned
  if (options.history) message += ' Before and after observations cannot establish causation.'
  else if (design === 'independent-two-group' && !plan.units.some(u => u.pairId !== undefined) && complete) {
    message += ' Statistics unavailable.'
    try {
      const spec = options.analyze && options.readSpec?.(specDigest)
      const snapshot = spec && sample(spec, metric, cutoffMs, units)
      if (spec && snapshot && options.analyze) {
        const result = await options.analyze(spec, snapshot, { design, family: [metric] })
        if (result && typeof result === 'object') {
          method = 'statistics owner'
          message = 'The offline statistics fixture received the complete sample.'
        }
      }
    } catch {
      // The descriptive evidence remains usable without a statistics owner.
    }
  }
  lines.push('', message, '')
  return { markdown: lines.join('\n'), summary, method, pairs, gaps }
}
