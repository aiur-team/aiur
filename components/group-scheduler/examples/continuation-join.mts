// No imports here. A helper that only joins two answers then depends on nothing else, so no other landing can hold it.

/**
 * `continue` keeps the exact assignment until V1 moves again. `allowed` is the lead's part of that answer and never permission by
 * itself: the worker still has to ask with its local evidence. `reached` then names a change that the landed text uses, so that the
 * worker's own text decides. `fresh` ends the assignment: return the work and select again. `hold` decides nothing. `unconfirmed`
 * was never an assignment, so select from the current page. Each answer leaves the desk, the checkout and the way to return as they are.
 * It counts for the named operation and V1 commit only. If nothing landed, it never says that the checks are complete.
 */
export type Continuation = { op: string, tip?: string } & (
  | { decision: 'continue' | 'allowed', inputs: string[], reached?: string }
  | { decision: 'fresh' | 'hold' | 'unconfirmed', reason: string, uncovered?: string[] })

const named = (value: unknown) => typeof value === 'string' && value.trim() !== ''

/**
 * Join the project's answer with the worker's own for one operation at the newest V1 commit. Both sides use this.
 * Either one can end or hold the work. Only `allowed` from the project and `continue` from the worker let it go on.
 */
export function join(op: string, tip: string, project: Continuation | undefined, local: Continuation | undefined): Continuation {
  const hold = (reason: string): Continuation => ({ op, tip, decision: 'hold', reason })
  const sides = [['project', project], ['local', local]] as const
  const current = (answer?: Continuation) => answer?.op === op && answer.tip === tip
  // Incomplete records can agree on nothing at all.
  if (!named(op)) return hold('no operation')
  if (!named(tip)) return hold('no V1 commit')
  const ended = sides.find(([, answer]) => current(answer) && answer!.decision === 'fresh')
  if (ended) return ended[1]!
  for (const [side, answer] of sides) {
    // The desk alone can hold before anybody has read V1.
    if (answer?.op === op && answer.decision === 'hold' && !answer.tip) return { ...answer, tip }
    if (!current(answer)) return hold('no current ' + side + ' answer')
    if (answer!.decision === 'hold') return answer!
  }
  if (project!.decision !== 'allowed') return hold('the project answer is not the project part')
  return local!.decision === 'continue' ? local! : hold('the local answer has no local evidence')
}
