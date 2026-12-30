import { isDeepStrictEqual as same } from 'node:util'
import type { Snapshot } from './decide.ts'

type Ticket = Pick<Snapshot, 'scope' | 'ref' | 'generation'>
/** One step of one outcome version, on the exact ticket that carries it. */
export type OutcomeStep = Ticket & { outcome: string, version: number, workKey: string }

/**
 * What the person was promised for one step. Give an intermediate step a narrow end, such as `landing`. If it waited for
 * the live result of a later step that depends on it, neither of them could finish.
 */
export type AgreedEnd =
  | { kind: 'landing', branch: string }
  | { kind: 'answer', request: string, revision: number }
  | { kind: 'file', name: string, check: string }
  | { kind: 'live', branch: string, target: string, cohort: string, check: string }

/** The saved agreement. Save it before the evidence is read. A corrected outcome has a new version and needs its own. */
export type Agreement = OutcomeStep & { end: AgreedEnd, agreedMs: number }

/**
 * Every outcome step that Intake linked to this ticket, read at one `version` of that list. `unsettled` can still be linked or sent.
 * `replaced` belongs to an older version of its outcome. Set `complete` only after reading all of them.
 */
export type PromiseSet = Ticket & {
  version: string, complete: boolean, agreements: readonly Agreement[]
  steps: readonly (OutcomeStep & { status: 'active' | 'unsettled' | 'replaced' | 'withdrawn' })[]
}

/** All changes of this ticket on the branch. `landed` is true only if every one of them landed. */
type Landing = { branch: string, landed: boolean, changes: readonly string[] }
/** A result of the agreed check. `independent` means that neither the writer nor a privileged session ran it. */
type Check = { check: string, passed: boolean, independent: boolean, receipt: string }
/**
 * What the owners say now. Use null for a fact that nobody could read.
 * `at` is the controller's revision of the target. It advances on every change of the build or its exposure, also on one that is undone later.
 */
export type Facts =
  | { kind: 'landing', landing: Landing | null }
  | { kind: 'answer', answer: { request: string, revision: number, receipt: string } | null }
  | { kind: 'file', file: { name: string, digest: string } | null, use: Check & { digest: string } | null }
  | { kind: 'live', landing: Landing | null
      serving: { target: string, build: string, changes: readonly string[], at: number } | null
      exposure: { target: string, cohort: string, enabled: boolean, at: number } | null
      use: Check & { target: string, build: string, cohort: string, at: number } | null }

/** Authenticated facts for one step. `observedMs` is the time of the earliest read, on the same clock as `agreedMs`. */
export type Evidence = OutcomeStep & { observedMs: number, facts: Facts }

/** The evidence that met a live promise. Save it with the closure and never replace it with a later failure. */
export type Earned = OutcomeStep & { end: AgreedEnd & { kind: 'live' }, at: number, observedMs: number, receipt: string }

type Unmet = 'not landed' | 'not served' | 'not switched on' | 'check failed'
type Unknown = 'link not settled' | 'no agreed end' | 'no evidence' | 'conflicting evidence' | 'evidence before agreement' | 'evidence does not match'
type Verdict = { met: true, at?: number, receipt?: string } | { met: false, reason: Unmet, at?: number } | { met: null, reason: Unknown }

/** One active step. Show `not switched on` while the change is merged and the agreed people cannot use it. */
export type StepResult = OutcomeStep & ({ met: true, earned?: Earned } | { met: false, reason: Unmet } | { met: null, reason: Unknown })

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
const identity = ({ scope, ref, generation, outcome, version, workKey }: OutcomeStep): OutcomeStep => ({ scope, ref, generation, outcome, version, workKey })
const key = (step: OutcomeStep) => JSON.stringify(Object.values(identity(step)))
const unknown = (reason: Unknown) => ({ met: null, reason }) as const
const mismatch = unknown('evidence does not match')

const endFields: Record<string, readonly string[]> = {
  landing: ['branch'], answer: ['request', 'revision'], file: ['name', 'check'], live: ['branch', 'target', 'cohort', 'check'],
}

