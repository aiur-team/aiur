import type { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { acceptance, type AgreedEnd, type Evidence, type OutcomeStep, type PromiseSet } from '../src/acceptance.ts'

type Live = AgreedEnd & { kind: 'live' }
type Facts = Evidence['facts'] & { kind: 'live' }
/**
 * What one audience got from a target. Without `revision` the host promises that `at` is the revision of the whole target: it advances on every change, also
 * when a new deployment takes over. If a new deployment can start to count again, `at` is only its own count, and the host must supply `revision`.
 */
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
  /** With `revision` it must name the deployment that it was read from. Without the name it can be the switch of an earlier one. */
  exposure(target: string, cohort: string): (NonNullable<Facts['exposure']> & { deployment?: string }) | null
  history(target: string, cohort: string, fromMs: number, toMs: number): History | null
  /**
   * The target's revision at exactly this count of this deployment, as the owner of the target recorded it. Supply it if a deployment can count again.
   * Null means that the owner cannot say it, and then nothing is compared. Never work it out from names, times or an offset.
   */
  revision?(target: string, deployment: string, at: number): number | null
  /** Find or wait for the newest independent result. Null means that there is none. */
  check(end: Live): Promise<Run | null>
}

/** `at` is the revision of the target, and `count` the one that its deployment gave, if the host has `revision`. */
type State = Served & { count?: number }
/**
 * The check and the history around it, as they were read. Nobody changes a saved row.
 * Every row up to `after` was there before `observedMs`. `toMs` is the time of the save.
 */
type Observation = { after: number, observedMs: number, toMs: number, run: Run, history: (History & { states: readonly State[] }) | null }
/**
 * steady: one state for the whole time. changed: another state was seen. no check: nothing is saved.
 * unknown: a fact is missing. Without `seen` it is the history of the check, or two results have one start, so observe a new check.
 * After the clock ran back, an older result can also look new. Then only a check that starts while `observe` waits for it helps.
 * With `seen` a present fact or the later history is missing. If that history no longer exists, only a new check helps.
 */
export type Continuity = 'steady' | 'changed' | 'unknown' | 'no check'

const ask = <T,>(read: () => T | null) => { try { return read() } catch { return null } }
const keyOf = ({ scope, ref, generation, outcome, version, workKey }: OutcomeStep) =>
  JSON.stringify([scope, ref, generation, outcome, version, workKey])
const table = `CREATE TABLE IF NOT EXISTS observations
  (id INTEGER PRIMARY KEY, step TEXT NOT NULL, data TEXT NOT NULL) STRICT`

function agreed(step: OutcomeStep, set: PromiseSet) {
  const row = set.agreements.find(row => keyOf(row) === keyOf(step))
  return row?.end.kind === 'live' ? { end: row.end, agreedMs: row.agreedMs } : undefined
}

/** Compare the facts alone. The order of the changes and any other field of a reader mean nothing. Two missing facts are not equal. */
function facts({ deployment, at, build, changes, enabled }: Served) {
  if (!deployment || !build || !Number.isSafeInteger(at) || typeof enabled !== 'boolean' || !Array.isArray(changes)) throw Error('Incomplete state.')
  return JSON.stringify([deployment, at, build, [...new Set(changes)].sort(), enabled])
}

type Named = { deployment?: string, at: number, count?: number }
/** The same state at the revision of the target. It throws if its owner cannot say that revision. */
function placed<T extends Named>(owners: Owners, { target }: Live, state: T): T & { count?: number } {
  if (!owners.revision) return state
  const { deployment, at: count } = state, at = deployment && Number.isSafeInteger(count) ? owners.revision(target, deployment, count) : null
  if (at === null || !Number.isSafeInteger(at) || at < 0) throw Error('No revision.')
  return { ...state, at, count }
}
function past(owners: Owners, end: Live, fromMs: number, toMs: number) {
  const history = owners.history(end.target, end.cohort, fromMs, toMs)
  return history && { ...history, states: history.states.map(state => placed(owners, end, state)) }
}
/** What a saved or present answer says about this target. A broken one can have no list. */
const states = (history: Observation['history'], target: string) => history?.target === target && Array.isArray(history.states) ? history.states : []
/**
 * One revision of a target names one deployment, and with `revision` one count of it, which has no other revision. Two states that break this say nothing about order.
 * With `revision` the present one must not be below another one either. The owner went back then, and nobody knows which number is wrong.
 * So a later change can go on only with a revision of its own, and with `revision` only above every other one.
 */
