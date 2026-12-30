import { windowStart, type Period } from './plan.ts'
import { dueWindow, type Source } from './windows.ts'

const HOUR = 3_600_000, lengths: Record<Period, number> = { hourly: HOUR, daily: 24 * HOUR, weekly: 7 * 24 * HOUR }
const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0

/**
 * What was promised: one complete check of all `sources` in every UTC window since `firstUtcMs`, saved within `withinMs` after the window starts.
 * Save it once and never change it. To change a check, set `untilMs` to a later window and save a new check under another name.
 */
export type CheckPromise = { period: Period, firstUtcMs: number, untilMs?: number, withinMs: number, sources: readonly string[] }
/** One saved run. It has names and counts, and no item of a source. `gap` names each source that was not completely read in this run. */
export type Receipt = {
  project: string, check: string, windowUtcMs: number, run: string, by: string, savedMs: number
  result: 'changed' | 'unchanged' | 'incomplete' | 'failed', gap?: string[], found?: number, evidence?: string
}
/** One check in the journal of the host. `looks` has the last look of each independent login. */
export type SavedCheck = CheckPromise & { runs: Receipt[], looks: Map<string, number>, clockMs: number }
/** The checks of one project by name. */
export type AuditState = { checks: Map<string, SavedCheck> }

type Now = {
  ms: number, access: 'write' | 'read' | 'denied'
  /** The authenticated login and its present grant. */
  caller: string, grant: string
  /** True only if this login goes on when the coordinating session and the runner of the check stop. */
  independent: boolean
}
/** The journal of one project. Read the right under the lock and before any record. Save all changes together, and roll back on a throw. */
export interface AuditStore { transact<T>(project: string, decide: (state: AuditState, now: Now) => T): T }

/** One source as it was read for this run. `readMs` is the time of its facts on the clock of the host, also if they come from a cache. */
export type Reading = Source & { project: string, readMs: number }

type Stop = { kind: 'denied' | 'unknown check' | 'invalid' | 'clock moved back' }
/** The receipt of a run, or why nothing was saved. */
export type Ran = Stop | { kind: 'not due' | 'late' } | { kind: 'saved' | 'already saved', receipt: Receipt }
/** One window after its deadline. Its `key` and its position never change, so a consumer can count each window once. */
export type CheckedWindow = {
  key: string, position: number, windowUtcMs: number
  /** `unmonitored` means that the run found nothing new, and no independent login looked yet. */
  result: Receipt['result'] | 'missed' | 'unmonitored'
  watched: boolean, runs: Receipt[]
}
/** One page of windows. `monitored` is about the latest window that is over, and `more` says that another page exists. */
export type Audit = Stop | { kind: 'audit', monitored: boolean, windows: CheckedWindow[], more: boolean }

function usable({ period, firstUtcMs, untilMs = firstUtcMs, withinMs, sources }: CheckPromise) {
  return [firstUtcMs, untilMs].every(ms => count(ms) && windowStart(period, ms) === ms) &&
    count(withinMs) && withinMs > 0 && withinMs <= lengths[period] && sources.length > 0 && sources.every(text) && new Set(sources).size === sources.length
}

function enter<T>(store: AuditStore, project: string, check: string, rights: readonly Now['access'][], step: (saved: SavedCheck, now: Now) => T): T | Stop {
  return store.transact<T | Stop>(project, (state, now) => {
    if (!rights.includes(now.access)) return { kind: 'denied' }
    const saved = state.checks.get(check)
    if (!saved) return { kind: 'unknown check' }
    if (!usable(saved) || !count(now.ms) || ![now.caller, now.grant].every(text)) return { kind: 'invalid' }
    // A window that was once past its deadline must never open again.
    if (now.ms < saved.clockMs) return { kind: 'clock moved back' }
    saved.clockMs = now.ms
    // The caller gets a copy and never a part of the journal.
    return structuredClone(step(saved, now))
  })
}

const complete = ({ result }: Receipt) => result === 'changed' || result === 'unchanged'

/** The window that a run may still fill now, or why there is none. */
function current({ period, firstUtcMs, untilMs = Infinity, withinMs }: CheckPromise, ms: number): number | 'not due' | 'late' {
  const start = windowStart(period, ms)
  if (start < firstUtcMs || start >= untilMs) return 'not due'
  return ms < start + withinMs ? start : 'late'
}

/**
 * Run a check for the window of now. The right is checked before `read` and again with the save. Whoever calls it later under the same `run` gets the first receipt.
 * A run that is late saves nothing. The next one still finds what changed, because it is compared with the last complete run.
 * @param run - The name of this try. A retry after a failed or incomplete run needs a new one.
 * @param read - Reads the named sources. A throw is saved as a failed run, without its message.
 */
