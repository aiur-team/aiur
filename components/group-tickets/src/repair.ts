import { isDeepStrictEqual as same } from 'node:util'
import { acceptance, checkEarned, type Earned, type Evidence, type OutcomeStep, type PromiseSet } from './acceptance.ts'

/** One audience on one target. Revisions of two targets cannot be compared. */
export type Place = { target: string, cohort: string }

/**
 * One saved failure of this step, also one that a person reported through Intake. Keep every row. `receipt` is the id of the observation at its `source`, so two reports of one observation are one row.
 * `failedMs` is when it was seen to fail, and `at` the target revision at that time. Their owner must supply both.
 * Use null if it did not. The time of a message, or of your own read, is no substitute.
 */
export type Failure = OutcomeStep & Place & { source: string, receipt: string, at: number | null, failedMs: number | null }

/** One run of the agreed check by the independent ordinary-user probe. `ranMs` is when it started, on the clock of `failedMs`. */
export type Run = Place & { check: string, receipt: string, at: number, ranMs: number | null }

/** A run that proved one place, with the time when its result and the other facts were read there. */
export type Cover = Run & { ranMs: number, observedMs: number }

/** Everything saved for one step. `failures` has every row that its owner still stands behind. `reserved` holds each key for which a repair was started, also if that ticket is closed. */
export type RepairHistory = {
  original: Earned, failures: readonly Failure[], reserved: readonly string[]
  restored: readonly { earned: Earned, covers: readonly Cover[] }[]
}

/** The facts of now. `evidence` is the ordinary evidence. `elsewhere` has the same facts for each other place that failed. */
export type CurrentChecks = {
  evidence: readonly Evidence[], elsewhere: readonly (Place & Pick<Evidence, 'observedMs' | 'facts'>)[], runs: readonly Run[]
}

/** `unknown failure`: ask its owner. `no fresh proof`: run the agreed check there. A place can be private, so show this only to the owner of the promise. */
type Waiting = Place & { why: 'unknown failure' | 'no fresh proof' }
/**
 * Only `open` permits work, and `key` names the occurrence. The repair and the raise need a receipt each, saved with the effect:
 * `start` permits one repair, and `confirmed` one raise by Build Queue if it has none for this key and its own rules allow it now. That can be long after the start.
 */
export type Repair =
  /** `ended`: the promise is no longer owed. `unknown`: the links or saved rows cannot be used. `settled`: a proof covers every failure. */
  | { state: 'ended' | 'unknown' | 'settled' }
  /** A failure cannot be ordered against the proofs. Start nothing, keep the proofs, and save `waiting` as the next checks before you drop the trigger. */
  | { state: 'unresolved', waiting: Waiting[] }
  | { state: 'open', key: string, start: boolean, confirmed: boolean, waiting: Waiting[] }
  /** Save both beside the earlier proofs, and then complete the repair. */
  | { state: 'restored', key: string, earned: Earned, covers: Cover[] }

const text = (value: unknown) => typeof value === 'string' && value.trim() !== ''
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
const stepKey = ({ scope, ref, generation, outcome, version, workKey }: OutcomeStep) => JSON.stringify([scope, ref, generation, outcome, version, workKey])
const placeKey = ({ target, cohort }: Place) => JSON.stringify([target, cohort])
const unique = <T>(rows: readonly T[], key: (row: T) => string) => [...new Map(rows.map(row => [key(row), row])).values()]

/** In one place, one receipt names one run. */
const clash = (a: Run, b: Run) => placeKey(a) === placeKey(b) && a.receipt === b.receipt && (a.check !== b.check || a.at !== b.at || a.ranMs !== b.ranMs)

/** Does a supplied run contradict this saved cover? A missing start time does not. */
const disputes = (run: Run, cover: Cover) => clash(run.ranMs === null ? { ...run, ranMs: cover.ranMs } : run, cover)

/** Does this run contradict a saved proof with the same receipt? The original one has no start time, but it was observed after its run started. */
const contradicts = (run: Run & { ranMs: number }, { original: { end, at, receipt, observedMs }, restored }: RepairHistory) =>
  (placeKey(run) === placeKey(end) && run.receipt === receipt && (run.at !== at || run.ranMs > observedMs)) || restored.some(({ covers }) => covers.some(c => clash(c, run)))