/** An end that nobody can test is no agreement. An unknown extra field could change its meaning. */
function testable(end: AgreedEnd | undefined): end is AgreedEnd {
  if (!end || !Object.hasOwn(endFields, end.kind)) return false
  const { kind, ...rest } = end, fields = endFields[kind]
  return Object.keys(rest).length === fields.length && Object.entries(rest).every(([name, value]) =>
    fields.includes(name) && (name === 'revision' ? count(value) : text(value)))
}

function landing(branch: string, fact: Landing | null): Verdict {
  if (!fact) return unknown('no evidence')
  if (fact.branch !== branch) return mismatch
  if (fact.landed === false) return { met: false, reason: 'not landed' }
  return fact.landed === true && fact.changes.length && fact.changes.every(text) ? { met: true } : mismatch
}

function checked(name: string, use: Check): Verdict {
  if (use.check !== name || use.independent !== true || !text(use.receipt) || typeof use.passed !== 'boolean') return mismatch
  return use.passed ? { met: true, receipt: use.receipt } : { met: false, reason: 'check failed' }
}

function live(end: AgreedEnd & { kind: 'live' }, { landing: change, serving, exposure, use }: Facts & { kind: 'live' }): Verdict {
  const merged = landing(end.branch, change)
  if (merged.met === false) return merged
  // Facts about another target, audience or moment say nothing about this promise.
  if ([serving, exposure, use].some(fact => fact && (fact.target !== end.target || !count(fact.at)))) return mismatch
  if ([exposure, use].some(fact => fact && fact.cohort !== end.cohort)) return mismatch
  if (serving && exposure && serving.at !== exposure.at) return mismatch
  if (exposure?.enabled === false) return { met: false, reason: 'not switched on', at: exposure.at }
  if (!merged.met) return merged
  if (serving && !change!.changes.every(id => serving.changes.includes(id))) return { met: false, reason: 'not served', at: serving.at }
  if (!serving || !exposure || !use) return unknown('no evidence')
  if (exposure.enabled !== true || !text(serving.build) || use.build !== serving.build || use.at !== serving.at) return mismatch
  const result = checked(end.check, use)
  return result.met === null ? result : { ...result, at: serving.at }
}

function judge(end: AgreedEnd, facts: Facts): Verdict {
  if (end.kind === 'landing' && facts.kind === 'landing') return landing(end.branch, facts.landing)
  if (end.kind === 'live' && facts.kind === 'live') return live(end, facts)
  if (end.kind === 'answer' && facts.kind === 'answer') {
    const { answer } = facts
    if (!answer) return unknown('no evidence')
    return answer.request === end.request && answer.revision === end.revision && text(answer.receipt) ? { met: true } : mismatch
  }
  if (end.kind === 'file' && facts.kind === 'file') {
    const { file, use } = facts
    if (!file || !use) return unknown('no evidence')
    return file.name === end.name && text(file.digest) && use.digest === file.digest ? checked(end.check, use) : mismatch
  }
  return mismatch
}

/** The one piece of evidence for a step. A repeated delivery of the same evidence counts once. */
function single(step: OutcomeStep, evidence: readonly Evidence[]) {
  const [first, ...rest] = evidence.filter(row => key(row) === key(step))
  if (!first) return unknown('no evidence')
  return rest.every(row => same(row, first)) ? first : unknown('conflicting evidence')
}

/** The set for exactly this ticket, with each step once and one current version of each outcome. */
function usable(ticket: Ticket, set: PromiseSet) {
  const { scope, ref, generation } = ticket, own = (row: Ticket) => row.scope === scope && row.ref === ref && row.generation === generation
  if (![scope, ref, generation, set.version].every(text) || set.complete !== true || !own(set)) return false
  const versions = new Map<string, number>()
  for (const step of set.steps) {
    if (!own(step) || !text(step.outcome) || !text(step.workKey) || !count(step.version)) return false
    if (!['active', 'unsettled', 'replaced', 'withdrawn'].includes(step.status)) return false
    if (step.status !== 'active') continue
    if ((versions.get(step.outcome) ?? step.version) !== step.version) return false
    versions.set(step.outcome, step.version)
  }
  return new Set(set.steps.map(key)).size === set.steps.length
}

