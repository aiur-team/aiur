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
/** Who looked at a window after its deadline, and when. It says nothing about who looks now. */
export type Look = { by: string, atMs: number }
/** One check in the journal of the host. `looks` has the first look of an independent login for each window start. */
export type SavedCheck = CheckPromise & { runs: Receipt[], looks: Map<number, Look>, clockMs: number }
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
  /** `unmonitored` means that the run found nothing new, and no independent login got this window yet. */
  result: Receipt['result'] | 'missed' | 'unmonitored'
  watched?: Look, runs: Receipt[]
}
/** One page of windows. `more` says that another page exists. */
export type Audit = Stop | { kind: 'audit', windows: CheckedWindow[], more: boolean }

function usable({ period, firstUtcMs, untilMs, withinMs, sources }: CheckPromise) {
  const start = (ms: number) => count(ms) && windowStart(period, ms) === ms
  return start(firstUtcMs) && (untilMs === undefined || (start(untilMs) && untilMs > firstUtcMs)) &&
    count(withinMs) && withinMs > 0 && withinMs <= lengths[period] && Array.isArray(sources) && sources.length > 0 && Array.from(sources).every(text) && new Set(sources).size === sources.length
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

/**
 * Run a check for one window. The right is checked before `read` and again with the save. A run that is late saves nothing.
 * The next one still finds what changed, because it is compared with the last complete run.
 * @param windowUtcMs - The window that this run is for: `windowStart` of the wakeup. Keep it for a retry. The answer is always about this window.
 * @param run - The name of this try. The same name always gives its own receipt again, also a failed one. A new name gets the complete receipt of the window, or a new try.
 * @param read - Reads the named sources. A throw is saved as a failed run, without its message.
 */
export async function runCheck({ project, check, windowUtcMs, run }: { project: string, check: string, windowUtcMs: number, run: string }, store: AuditStore, read: (sources: readonly string[]) => Promise<readonly Reading[]>): Promise<Ran> {
  if (!text(run)) return { kind: 'invalid' }
  /** The answer for this window without a read, if there is one. */
  function settled({ period, firstUtcMs, untilMs = Infinity, withinMs, runs }: SavedCheck, now: Now): Ran | undefined {
    if (windowStart(period, windowUtcMs) !== windowUtcMs) return { kind: 'invalid' }
    const own = runs.filter(item => item.windowUtcMs === windowUtcMs), receipt = own.find(item => item.run === run) ?? own.find(complete)
    if (receipt) return { kind: 'already saved', receipt }
    if (windowUtcMs < firstUtcMs || windowUtcMs >= untilMs || now.ms < windowUtcMs) return { kind: 'not due' }
    if (now.ms >= windowUtcMs + withinMs) return { kind: 'late' }
  }
  type Start = { kind: 'open', sources: readonly string[], startMs: number, caller: string, grant: string }
  const first = enter<Start | Ran>(store, project, check, ['write'], (saved, now) =>
    settled(saved, now) ?? { kind: 'open', sources: saved.sources, startMs: now.ms, caller: now.caller, grant: now.grant })
  if (first.kind !== 'open') return first
  const { startMs, caller, grant } = first
  let readings: readonly Reading[] | undefined
  try { readings = await read(first.sources) } catch { /* The error can have private text. */ }

  return enter<Ran>(store, project, check, ['write'], (saved, now) => {
    if (now.caller !== caller || now.grant !== grant) return { kind: 'denied' }
    const found = settled(saved, now)
    if (found) return found
    const save = (more: Pick<Receipt, 'result' | 'gap' | 'found' | 'evidence'>): Ran => {
      const receipt: Receipt = { project, check, windowUtcMs, run, by: caller, savedMs: now.ms, ...more }
      saved.runs.push(receipt)
      return { kind: 'saved', receipt }
    }
    if (!Array.isArray(readings)) return save({ result: 'failed' })
    // The saved promise says what is needed. The reader had only a copy of the names.
    const facts = saved.sources.map((name): Source => {
      const [own, other] = readings.filter(reading => reading?.name === name)
      const fresh = own && !other && own.project === project && count(own.readMs) && own.readMs >= startMs && own.readMs <= now.ms
      return { name, items: fresh && Array.isArray(own.items) && Array.from(own.items).every(Boolean) ? own.items : null }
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
 * The look of an independent login is saved in the same step, only for the windows that it gets here and did not run itself.
 * @param after - The position of the last window that the caller has.
 */
export function auditChecks({ project, check, after = 0, limit = 100 }: { project: string, check: string, after?: number, limit?: number }, store: AuditStore): Audit {
  if (!count(after) || !count(limit) || limit < 1 || limit > 1000) return { kind: 'invalid' }
  return enter<Audit>(store, project, check, ['read', 'write'], (saved, now) => {
    const { period, firstUtcMs, untilMs = Infinity, withinMs, runs, looks } = saved, length = lengths[period]
    const closed = Math.min(Math.floor((now.ms - withinMs - firstUtcMs) / length) + 1, (untilMs - firstUtcMs) / length)
    const windows: CheckedWindow[] = []
    function row(position: number): CheckedWindow {
      const windowUtcMs = firstUtcMs + (position - 1) * length, own = runs.filter(item => item.windowUtcMs === windowUtcMs)
      if (now.independent === true && !looks.has(windowUtcMs) && !own.some(({ by }) => by === now.caller)) looks.set(windowUtcMs, { by: now.caller, atMs: now.ms })
      const watched = looks.get(windowUtcMs)
      // Nothing is saved after a complete run, so the last run decides.
      const last = own.at(-1), quiet = last && complete(last) && (last.result === 'unchanged' || last.found === 0)
      return { key: JSON.stringify([project, check, windowUtcMs]), position, windowUtcMs, result: !last ? 'missed' : quiet && !watched ? 'unmonitored' : last.result, ...(watched && { watched }), runs: own }
    }
    for (let position = after + 1; position <= closed && windows.length < limit; position++) windows.push(row(position))
    return { kind: 'audit', windows, more: after + windows.length < closed }
  })
}
