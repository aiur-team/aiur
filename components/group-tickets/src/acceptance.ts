import { isDeepStrictEqual as same } from 'node:util'
import type { Snapshot } from './decide.ts'

type Ticket = Pick<Snapshot, 'scope' | 'ref' | 'generation'>
/** One step of one outcome version, on the exact ticket that carries it. */
export type OutcomeStep = Ticket & { outcome: string, version: number, workKey: string }

/**
 * What the person was promised for one step. Give an intermediate step a narrow end, such as `landing`. If it waited for
 * the live result of a later step that depends on it, neither of them could finish.
 * For files and live results, `check` identifies an immutable test definition. Change it when the required behavior changes.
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
/** The check owner identifies the definition that ran and the receipt for that run. Independence excludes the writer and privileged sessions. */
type Check = { check: string, passed: boolean, independent: boolean, receipt: string }
/**
 * What the owners say now. Use null for a fact that nobody could read.
 * Read `use.check` from the authenticated result, never from the agreement, a display label or a timestamp.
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

/**
 * Authenticated facts for one step. The host vouches for their shape and source, and that they are current. Give `use` only if it was made
 * at the present `at`, and null otherwise. `observedMs` is the earliest read for this assessment on the clock of `agreedMs`.
 * A corrected promise requires a fresh assessment. It may confirm a current run of the same definition.
 */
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

/** A list of change names. `includes` on a text, or `every` on a list with holes, would accept too much. */
const names = (value: unknown): value is readonly string[] => Array.isArray(value) && Array.from(value).every(text)

function landing(branch: string, fact: Landing | null): Verdict {
  if (!fact) return unknown('no evidence')
  if (fact.branch !== branch || typeof fact.landed !== 'boolean' || !names(fact.changes)) return mismatch
  if (!fact.landed) return { met: false, reason: 'not landed' }
  return fact.changes.length ? { met: true } : mismatch
}

function checked(name: string, use: Check): Verdict {
  if (use.check !== name || use.independent !== true || !text(use.receipt) || typeof use.passed !== 'boolean') return mismatch
  return use.passed ? { met: true, receipt: use.receipt } : { met: false, reason: 'check failed' }
}

