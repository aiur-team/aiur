type Mode = 'normal' | 'finish' | 'stop'
type Facts = {
  target: string, revision: string, window: number | null, complete: boolean
  places: readonly string[], conflicts: number, baseIncident: boolean, progress: boolean
}

/** Rolling counts from Analytics plus current PR and reservation keys on the same target.
 * Only a fresh verified landing, repair or narrowed diagnosis in this interval counts as progress.
 * A pending diagnosis can defer escalation to its approved absolute deadline in milliseconds. */
export type IntakeSample = Facts & {
  atMs: number, sampleMs: number, horizonMs: number, arrivals: number, landed: number
  oldestActionableMs: number, diagnosisUntilMs?: number
}

const defaults = {
  conflictRatio: .45, calmRatio: .2, severeActiveRatio: 2.65, severeConflictRatio: 1.05,
  minimumStallMs: 2 * 60 * 60_000, landingIntervals: 6,
}

/** Last target reading. A gap breaks streaks and preserves the prior mode.
 * Window zero means no spare capacity. Null means unknown. Neither grants a start. */
export type IntakeState = {
  target: string, revision: string, atMs: number, sampleMs: number, horizonMs: number
  window: number | null, count: number, conflicts: number, mode: Mode, reasons: string[]
  gap: boolean, behind: boolean, calm: boolean, severeSinceMs: number | null
}

type Summary = Facts & {
  previous: Mode, calmSamples: number, stalled: boolean, overdue: boolean, arrivalsAheadTwice: boolean
}

/** @internal The ticket preview also accepts an existing verified summary. */
export type Intake = Summary | IntakeState

const natural = (n: number) => Number.isSafeInteger(n) && n >= 0
const named = (id: string) => typeof id === 'string' && id.isWellFormed() && id.trim().length > 0
const halfFull = (count: number, w: number | null) => w !== null && count >= Math.ceil(w / 2)

function occupancy(s: Facts) {
  if (!Array.isArray(s.places)) return { count: 0, complete: false }
  const keys = new Set(s.places)
  return { count: keys.size, complete: s.complete === true && [...keys].every(named) }
}

function validLimits(limits: typeof defaults) {
  const { conflictRatio, calmRatio, severeActiveRatio, severeConflictRatio, minimumStallMs, landingIntervals } = limits
  return [conflictRatio, calmRatio, severeActiveRatio, severeConflictRatio].every(Number.isFinite) &&
    calmRatio >= 0 && calmRatio <= conflictRatio && conflictRatio <= severeConflictRatio &&
    severeActiveRatio >= 1 && natural(minimumStallMs) && minimumStallMs > 0 &&
    natural(landingIntervals) && landingIntervals > 0
}

type Pressure = { mode: Mode, reasons: string[], gap: boolean, severe: boolean, calm: boolean }
type Reading = Summary & { count: number, behind: boolean, diagnosing: boolean }

function pressure(s: Reading, limits = defaults): Pressure {
  const { previous, window: w, conflicts, count, behind, diagnosing } = s
  if (!s.complete || !named(s.revision) || !named(s.target) || w === null || !natural(w) || !w ||
      !natural(conflicts) || conflicts > count ||
      !natural(s.calmSamples) || ![s.baseIncident, s.progress, s.overdue, s.stalled, s.arrivalsAheadTwice]
        .every(flag => typeof flag === 'boolean')) {
    const reason = s.complete && w === 0 ? 'no fresh capacity' : 'incomplete history'
    return { mode: previous, reasons: [reason], gap: true, severe: false, calm: false }
  }
  const severe = count > Math.ceil(limits.severeActiveRatio * w) ||
    conflicts > Math.ceil(limits.severeConflictRatio * w)
  if (severe && !s.progress && (previous === 'stop' || (s.stalled && !diagnosing))) {
    return { mode: 'stop', reasons: ['severe pressure without progress'], gap: false, severe, calm: false }
  }
  const reasons = []
  if (count > w) reasons.push('above window')
  if (conflicts > Math.ceil(limits.conflictRatio * w)) reasons.push('conflicts')
  if (s.baseIncident) reasons.push('base incident')
  if (s.overdue) reasons.push('overdue action')
  if (s.arrivalsAheadTwice && halfFull(count, w)) reasons.push('arrivals ahead')
  if (severe && s.stalled && diagnosing) reasons.push('diagnosis pending')
  const calm = !reasons.length && !behind && conflicts <= Math.ceil(limits.calmRatio * w)
  if (previous === 'stop' || (previous === 'finish' && (!calm || s.calmSamples < 2))) {
    reasons.push('recovery pending')
  }
  return { mode: reasons.length ? 'finish' : 'normal', reasons, gap: false, severe, calm }
}

