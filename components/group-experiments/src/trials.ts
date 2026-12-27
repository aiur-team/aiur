import { defineStudy, type FrozenStudy, type PlannedUnit } from './study.ts'

type Identity = Readonly<{ id: string, project: string, studyDigest: string, unitId: string }>

/** An existing assignment receipt. Its ID identifies an actual issue, distinct from a plan or a run. */
export type Issued = Identity & PlannedUnit

/** Saved observations only. Use null for unknown facts and 'missing' until an outcome arrives. */
export type Trial = Identity & Readonly<{
  trialId: string
  source: 'direct' | 'editor' | 'voice'
  /** Record the arm actually seen, including exposure through other routes. Never infer it from the build. */
  served: string | null
  servedBuildDigest: string | null
  /** Voice reservations require this field. Null means no observed playback. */
  firstAudioMs?: number | null
  result: 'pass' | 'fail' | 'timeout' | 'missing'
  /** Opaque receipt authenticated by the independent verifier for this trial and study. */
  evidence: string | null
  /** Lower bound while missing. Only a terminal report can establish the final duration. */
  elapsedMs: number | null
  /** Final charge in unsigned decimal micros. Keep null until the cost is known. */
  costMicros: string | null
}>

/** One project's frozen worksheet, independent register of issued work and append-only observations. */
export type TrialSheet = Readonly<{
  study: FrozenStudy, project: string, issued: readonly Issued[], trials: readonly Trial[]
  /** True only if the source recorded all eligible starts, including those that failed before initialization. */
  complete: boolean
}>

type Exposure = 'matched' | 'mismatched' | 'unknown'
type Reconciled = TrialSheet & Readonly<{
  rows: readonly (Trial & Issued & { readonly exposure: Exposure })[]
  /** Shared or unknown exposure cannot support a benefit claim. A match alone proves no benefit either. */
  exposureCheck: 'matched' | 'inconclusive'
}>

const facts = ['served', 'servedBuildDigest', 'result', 'evidence', 'elapsedMs', 'costMicros', 'firstAudioMs'] as const
const identity = ['id', 'project', 'studyDigest', 'unitId']
const issueFields = [...identity, 'assigned', 'pairId', 'expectedBuildDigest']
const trialFields = [...identity, 'source', 'trialId', ...facts]
const text = (s: unknown) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()
const time = (n: number | null | undefined) => n === null || (typeof n === 'number' && Number.isFinite(n) && n >= 0)

// Read stored values only, as in defineStudy. Never let a getter change an identity between checks.
function record(value: object, fields?: string[]) {
  return value && typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) &&
    Reflect.ownKeys(value).every(key => {
      const field = Object.getOwnPropertyDescriptor(value, key)
      return typeof key === 'string' && (!fields || fields.includes(key)) && field?.enumerable && Object.hasOwn(field, 'value')
    })
}

function item<T>(list: readonly T[], index: number): T | undefined {
  return Object.getOwnPropertyDescriptor(list, index)?.value
}

function valid(row: Trial) {
  return [row.trialId, row.id, row.unitId].every(text) &&
    [row.served, row.servedBuildDigest, row.evidence].every(v => v === null || text(v)) &&
    ['pass', 'fail', 'timeout', 'missing'].includes(row.result) && time(row.elapsedMs) &&
    (row.costMicros === null || (typeof row.costMicros === 'string' && /^(0|[1-9][0-9]*)$/.test(row.costMicros))) &&
    (row.source === 'voice' ? time(row.firstAudioMs) :
      (row.source === 'direct' || row.source === 'editor') && row.firstAudioMs === undefined)
}

function exposure(unit: Issued, row: Trial): Exposure {
  if (row.source === 'voice' && row.firstAudioMs === null) return 'unknown'
  if ((row.served !== null && row.served !== unit.assigned) ||
      (row.servedBuildDigest !== null && row.servedBuildDigest !== unit.expectedBuildDigest)) return 'mismatched'
  return row.served === null || row.servedBuildDigest === null ? 'unknown' : 'matched'
}

function combine(old: Trial, incoming: Trial, lowerBound: number | null) {
  if (old.trialId !== incoming.trialId || old.source !== incoming.source) return
  const merged = { ...old }
  let changed = false
  for (const key of facts) {
    if (key === 'elapsedMs') continue
    const before = old[key], after = incoming[key]
    if (before === after || after == null || (key === 'result' && after === 'missing')) continue
    if (before !== null && !(key === 'result' && before === 'missing')) return
    Object.assign(merged, { [key]: after })
    changed = true
  }
  const before = old.result === 'missing' ? null : old.elapsedMs
  const after = incoming.result === 'missing' ? null : incoming.elapsedMs
  if (before !== null && after !== null && before !== after) return
  const elapsedMs = merged.result === 'missing' ? lowerBound : before ?? after
  if (elapsedMs !== null && lowerBound !== null && elapsedMs < lowerBound) return
  return changed || old.elapsedMs !== elapsedMs ? { ...merged, elapsedMs } : old
}

