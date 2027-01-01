// Look at every closed window of a check from its first one, a bounded number of pages at a time. The reader of the alerts starts after its own
// place, so it never gets a window again that somebody else read before. This pass does, and it keeps no place, starts nothing and sends nothing.
import { auditChecks, type Audit, type AuditStore, type CheckedWindow } from '../audit.ts'

/** Where a pass is. All windows through position `next` were read, and nobody independent looked yet at the ones in `manual`. */
export type Place = { project: string, check: string, next: number, manual: readonly number[] }
/**
 * `from` is the position where this call began, and `windows` has only its rows. Their `result` can be bad news.
 * - `covered` · The call began at the first window, and each closed window has a saved look of an independent login.
 * - `continued` · The same for the windows after `from`. It does not claim that anybody looked at an earlier one. Only a call from the start can say that.
 * - `manual` · The end was reached, but `manual` names positions without a look. Another independent login must start again from the first window, because a
 *   continued pass reads only later ones and stays `manual`. Earlier windows are as in `continued`.
 * - `incomplete` · It stopped for the reason in `why`. Windows after `next` were not handed out. Continue with this answer, or start again.
 * - `empty` · No deadline is over yet, so there was nothing to look at.
 */
export type Observed = Place & { from: number, windows: CheckedWindow[] } &
  ({ kind: 'covered' | 'continued' | 'manual' | 'empty' } | { kind: 'incomplete', why: 'page limit' | 'unavailable' | Exclude<Audit['kind'], 'audit'> })

/**
 * Call it from a host that goes on when the coordinating session and the runner stop. `auditChecks` saves the looks. A found or confirmed notice is no look.
 * Start again at any time: a repeated look changes nothing. Each pass from the start reads all closed windows again.
 * @param ask - Read at most `maxPages` pages with `limit` windows each.
 * @param earlier - Only the unchanged answer of an earlier pass. Never build it from the place of the alerts, because those windows may have had no look.
 */
export function observeChecks({ project, check, maxPages, limit = 100 }: { project: string, check: string, maxPages: number, limit?: number }, store: AuditStore, earlier?: Place): Observed {
  // A place belongs to its own project and check. Any other one is refused and not carried over.
  const own = earlier?.project === project && earlier.check === check ? earlier : undefined
  const windows: CheckedWindow[] = [], manual = [...own?.manual ?? []], from = own?.next ?? 0
  let next = from
  const at = () => ({ project, check, from, next, manual, windows })
  if (!Number.isSafeInteger(maxPages) || maxPages < 1 || (earlier && !own)) return { kind: 'incomplete', why: 'invalid', ...at() }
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
    // The caller kept the earlier answer, so nothing in it can prove the looks before this call.
    if (!audit.more) return { kind: !next ? 'empty' : manual.length ? 'manual' : from ? 'continued' : 'covered', ...at() }
  }
  return { kind: 'incomplete', why: 'page limit', ...at() }
}