/** Does each saved proof fit its covers? It has one cover for the agreed place, at most one for each other place, and one revision for each target. */
function consistent(history: RepairHistory) {
  const { original: { end }, restored } = history
  const whole = restored.every(({ earned, covers }) => {
    const home = covers.find(c => c && placeKey(c) === placeKey(end))
    return home && home.receipt === earned.receipt && home.at === earned.at && home.observedMs === earned.observedMs &&
      Array.from(covers).every(c => c && c.check === end.check && [c.receipt, c.target, c.cohort].every(text) && count(c.at) && count(c.ranMs) && count(c.observedMs) && c.ranMs <= c.observedMs) &&
      new Set(covers.map(placeKey)).size === covers.length && new Set(covers.map(c => JSON.stringify([c.target, c.at]))).size === new Set(covers.map(c => c.target)).size
  })
  const all = restored.flatMap(({ covers }) => covers)
  return whole && all.every((c, i) => !contradicts(c, history) && all.slice(i + 1).every(later =>
    (c.target !== later.target || c.at <= later.at) && (placeKey(c) !== placeKey(later) || c.observedMs <= later.observedMs)))
}

function usable(history: RepairHistory) {
  const { original, failures, restored } = history
  const proofs = [original, ...restored.map(({ earned }) => earned)], own = stepKey(original)
  return proofs.every((p, i) => stepKey(p) === own && same(p.end, original.end) && count(p.at) && count(p.observedMs) && text(p.receipt) && (!i || (p.observedMs > proofs[i - 1].observedMs && p.at >= proofs[i - 1].at))) &&
    consistent(history) &&
    Array.from(failures).every(f => f && stepKey(f) === own && [f.source, f.receipt, f.target, f.cohort].every(text) && [f.at, f.failedMs].every(n => n === null || count(n)))
}

/** A receipt can arrive again, or with a fact that was unknown before. Two different values for one fact are unknown. */
function merged(failures: readonly Failure[]) {
  const id = (f: Failure) => JSON.stringify([f.source, f.receipt, placeKey(f)])
  return unique(failures, id).map(row => {
    const copies = failures.filter(f => id(f) === id(row))
    const only = (values: (number | null)[]) => { const known = new Set(values.filter(v => v !== null)); return known.size === 1 ? [...known][0] : null }
    return { ...row, at: only(copies.map(f => f.at)), failedMs: only(copies.map(f => f.failedMs)) }
  })
}

/** Every saved proof on this target. The original one has no start time, so a failure can be newer, but it never covers one. */
const provenOn = (target: string, { original, restored }: RepairHistory) => [{ ...original.end, at: original.at, ranMs: null, observedMs: original.observedMs }, ...restored.flatMap(({ covers }) => covers)]
  .filter(c => c.target === target)

/** A failure is covered if a check started after it and no supplied run contradicts that check, and new if it came after the check was observed. Between them nobody can tell. */
function judge({ at, failedMs, ...place }: Failure, history: RepairHistory, runs: readonly Run[]): 'new' | 'covered' | 'unclear' {
  if (at === null || failedMs === null) return 'unclear'
  const covers = provenOn(place.target, history), own = covers.filter(c => c.cohort === place.cohort)
  if (own.some(c => c.ranMs !== null && failedMs < c.ranMs && at <= c.at && !runs.some(r => disputes(r, c)))) return 'covered'
  // A revision never goes back, so a failure that no proof covers contradicts a proof on a higher one.
  if (covers.some(c => at < c.at)) return 'unclear'
  // One occurrence can break several places, so the last observation of any place counts.
  return [history.original, ...history.restored.flatMap(r => r.covers)].every(c => failedMs > c.observedMs) ? 'new' : 'unclear'
}

/**
 * Decide from all saved failures and proofs of one step, and the facts of now, if its repair is needed, running or finished.
 * The order in which reports arrived plays no part. It writes nothing. Call it in the transaction that adds a failure or a check,
 * after the host checked the reader's present right.
 */