function live(end: AgreedEnd & { kind: 'live' }, { landing: change, serving, exposure, use }: Facts & { kind: 'live' }): Verdict {
  // First all present facts must be readable and tell one story. Facts about another target, audience or moment say nothing about this promise.
  const merged = landing(end.branch, change), result = use && checked(end.check, use)
  if ((change && merged.met === null) || result?.met === null) return mismatch
  const at = (serving ?? exposure ?? use)?.at
  if ([serving, exposure, use].some(fact => fact && (fact.target !== end.target || !count(fact.at) || fact.at !== at))) return mismatch
  if ([exposure, use].some(fact => fact && fact.cohort !== end.cohort)) return mismatch
  if ((exposure && typeof exposure.enabled !== 'boolean') || (serving && (!text(serving.build) || !names(serving.changes)))) return mismatch
  if (serving && use && use.build !== serving.build) return mismatch

  const missing = serving && merged.met && !change!.changes.every(id => serving.changes.includes(id))
  const unmet: Unmet | undefined = merged.met === false ? 'not landed' : exposure?.enabled === false ? 'not switched on' : missing ? 'not served' : undefined
  // A player who passes contradicts a change that is missing or switched off.
  if (unmet) return result?.met ? mismatch : { met: false, reason: unmet, at: unmet === 'not landed' ? undefined : at }
  return change && serving && exposure && result ? { ...result, at } : unknown('no evidence')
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

/** The one agreement for a step, if it can be tested. */
function agreement(step: OutcomeStep, { agreements }: PromiseSet) {
  const [first, ...rest] = agreements.filter(row => key(row) === key(step))
  return first && !rest.length && testable(first.end) && count(first.agreedMs) ? first : undefined
}

/**
 * The facts in each reading of a step that are about its promise. Readings that disagree prove nothing for the step, and each one still says
 * something about its run and its revision. One from before the agreement, or about something else, says nothing.
 */
const readings = (step: OutcomeStep, { end, agreedMs }: Agreement, evidence: readonly Evidence[]) => evidence.flatMap(row => {
  if (key(row) !== key(step) || !count(row.observedMs) || row.observedMs < agreedMs) return []
  const verdict = judge(end, row.facts)
  return verdict.met !== null || verdict.reason === 'no evidence' ? [row.facts] : []
})

/** The verdict on the one piece of evidence for a step. The same facts of the same time count once. Fields that a host adds beside them mean nothing. */
function assess(step: OutcomeStep, { end, agreedMs }: Agreement, evidence: readonly Evidence[]): { verdict: Verdict, observedMs?: number, facts?: Facts } {
  const [first, ...rest] = evidence.filter(row => key(row) === key(step))
  if (!first) return { verdict: unknown('no evidence') }
  if (!rest.every(row => row.observedMs === first.observedMs && same(row.facts, first.facts))) return { verdict: unknown('conflicting evidence') }
  const { observedMs, facts } = first
  if (!count(observedMs) || observedMs < agreedMs) return { verdict: unknown('evidence before agreement') }
  return { verdict: judge(end, facts), observedMs, facts }
}

const placed = (...names: string[]) => JSON.stringify(names)
const placeOf = (facts?: Facts) => facts?.kind === 'live' ? facts.serving ?? facts.exposure ?? facts.use : null
/**
 * The targets, revisions and runs that these facts describe in two ways. One revision of a target has one build, one list of changes and one switch for each
 * audience. In one place, one receipt names one run, as `clash` in repair.ts says. Its start time is not known here.
 * `all` has every reading, because a second reading cannot take back the first one. `present` has the ones that count for their step, at most one for each.
 * They must be from one revision, and nobody may have read a later one.
 */
function contradicted(all: readonly Facts[], present: readonly Facts[]) {
  const known = new Map<string, unknown>(), found = new Set<string>()
  const say = (about: string, field: string, value: unknown) => {
    const name = placed(about, field)
    if (!known.has(name)) known.set(name, value)
    else if (!same(known.get(name), value)) found.add(about)
  }
  const places = present.flatMap(facts => placeOf(facts) ?? [])
  for (const facts of all) {
    const place = placeOf(facts)
    if (facts.kind !== 'live' || !place) continue
    // A reading of a later revision shows that the target has moved on. An earlier one is history.
    if (places.some(({ target, at }) => target === place.target && at < place.at)) found.add(placed(place.target))
    const { serving, exposure, use } = facts, revision = placed(place.target, String(place.at))
    if (serving ?? use) say(revision, 'build', (serving ?? use)!.build)
    if (serving) say(revision, 'changes', new Set(serving.changes))
    if (exposure) say(revision, `switch ${exposure.cohort}`, exposure.enabled)
    if (use) say(placed(use.target, use.cohort, use.receipt), 'run', [use.check, use.passed, use.at])
  }
  return found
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
 * Live steps on one target must also describe one state of it. If they differ, none of them is met or earned. Two steps can use one run
 * only for the same check and result. If one receipt of a target and audience names two, only the steps with that receipt are in doubt.
 * Readings of one step that disagree prove nothing for it. Each still counts in these two comparisons, so reading a dispute again does not end it.
 * It closes nothing. After a committed closure keep the saved value, because later facts belong to `checkEarned`.
 * @returns True only if all active steps are met. False names a step that is known to be unmet. Null means that something is missing,
 * also for a list that is incomplete or has no active step.
 */
export function acceptance(ticket: Ticket, set: PromiseSet, evidence: readonly Evidence[]): { accepted: boolean | null, steps: StepResult[] } {
  if (!usable(ticket, set)) return { accepted: null, steps: [] }
  const found = new Map(set.steps.flatMap(row => {
    const agreed = row.status === 'active' ? agreement(row, set) : undefined
    return agreed ? [[key(row), { end: agreed.end, all: readings(row, agreed, evidence), ...assess(row, agreed, evidence) }] as const] : []
  }))
  // Facts that do not match their own step say nothing here. An incomplete read still counts.
  const split = contradicted([...found.values()].flatMap(({ all }) => all), [...found.values()].flatMap(({ verdict, facts }) => facts && (verdict.met !== null || verdict.reason === 'no evidence') ? [facts] : []))
  const steps = set.steps.flatMap((row): StepResult[] => {
    if (row.status === 'replaced' || row.status === 'withdrawn') return []
    const step = identity(row), judged = found.get(key(row))
    if (row.status === 'unsettled') return [{ ...step, ...unknown('link not settled') }]
    if (!judged) return [{ ...step, ...unknown('no agreed end') }]
    const { end, verdict, observedMs, facts } = judged, use = facts?.kind === 'live' ? facts.use : null
    if (verdict.met === null) return [{ ...step, met: null, reason: verdict.reason }]
    if (end.kind === 'live' && (split.has(placed(end.target)) || split.has(placed(end.target, String(placeOf(facts)?.at))) || (use && split.has(placed(use.target, use.cohort, use.receipt))))) return [{ ...step, ...unknown('conflicting evidence') }]
    if (!verdict.met) return [{ ...step, met: false, reason: verdict.reason }]
    if (end.kind !== 'live') return [{ ...step, met: true }]
    return [{ ...step, met: true, earned: { ...step, end: { ...end }, at: verdict.at!, observedMs: observedMs!, receipt: verdict.receipt! } }]
  })
  const accepted = steps.some(({ met }) => met === false) ? false : steps.length && steps.every(({ met }) => met === true) ? true : null
  return { accepted, steps }
}

/**
 * `regressed` opens this step of the outcome again, and nothing else. `key` stays the same for every delivery and caller until
 * the promise is earned again. Use it as the work key of the one repair.
 */
export type EarnedState = { state: 'holds' | 'unknown' | 'ended' } | { state: 'regressed', key: string, reason: Unmet, at: number }

/**
 * Compare a saved proof with the facts of now. It reads the evidence for this one step only. The ticket, its closure and the proof stay as they are.
 * Only a change after the proof can break it. Missing, older or contradictory facts give `unknown`. An event is only a reason to read:
 * pass what the owners say now, never the content of the event, because the switch can be on again.
 * Give each run its own receipt. A later run with the receipt of the proof gives `unknown` for as long as it is supplied, also if it really failed.
 * @returns `ended` if the outcome was corrected or withdrawn, so this promise is no longer owed.
 */
export function checkEarned(earned: Earned, set: PromiseSet, evidence: readonly Evidence[]): EarnedState {
  if (!usable(earned, set)) return { state: 'unknown' }
  const row = set.steps.find(step => key(step) === key(earned))
  if (row?.status === 'replaced' || row?.status === 'withdrawn') return { state: 'ended' }
  const agreed = row?.status === 'active' ? agreement(earned, set) : undefined
  // The proof must be whole, and the agreement that it met must still be the current one.
  if (!agreed || !same(agreed.end, earned.end) || !count(earned.at) || !text(earned.receipt)) return { state: 'unknown' }
  if (!count(earned.observedMs) || earned.observedMs < agreed.agreedMs) return { state: 'unknown' }
  const { verdict, observedMs, facts } = assess(earned, agreed, evidence)
  if (observedMs === undefined || observedMs < earned.observedMs) return { state: 'unknown' }
  if (verdict.met === null || verdict.at === undefined || verdict.at < earned.at) return { state: 'unknown' }
  // At this place one receipt names one run. The run that earned the proof cannot fail later or belong to another revision.
  const use = facts?.kind === 'live' ? facts.use : null
  if (use?.receipt === earned.receipt && (use.at !== earned.at || !use.passed)) return { state: 'unknown' }
  if (verdict.met) return { state: 'holds' }
  // The same target revision cannot be on in the proof and off now. Only a check can fail later at that revision.
  const later = verdict.at > earned.at || (verdict.reason === 'check failed' && observedMs > earned.observedMs)
  if (!later) return { state: 'unknown' }
  return { state: 'regressed', key: JSON.stringify(['regression', key(earned), earned.at, earned.observedMs]), reason: verdict.reason, at: verdict.at }
}
