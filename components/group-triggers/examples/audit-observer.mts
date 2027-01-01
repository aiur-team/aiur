// Look at every closed window of a check from its first one, a bounded number of pages at a time. The reader of the alerts starts after its own
// place, so it never gets a window again that somebody else read before. This pass does, and it keeps no place, starts nothing and sends nothing.
import { auditChecks, type Audit, type AuditStore, type CheckedWindow } from '../audit.ts'

/** Where a pass is. All windows through position `next` were read, and nobody independent looked yet at the ones in `manual`. */
export type Place = { project: string, check: string, next: number, manual: readonly number[] }
/**
 * The answer counts from the first window, also after a continued pass. `windows` has only the rows of this call, and their `result` can be bad news.
 * - `covered` · Each closed window has a saved look of an independent login. It says nothing about later windows.
 * - `manual` · All were read, but another independent login must look at the positions in `manual`.
 * - `incomplete` · It stopped for the reason in `why`. Windows after `next` were not handed out. Continue with this answer, or start again.
 * - `empty` · No deadline is over yet, so there was nothing to look at.
 */
export type Observed = Place & { windows: CheckedWindow[] } &
  ({ kind: 'covered' | 'manual' | 'empty' } | { kind: 'incomplete', why: 'page limit' | 'unavailable' | Exclude<Audit['kind'], 'audit'> })

/**
 * Call it from a host that goes on when the coordinating session and the runner stop. `auditChecks` saves the looks. A found or confirmed notice is no look.
 * Start again at any time: a repeated look changes nothing. Each pass from the start reads all closed windows again.
 * @param ask - Read at most `maxPages` pages with `limit` windows each.
 * @param earlier - Only the unchanged answer of an earlier pass. Never build it from the place of the alerts, because those windows had no look.
 */
export function observeChecks({ project, check, maxPages, limit = 100 }: { project: string, check: string, maxPages: number, limit?: number }, store: AuditStore, earlier?: Place): Observed {
  const windows: CheckedWindow[] = [], manual = [...earlier?.manual ?? []]
  let next = earlier?.next ?? 0
  const at = () => ({ project, check, next, manual, windows })
  if (!Number.isSafeInteger(maxPages) || maxPages < 1 || (earlier && (earlier.project !== project || earlier.check !== check))) return { kind: 'incomplete', why: 'invalid', ...at() }
  for (let page = 0; page < maxPages; page++) {
    let audit: Audit
    // The look may be saved although its answer is lost. The place stays, so the same page is read again.
    try { audit = auditChecks({ project, check, after: next, limit }, store) } catch { return { kind: 'incomplete', why: 'unavailable', ...at() } }
    if (audit.kind !== 'audit') return { kind: 'incomplete', why: audit.kind, ...at() }
    for (const window of audit.windows) {
      windows.push(window)
      next = window.position
      if (!window.watched) manual.push(next)
    }
    if (!audit.more) return { kind: !next ? 'empty' : manual.length ? 'manual' : 'covered', ...at() }
  }
  return { kind: 'incomplete', why: 'page limit', ...at() }
}