function disputed(now: Named, known: readonly (Named | null)[]) {
  return known.some(row => {
    if (!row?.deployment || !now.deployment) return false
    const counted = row.count !== undefined && now.count !== undefined, here = row.deployment === now.deployment
    return row.at === now.at ? !here || (counted && row.count !== now.count) : counted && (row.at > now.at || (here && row.count === now.count))
  })
}

/**
 * The one state of this whole time. Equal first and last states prove nothing about the time between them.
 * It starts one millisecond early, because a history starts with only the last state of its first millisecond.
 */
function steady(read: () => History | null, { target, cohort }: Live, fromMs: number, toMs: number): Served | 'changed' | 'unknown' {
  return ask(() => {
    const history = read()
    if (!history || history.complete !== true || history.target !== target || history.cohort !== cohort ||
        !(history.fromMs < fromMs && fromMs <= toMs && toMs <= history.toMs) || !history.states.length) return 'unknown'
    return new Set(history.states.map(facts)).size === 1 ? history.states[0] : 'changed'
  }) ?? 'unknown'
}

/**
 * The observations that count, newest first. They all have the same start. A check that started later counts, even if an older one was saved after it.
 * The saved rows alone show if the clock ran back: a row has an earlier time than one that was saved before it. Such an earlier row never counts again,
 * and nothing before it. The present time cannot decide this, because it passes a wrong time some day.
 * An older result that is found later can still count wrongly if no row shows that the clock ran back. The same is true if that result was never
 * saved and started after the lost time or within the later wait. The rows cannot tell it from a new check.
 * One receipt names one run. If any other saved copy of this step says something else about the run, also about its start, nobody knows which one is right.
 * So a copy that no longer counts can still dispute this one. Only a new check with another receipt helps.
 */
function newest(db: DatabaseSync, step: OutcomeStep) {
  const all = db.prepare('SELECT id, data FROM observations WHERE step=? ORDER BY id').all(keyOf(step))
    .map(({ id, data }) => ({ id: Number(id), ...JSON.parse(String(data)) as Observation }))
  const last = all.findLastIndex((row, i) => all.slice(i + 1).some(later =>
    later.toMs < row.toMs || (row.id <= later.after && later.observedMs < row.toMs)))
  const gone = all.slice(0, last + 1), rest = all.slice(last + 1), passedMs = Math.max(...gone.map(({ toMs }) => toMs))
  const startedMs = Math.max(...rest.map(({ run }) => run.startedMs)), rows = rest.filter(({ run }) => run.startedMs === startedMs).reverse()
  // This check can be older than a row that is gone: it is in one itself, it was there before someone asked for it, or that row was not saved yet.
  const doubt = startedMs <= passedMs && (gone.some(({ run }) => run.receipt === rows[0].run.receipt) ||
    rows.every(({ after, observedMs }) => startedMs < observedMs || after < all[last].id))
  const disputed = all.some(({ run }) => run.receipt === rows[0].run.receipt && !isDeepStrictEqual(run, rows[0].run))
  return { rows, all, doubt: doubt || disputed }
}

/**
 * Wait for the check and save it with the history of the same time. This credits nothing. The wait has no limit here, so the host sets one.
 * The history is read while the file is locked, so give the connection a timeout.
 * `repair` accepts no run that started after its first reading was asked for. For a recovery wait for the run first, and then call this with it.
 * @returns none if there is no check, and failed if nobody could say or save it, or its times are impossible. An earlier row stays in both cases.
 */
export async function observe(step: OutcomeStep, set: PromiseSet, owners: Owners, db: DatabaseSync) {
  const end = agreed(step, set)?.end
  if (!end) return 'no agreed end'
  let locked = false
  try {
    db.exec(table)
    // First the rows, then the time. Another process can save while this one waits.
    const after = Number(db.prepare('SELECT coalesce(max(id), 0) AS id FROM observations').get()!.id)
    const observedMs = owners.nowMs(), run = await owners.check(end)
    if (!run) return 'none'
    // Under the lock the times grow with the rows, unless the clock runs back.
    db.exec('BEGIN IMMEDIATE')
    locked = true
    const toMs = owners.nowMs()
    // A start in the future would hide every later check.
    if (!(run.startedMs <= run.endedMs && run.endedMs <= toMs)) return 'failed'
    const history = ask(() => past(owners, end, run.startedMs - 1, toMs))
    db.prepare('INSERT INTO observations (step, data) VALUES (?, ?)')
      .run(keyOf(step), JSON.stringify({ after, observedMs, toMs, run, history } satisfies Observation))
    db.exec('COMMIT')
    return 'saved'
  } catch { return 'failed' } finally { if (locked && db.isTransaction) db.exec('ROLLBACK') }
}