/**
 * Reopen a worksheet and append only new facts for a previously issued unit. No work is assigned or started.
 * @param sheet - The caller supplies the authoritative issue register, pinned study and project scope.
 * @param next - Optional saved observation or late receipt. Omit to reconcile the journal alone.
 * @returns The immutable journal and merged observations, or a refusal without changing the input.
 */
export function recordTrial(sheet: TrialSheet, next?: Trial):
  Reconciled | 'invalid' | 'mismatchedSpec' | 'notIssued' | 'conflictingTrial' {
  if (!record(sheet) || !record(sheet.study) || !text(sheet.project) || typeof sheet.complete !== 'boolean' ||
      !Array.isArray(sheet.issued) || !Array.isArray(sheet.trials)) return 'invalid'
  const { project, complete } = sheet
  const study = defineStudy(sheet.study.plan, [sheet.study])
  if (typeof study === 'string') return study
  const { order } = sheet.study
  if (!Array.isArray(order) || order.length !== study.order.length ||
      study.order.some((unit, i) => item(order, i) !== unit)) return 'mismatchedSpec'

  const plan = new Map(study.plan.units.map(unit => [unit.unitId, unit]))
  const issued = new Map<string, Issued>()
  const byUnit = new Map<string, string>()
  for (let i = 0; i < sheet.issued.length; i++) {
    const issue = item<Issued>(sheet.issued, i)
    if (!issue || !record(issue, issueFields) || !text(issue.id)) return 'invalid'
    const { id, unitId, studyDigest } = issue
    const unit = plan.get(unitId)
    if (!unit || issue.project !== project || studyDigest !== study.studyDigest || issue.assigned !== unit.assigned ||
        issue.expectedBuildDigest !== unit.expectedBuildDigest || issue.pairId !== unit.pairId) return 'mismatchedSpec'
    if (byUnit.get(unitId) === id) continue
    if (issued.has(id) || byUnit.has(unitId)) return 'conflictingTrial'
    issued.set(id, Object.freeze({ ...unit, id, studyDigest, project }))
    byUnit.set(unitId, id)
  }

  const trials: Trial[] = []
  const bounds = new Map<string, number>()
  const byIssue = new Map<string, Trial>()
  const owner = new Map<string, string>()
  for (let i = 0; i < sheet.trials.length + (next === undefined ? 0 : 1); i++) {
    const row = i < sheet.trials.length ? item<Trial>(sheet.trials, i) : next
    if (!row || !record(row, trialFields) || !valid(row)) return 'invalid'
    if (row.studyDigest !== study.studyDigest || row.project !== project) return 'mismatchedSpec'
    const issue = issued.get(row.id)
    if (!issue) return 'notIssued'
    if (row.unitId !== issue.unitId || (owner.has(row.trialId) && owner.get(row.trialId) !== row.id)) return 'conflictingTrial'
    const old = byIssue.get(row.id)
    const bound = bounds.get(row.id) ?? null
    const raised = row.result === 'missing' && row.elapsedMs !== null && (bound === null || row.elapsedMs > bound)
    if (raised) bounds.set(row.id, row.elapsedMs)
    const merged = old ? combine(old, row, bounds.get(row.id) ?? null) : { ...row }
    if (!merged) return 'conflictingTrial'
    // A terminal outcome can arrive without a clock. Preserve the bound for later checks.
    if (merged === old && !(raised && merged.elapsedMs === null)) continue
    trials.push(Object.freeze({ ...row }))
    byIssue.set(row.id, merged)
    owner.set(row.trialId, row.id)
  }

  const rows = [...byIssue.values()].map(row => {
    const issue = issued.get(row.id)!
    return Object.freeze({ ...issue, ...row, exposure: exposure(issue, row) })
  })
  const matched = complete && rows.length > 0 && rows.length === issued.size && rows.every(row => row.exposure === 'matched')
  return Object.freeze({ study, project, complete, exposureCheck: matched ? 'matched' : 'inconclusive',
    issued: Object.freeze([...issued.values()]), trials: Object.freeze(trials), rows: Object.freeze(rows) })
}