/**
 * Compare every active step of one ticket with its agreed end. Call it in the transaction of `closeIfCurrent` and use `accepted` there.
 * It closes nothing. After a committed closure keep the saved value, because later facts belong to `checkEarned`.
 * @returns True only if all active steps are met. False names a step that is known to be unmet. Null means that something is missing,
 * also for a list that is incomplete or has no active step.
 */
export function acceptance(ticket: Ticket, set: PromiseSet, evidence: readonly Evidence[]): { accepted: boolean | null, steps: StepResult[] } {
  if (!usable(ticket, set)) return { accepted: null, steps: [] }
  const steps = set.steps.flatMap((row): StepResult[] => {
    if (row.status === 'replaced' || row.status === 'withdrawn') return []
    const step = identity(row), agreed = set.agreements.filter(item => key(item) === key(step)), [{ end, agreedMs } = {} as Partial<Agreement>] = agreed
    if (row.status === 'unsettled') return [{ ...step, ...unknown('link not settled') }]
    if (agreed.length !== 1 || !testable(end) || !count(agreedMs)) return [{ ...step, ...unknown('no agreed end') }]
    const found = single(step, evidence)
    if ('met' in found) return [{ ...step, ...found }]
    const { observedMs, facts } = found
    if (!count(observedMs) || observedMs < agreedMs) return [{ ...step, ...unknown('evidence before agreement') }]
    const verdict = judge(end, facts)
    if (verdict.met === null) return [{ ...step, ...verdict }]
    if (!verdict.met) return [{ ...step, met: false, reason: verdict.reason }]
    if (end.kind !== 'live') return [{ ...step, met: true }]
    return [{ ...step, met: true, earned: { ...step, end: { ...end }, at: verdict.at!, observedMs, receipt: verdict.receipt! } }]
  })
  const accepted = steps.some(({ met }) => met === false) ? false : steps.length && steps.every(({ met }) => met) ? true : null
  return { accepted, steps }
}

/**
 * `regressed` opens this step of the outcome again, and nothing else. `key` stays the same for every delivery and caller until
 * the promise is earned again. Use it as the work key of the one repair.
 */
export type EarnedState = { state: 'holds' | 'unknown' | 'ended' } | { state: 'regressed', key: string, reason: Unmet, at: number }

/**
 * Compare a saved proof with the facts of now. The ticket, its closure and the proof stay as they are.
 * Only a change after the proof can break it. Missing, older or contradictory facts give `unknown`.
 * @returns `ended` if the outcome was corrected or withdrawn, so this promise is no longer owed.
 */
export function checkEarned(earned: Earned, set: PromiseSet, evidence: readonly Evidence[]): EarnedState {
  if (!usable(earned, set)) return { state: 'unknown' }
  const row = set.steps.find(step => key(step) === key(earned))
  if (row?.status === 'replaced' || row?.status === 'withdrawn') return { state: 'ended' }
  const found = row?.status === 'active' ? single(earned, evidence) : undefined
  if (!found || 'met' in found || !count(found.observedMs) || found.observedMs < earned.observedMs) return { state: 'unknown' }
  const verdict = judge(earned.end, found.facts)
  if (verdict.met === null || verdict.at === undefined || verdict.at < earned.at) return { state: 'unknown' }
  if (verdict.met) return { state: 'holds' }
  // The same target revision cannot be on in the proof and off now. A failed check can come later at that revision.
  const later = verdict.reason === 'check failed' ? found.observedMs > earned.observedMs : verdict.at > earned.at
  if (!later) return { state: 'unknown' }
  return { state: 'regressed', key: JSON.stringify(['regression', key(earned), earned.at, earned.observedMs]), reason: verdict.reason, at: verdict.at }
}