export function repair(history: RepairHistory, set: PromiseSet, { evidence, elsewhere, runs }: CurrentChecks): Repair {
  if (!usable(history)) return { state: 'unknown' }
  const { original, restored, reserved } = history, last = restored.at(-1)?.earned ?? original, { scope, ref, generation, outcome, version, workKey, end } = last
  const step = { scope, ref, generation, outcome, version, workKey }, own = stepKey(step), home = placeKey(end)
  if (checkEarned(last, set, []).state === 'ended') return { state: 'ended' }

  const failures = merged(history.failures), judged = failures.map(row => ({ row, verdict: judge(row, history, runs) })).filter(({ verdict }) => verdict !== 'covered')
  // The agreed place is always proven again, because the new proof is about it.
  const places = unique<Place>([end, ...judged.map(({ row }) => row)], placeKey).map(({ target, cohort }) => ({ target, cohort }))
  // Each other place becomes a step with the same agreement, so `acceptance` applies its own rules to all of them together.
  const name = (place: Place) => placeKey(place) === home ? outcome : JSON.stringify([outcome, placeKey(place)])
  const others = places.slice(1), agreed = set.agreements.find(row => stepKey(row) === own)
  const { steps } = acceptance(step, { ...set, steps: [...set.steps, ...others.map(place => ({ ...step, outcome: name(place), status: 'active' as const }))],
    agreements: [...set.agreements, ...others.flatMap(place => agreed ? [{ ...agreed, outcome: name(place), end: { ...end, ...place } }] : [])] },
  [...evidence, ...elsewhere.map(({ target, cohort, observedMs, facts }) => ({ ...step, outcome: name({ target, cohort }), observedMs, facts }))])
  const base = steps.find(row => stepKey(row) === own)
  if (!base || !agreed || (base.met === null && ['link not settled', 'no agreed end'].includes(base.reason))) return { state: 'unknown' }
  if (!same(agreed.end, end) || last.observedMs < agreed.agreedMs) return { state: 'unknown' }

  const key = JSON.stringify(['regression', own, last.at, last.observedMs]), started = reserved.includes(key)
  if (!judged.length && !started) return { state: 'settled' }

  function proven(place: Place): { earned: Earned, cover: Cover } | undefined {
    const result = steps.find(row => row.outcome === name(place) && row.workKey === workKey)
    if (!result?.met || !result.earned) return
    const { earned } = result, { at, receipt, observedMs } = earned
    // Compare every run with this receipt here before one is used. A run on another revision is a contradiction and not noise.
    const claims = runs.filter(r => r.receipt === receipt && placeKey(r) === placeKey(place)), run = claims[0]
    if (!run || run.check !== end.check || run.at !== at || !count(run.ranMs) || run.ranMs > observedMs || claims.some(r => clash(r, run))) return
    const { ranMs } = run
    if (contradicts({ ...run, ranMs }, history) || provenOn(place.target, history).some(c => c.at > at || (c.cohort === place.cohort && c.observedMs > observedMs)) || (placeKey(place) === home && observedMs <= last.observedMs)) return
    const passed = failures.filter(f => f.target === place.target).every(f => (f.at === null || f.at <= at) &&
      (f.cohort !== place.cohort || (f.at !== null && f.failedMs !== null && f.failedMs < ranMs)))
    return passed ? { earned, cover: { ...run, ranMs, observedMs } } : undefined
  }
  const proofs = places.map(place => ({ place, proof: proven(place) })), found = proofs.flatMap(({ proof }) => proof ?? [])
  if (found.length === places.length) return { state: 'restored', key, earned: found[0].earned, covers: found.map(({ cover }) => cover) }
  const waiting = proofs.filter(({ proof }) => !proof).map(({ place }): Waiting => ({ ...place,
    why: failures.some(f => placeKey(f) === placeKey(place) && (f.at === null || f.failedMs === null)) ? 'unknown failure' : 'no fresh proof' }))
  const confirmed = judged.some(({ verdict }) => verdict === 'new')
  return started || confirmed ? { state: 'open', key, start: !started, confirmed, waiting } : { state: 'unresolved', waiting }
}
