import type { DatabaseSync } from 'node:sqlite'
import { acceptance, type AgreedEnd, type Evidence, type OutcomeStep, type PromiseSet } from '../src/acceptance.ts'

type Live = AgreedEnd & { kind: 'live' }
type Facts = Evidence['facts'] & { kind: 'live' }
/** What one audience got from a target. `at` is the controller's revision. A new deployment can start to count again. */
export type Served = { deployment: string, at: number, build: string, changes: readonly string[], enabled: boolean }
/** Every state between both times, including the one at the start. `complete` is true only if no page or source is missing. */
export type History = { target: string, cohort: string, fromMs: number, toMs: number, complete: boolean, states: readonly Served[] }
/** One finished check in an ordinary session. Its owner supplies every field, also the build that the session saw. */
export type Run = Omit<NonNullable<Facts['use']>, 'at'> & { startedMs: number, endedMs: number }

/** Local readers with one clock. Each gives null if it cannot answer, and may throw. None of them changes anything. */
export type Owners = {
  nowMs(): number
  landing(branch: string): Facts['landing']
  controller(target: string): (NonNullable<Facts['serving']> & { deployment: string }) | null
  exposure(target: string, cohort: string): Facts['exposure']
  history(target: string, cohort: string, fromMs: number, toMs: number): History | null
  /** Find or wait for the newest independent result. Null means that there is none. */
  check(end: Live): Promise<Run | null>
}

/** The check and the history around it, as they were read. Nobody changes a saved row. */
type Observation = { observedMs: number, toMs: number, run: Run, history: History | null }
/**
 * steady: one state for the whole time. changed: another state was seen. no check: nothing is saved.
 * unknown: a fact is missing. Without `seen` it is the history of the check, so observe again. With `seen` a present fact is missing.
 */
export type Continuity = 'steady' | 'changed' | 'unknown' | 'no check'

const ask = <T,>(read: () => T | null) => { try { return read() } catch { return null } }
const keyOf = ({ scope, ref, generation, outcome, version, workKey }: OutcomeStep) =>
  JSON.stringify([scope, ref, generation, outcome, version, workKey])
const table = `CREATE TABLE IF NOT EXISTS observations
  (id INTEGER PRIMARY KEY, step TEXT NOT NULL, started INTEGER NOT NULL, data TEXT NOT NULL) STRICT`

function agreed(step: OutcomeStep, set: PromiseSet) {
  const end = set.agreements.find(row => keyOf(row) === keyOf(step))?.end
  return end?.kind === 'live' ? end : undefined
}

/** Compare the facts alone. The order of the changes and any other field of a reader mean nothing. */
const facts = ({ deployment, at, build, changes, enabled }: Served) => JSON.stringify([deployment, at, build, [...changes].sort(), enabled])

/** The one state of this whole time. Equal first and last states prove nothing about the time between them. */
function steady(history: History | null, { target, cohort }: Live, fromMs: number, toMs: number): Served | 'changed' | 'unknown' {
  if (!history || history.complete !== true || history.target !== target || history.cohort !== cohort ||
      !(history.fromMs <= fromMs && fromMs <= toMs && toMs <= history.toMs) || !history.states.length) return 'unknown'
  const [first, ...rest] = history.states
  return rest.every(state => facts(state) === facts(first)) ? first : 'changed'
}

/**
 * Wait for the check and save it with the history of the same time. This credits nothing. The wait has no limit here, so the host sets one.
 * @returns none if there is no check, and failed if nobody could say or save it, or its times are impossible. An earlier row stays in both cases.
 */
export async function observe(step: OutcomeStep, set: PromiseSet, owners: Owners, db: DatabaseSync) {
  const end = agreed(step, set)
  if (!end) return 'no agreed end'
  try {
    const observedMs = owners.nowMs(), run = await owners.check(end)
    if (!run) return 'none'
    const toMs = owners.nowMs()
    // A start in the future would hide every later check.
    if (!(run.startedMs <= run.endedMs && run.endedMs <= toMs)) return 'failed'
    const history = ask(() => owners.history(end.target, end.cohort, run.startedMs, toMs))
    db.exec(table)
    db.prepare('INSERT INTO observations (step, started, data) VALUES (?, ?, ?)')
      .run(keyOf(step), run.startedMs, JSON.stringify({ observedMs, toMs, run, history } satisfies Observation))
    return 'saved'
  } catch { return 'failed' }
}

/**
 * Compare the newest saved check with what the owners say now, and let `acceptance` decide. Call it in the closing transaction.
 * A change after the last history read is not seen.
 * @returns `seen` is history: what the session got at that time. Only `result` speaks about now. `evidence` can join other steps.
 */
export function credit(step: OutcomeStep, set: PromiseSet, owners: Owners, db: DatabaseSync) {
  const end = agreed(step, set)
  if (!end) return { result: acceptance(step, set, []), evidence: [], continuity: 'no check' as Continuity, seen: null }
  db.exec(table)
  // A check that started later counts, even if an older one was saved after it.
  const row = db.prepare('SELECT data FROM observations WHERE step=? ORDER BY started DESC, id DESC').get(keyOf(step))
  const saved: Observation | undefined = row && JSON.parse(String(row.data)), startMs = owners.nowMs()
  const landing = ask(() => owners.landing(end.branch)), controller = ask(() => owners.controller(end.target))
  const exposure = ask(() => owners.exposure(end.target, end.cohort))

  const { deployment, ...serving } = controller ?? {}
  const now = controller && exposure && { ...controller, enabled: exposure.enabled }
  let continuity: Continuity = 'no check', seen: (Run & { at: number }) | null = null
  if (saved) {
    const { run, history, toMs } = saved
    const during = steady(history, end, run.startedMs, toMs)
    // Read this last. It also shows a change that came after the reads above.
    const nowMs = owners.nowMs(), since = steady(ask(() => owners.history(end.target, end.cohort, toMs, nowMs)), end, toMs, nowMs)
    const parts = [during, since, now ?? 'unknown'], states = parts.filter(part => typeof part === 'object').map(facts)
    continuity = parts.includes('changed') ? 'changed' : states.length < parts.length ? 'unknown' : new Set(states).size === 1 ? 'steady' : 'changed'
    // Keep the revision of the check. Never give it the present one.
    if (typeof during === 'object') seen = { ...run, at: during.at }
  }
  let use: Facts['use'] = null
  if (seen && continuity === 'steady') {
    const { startedMs: _, endedMs: __, ...checked } = seen
    use = checked
  }
  const evidence: Evidence[] = [{ ...step, observedMs: saved?.observedMs ?? startMs,
    facts: { kind: 'live', landing, serving: controller && serving as Facts['serving'], exposure, use } }]
  return { result: acceptance(step, set, evidence), evidence, continuity, seen }
}