/** @internal Project the target advice without adding pressure history to a ticket. */
export function advice(s: Intake) {
  const { target, revision } = s
  const { mode, reasons } = 'previous' in s
    ? pressure({ ...s, ...occupancy(s), behind: false, diagnosing: false }) : s
  return { target, revision, mode, reasons: [...reasons] }
}

/**
 * Advance one target's advisory history without claiming places or changing a ticket.
 * @param previous - Last result for this project, repository and branch. Start with undefined.
 * Mixing targets throws. Duplicates and late readings return the previous result unchanged.
 * @param sample - Use the scheduled boundary in milliseconds for atMs, independent of timer jitter.
 * Require complete evidence through that boundary. Skip a missed interval or flag it incomplete.
 * Reject future boundaries at the source. Use the current settings revision, independent of ticket revisions.
 * Give a PR and its reservation the same key. Supply complete facts only from a current source.
 * @param thresholds - Ratios of the measured window. Defaults are 45% for conflicts, 20% for calm,
 * 265% active or 105% conflicting for severe, stalled for at least two hours and six landing intervals.
 * Change the settings revision with any threshold change.
 * @returns The next checkpoint and reasons. Pass it directly to decide as evidence.intake.
 */
export function sampleIntake(previous: IntakeState | undefined, sample: IntakeSample,
    thresholds: Partial<typeof defaults> = {}): IntakeState {
  const { target, revision, sampleMs, horizonMs, window, conflicts, diagnosisUntilMs } = sample
  if (previous && previous.target !== target) throw new RangeError('History belongs to another intake target')
  if (previous && sample.atMs <= previous.atMs) return previous
  const limits = { ...defaults, ...thresholds }
  const atMs = natural(sample.atMs) ? sample.atMs : previous?.atMs ?? 0
  const places = occupancy(sample)
  const complete = places.complete && validLimits(limits) &&
    [sample.atMs, sampleMs, horizonMs, sample.arrivals, sample.landed, sample.oldestActionableMs].every(natural) &&
    sampleMs > 0 && horizonMs >= sampleMs && (diagnosisUntilMs === undefined || natural(diagnosisUntilMs))
  const prior = previous && !previous.gap && previous.revision === revision &&
    previous.sampleMs === sampleMs && previous.horizonMs === horizonMs && atMs - previous.atMs === sampleMs
    ? previous : undefined
  const { count } = places
  const behind = sample.arrivals > sample.landed && halfFull(count, window)
  // Compare with the last reading, even if both totals are still higher than at the start of the stall.
  const since = prior && prior.severeSinceMs !== null && !sample.progress &&
    count >= prior.count && conflicts >= prior.conflicts ? prior.severeSinceMs : atMs
  const stalled = !!window && atMs - since >= Math.max(limits.minimumStallMs,
    Math.ceil(limits.landingIntervals * horizonMs / window))
  const result = pressure({
    ...sample, count, complete, behind, previous: previous?.mode ?? 'normal', stalled,
    overdue: sample.oldestActionableMs > horizonMs, diagnosing: diagnosisUntilMs !== undefined && atMs < diagnosisUntilMs,
    calmSamples: prior?.calm ? 2 : 1, arrivalsAheadTwice: behind && prior?.behind === true,
  }, limits)
  return {
    target, revision, atMs, sampleMs, horizonMs, window, count, conflicts,
    mode: result.mode, reasons: result.reasons, gap: result.gap, calm: result.calm,
    behind: !result.gap && behind, severeSinceMs: result.severe ? since : null,
  }
}