export async function runCheck({ project, check, run }: { project: string, check: string, run: string }, store: AuditStore, read: (sources: readonly string[]) => Promise<readonly Reading[]>): Promise<Ran> {
  if (!text(run)) return { kind: 'invalid' }
  function look(saved: SavedCheck, now: Now): { kind: 'already saved', receipt: Receipt } | { kind: 'not due' | 'late' } | { kind: 'open', windowUtcMs: number } {
    const known = saved.runs.find(item => item.run === run)
    if (known) return { kind: 'already saved', receipt: known }
    const windowUtcMs = current(saved, now.ms)
    if (typeof windowUtcMs === 'string') return { kind: windowUtcMs }
    const done = saved.runs.find(item => item.windowUtcMs === windowUtcMs && complete(item))
    return done ? { kind: 'already saved', receipt: done } : { kind: 'open', windowUtcMs }
  }
  type Start = { kind: 'open', windowUtcMs: number, sources: string[], startMs: number, caller: string, grant: string }
  const first = enter<Start | Ran>(store, project, check, ['write'], (saved, now) => {
    const found = look(saved, now)
    return found.kind === 'open' ? { ...found, sources: [...saved.sources], startMs: now.ms, caller: now.caller, grant: now.grant } : found
  })
  if (first.kind !== 'open') return first
  const { windowUtcMs, sources, startMs, caller, grant } = first
  let readings: readonly Reading[] | undefined
  try { readings = await read(sources) } catch { /* The error can have private text. */ }

  return enter<Ran>(store, project, check, ['write'], (saved, now) => {
    if (now.caller !== caller || now.grant !== grant) return { kind: 'denied' }
    const found = look(saved, now)
    if (found.kind !== 'open') return found
    if (found.windowUtcMs !== windowUtcMs) return { kind: 'late' }
    const save = (more: Pick<Receipt, 'result' | 'gap' | 'found' | 'evidence'>): Ran => {
      const receipt: Receipt = { project, check, windowUtcMs, run, by: caller, savedMs: now.ms, ...more }
      saved.runs.push(receipt)
      return { kind: 'saved', receipt }
    }
    if (!Array.isArray(readings)) return save({ result: 'failed' })
    const facts = sources.map((name): Source => {
      const [own, other] = readings.filter(reading => reading?.name === name)
      const fresh = own && !other && own.project === project && own.readMs >= startMs && own.readMs <= now.ms
      return { name, items: fresh && Array.isArray(own.items) && own.items.every(Boolean) ? own.items : null }
    })
    const last = saved.runs.findLast(item => item.evidence !== undefined), { period } = saved
    const due = dueWindow({ enabled: true, period, nowMs: now.ms, sources: facts, ignoreBy: new Set(), ...(last && { checkpoint: { windowUtcMs: last.windowUtcMs, evidence: last.evidence! } }) })
    const items = new Set(facts.flatMap(({ name, items }) => (items ?? []).map(({ id }) => JSON.stringify([name, id])))).size
    if (due === 'unchanged') return save({ result: due, found: items })
    if (typeof due === 'string') return save({ result: 'failed' })
    return due.gap ? save({ result: 'incomplete', gap: due.gap }) : save({ result: 'changed', found: items, evidence: due.evidence })
  })
}

/**
 * Show every window whose deadline is over, in order, with the runs that were saved for it. It starts nothing. A later good run never changes an earlier window.
 * The look of an independent login is saved in the same step. It counts for the windows that this login did not run itself.
 * @param after - The position of the last window that the caller has.
 */
export function auditChecks({ project, check, after = 0, limit = 100 }: { project: string, check: string, after?: number, limit?: number }, store: AuditStore): Audit {
  if (!count(after) || !count(limit) || limit < 1 || limit > 1000) return { kind: 'invalid' }
  return enter<Audit>(store, project, check, ['read', 'write'], (saved, now) => {
    const { period, firstUtcMs, untilMs = Infinity, withinMs, runs, looks } = saved, length = lengths[period]
    if (now.independent === true) looks.set(now.caller, now.ms)
    const closed = Math.max(0, Math.min(Math.floor((now.ms - withinMs - firstUtcMs) / length) + 1, (untilMs - firstUtcMs) / length))
    const windows: CheckedWindow[] = []
    function row(position: number): CheckedWindow {
      const windowUtcMs = firstUtcMs + (position - 1) * length, own = runs.filter(item => item.windowUtcMs === windowUtcMs)
      const watched = [...looks].some(([login, ms]) => ms >= windowUtcMs + withinMs && !own.some(({ by }) => by === login))
      // Nothing is saved after a complete run, so the last run decides.
      const last = own.at(-1), quiet = last && complete(last) && (last.result === 'unchanged' || last.found === 0)
      return { key: JSON.stringify([project, check, windowUtcMs]), position, windowUtcMs, result: !last ? 'missed' : quiet && !watched ? 'unmonitored' : last.result, watched, runs: own }
    }
    for (let position = after + 1; position <= closed && windows.length < limit; position++) windows.push(row(position))
    return { kind: 'audit', monitored: closed ? row(closed).watched : looks.size > 0, windows, more: after + windows.length < closed }
  })
}