/**
 * Compare the newest saved check with what the owners say now, and let `acceptance` decide. Call it in the closing transaction.
 * A change after the last history read is not seen.
 * @returns `seen` is history: what the session got at that time. Only `result` speaks about now. `evidence` can join other steps.
 * Never take the revision of a failure or a run for `repair` from `seen`, because it can be a disputed one. Only `use` in `evidence` has it.
 */
export function credit(step: OutcomeStep, set: PromiseSet, owners: Owners, db: DatabaseSync) {
  const agreement = agreed(step, set)
  if (!agreement) return { result: acceptance(step, set, []), evidence: [], continuity: 'no check' as Continuity, seen: null }
  const { end, agreedMs } = agreement
  db.exec(table)
  const startMs = owners.nowMs(), { rows, all, doubt } = newest(db, step)
  const before = ({ history, run, toMs }: Observation) => steady(() => history, end, run.startedMs, toMs)
  // The same run can be observed again while its history cannot be read. The earlier history still holds.
  const readable = rows.filter(row => before(row) !== 'unknown'), saved = readable[0] ?? rows[0]
  // Each later history covers the time of the earlier ones too. If it is steady, they must all show its state.
  const shown = readable.map(before).map(part => typeof part === 'string' ? part : facts(part))
  const agree = !doubt && rows.every(({ run }) => isDeepStrictEqual(run, saved.run)) && (shown[0] === 'changed' || new Set(shown).size < 2)
  let observedMs = saved?.observedMs ?? startMs
  const landing = ask(() => owners.landing(end.branch)), controller = ask(() => { const now = owners.controller(end.target); return now && placed(owners, end, now) })
  const exposure = ask(() => { const now = owners.exposure(end.target, end.cohort); return now && placed(owners, end, now) })
  const known = all.flatMap(({ history }) => states(history, end.target))
  let continuity: Continuity = 'no check', seen: (Run & { at: number }) | null = null
  if (saved) {
    const { run, toMs } = saved, during = agree ? before(saved) : 'unknown'
    // Read this last. It also shows a change that came after the reads above.
    const nowMs = owners.nowMs(), later = ask(() => past(owners, end, toMs - 1, nowMs)), since = steady(() => later, end, toMs, nowMs)
    known.push(...states(later, end.target))
    const now = ask(() => controller && exposure && facts({ ...controller, enabled: exposure.enabled })) ?? 'unknown'
    const parts = [...[during, since].map(part => typeof part === 'string' ? part : facts(part)), now]
    continuity = parts.includes('changed') ? 'changed' : parts.includes('unknown') ? 'unknown' : new Set(parts).size === 1 ? 'steady' : 'changed'
    // Keep the revision of the check. Never give it the present one.
    if (typeof during === 'object') {
      seen = { ...run, at: during.at }
      // Reading the same run again is no new proof. The first saved reading keeps its time, also if another one was asked for earlier.
      // A reading from before the agreement belongs to another assessment.
      observedMs = (readable.findLast(row => row.observedMs >= agreedMs) ?? saved).observedMs
    }
  }
  // A disputed revision is a missing fact for every reader that gave it, also for a switch that names no deployment.
  const now = [controller, exposure], usable = ![...now, ...known.filter(row => now.some(fact => fact && fact.at === row?.at))]
    .some(row => row && disputed(row, [controller, ...known]))
  const bare = <T extends Named>({ deployment: _, count: __, ...fact }: T) => fact
  let use: Facts['use'] = null
  if (seen && usable && continuity === 'steady') {
    const { startedMs, endedMs, ...checked } = seen
    use = checked
  }
  const evidence: Evidence[] = [{ ...step, observedMs,
    facts: { kind: 'live', landing, use,
      serving: usable && controller ? bare(controller) : null, exposure: usable && exposure ? bare(exposure) : null } }]
  return { result: acceptance(step, set, evidence), evidence, continuity, seen }
}
