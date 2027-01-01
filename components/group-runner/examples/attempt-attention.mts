import type { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { inspectAdmission } from '../src/attempt.ts'
import { recoverAttempt, type Recovery } from '../src/recovery.ts'
import type { Saved } from '../src/session.ts'
import { sessionStore } from '../src/store.ts'

type Read = Parameters<typeof inspectAdmission>
/** One attempt that the caller already knows. `history` names the unbroken records in which it was admitted. */
export type Known = { project: string, history: string, intent: Read[0], binding: Read[2] }

/**
 * Reads of the current owner, and read-only connections to its two saved records. They may share one file.
 * From `lookup` and `refusal`, undefined means that the owner was asked and knows of nothing. An owner that could not be asked must throw.
 */
export type Host = Pick<Recovery, 'lookup'> & Pick<Required<Recovery>, 'refusal'> & {
  reservations: DatabaseSync, sessions: DatabaseSync
  /** What this viewer may see of this attempt in this project. */
  access(project: string, ...attempt: Parameters<Recovery['access']>): ReturnType<Recovery['access']>
  /**
   * The name of the project's current records. It changes after a restore, a replacement or a loss. Return undefined if the owner cannot
   * vouch for them. The files alone cannot show that something is missing.
   */
  history(project: string): string | undefined
}

const confirmed = { Queued: 'Queued, not started', Started: 'Started', Terminal: 'Ended', ProvenNonStart: 'Did not start' } as const
/** No text has an age, because no record says since when an attempt waits. */
export type Status = typeof confirmed[keyof typeof confirmed] | 'Admitted, no confirmed start' | 'Opening saved, not confirmed' | 'Start not resolved'

// Progress may move on during a read. Any other change makes the two reads disagree.
const identity = (saved: Saved | undefined) => saved && [saved.binding, saved.handle, saved.session, saved.turns, saved.retired]

/**
 * Show what is known about the start of one attempt. It starts, retries, cancels and saves nothing.
 * 'Start not resolved' covers missing, changing and contradictory records alike. It never claims a conflict or a stalled worker.
 * @param show - Runs right after the last check. A change after that check shows only in the next read.
 * @returns 'withheld' without access. Then nothing is shown, not even that records are missing.
 */
export async function showAttempt(known: Known, host: Host, show: (status: Status) => undefined) {
  const { project, history, intent, binding } = structuredClone(known), { attempt } = binding
  const access = () => {
    try { return ['status', 'result'].includes(host.access(project, attempt, intent.coordinated?.generation)!) ? 'status' as const : undefined }
    catch { return undefined }
  }
  if (!access()) return 'withheld'
  let status: Status = 'Start not resolved'
  try {
    const { reservations } = host, sessions = sessionStore(host.sessions, 'observe')
    // Ask for the history last, so that it also covers the two reads before it.
    const read = () => {
      const admitted = inspectAdmission(intent, reservations, binding) === 'admitted', saved = sessions.transact(attempt, saved => ({ result: identity(saved) }))
      // Without a name there is nothing to compare, even if the owner cannot name its records either.
      return admitted && history?.trim() && host.history(project) === history ? { saved } : undefined
    }
    // Recovery answers 'uncertain' for an owner that knows nothing and for a wrong, failed or unasked one. Only the first is no contradiction.
    let silent = false
    async function ask<T>(reply: Promise<T>) { const answer = await reply; silent = answer === undefined; return answer }
    const before = read()
    if (before) {
      const recovered = await recoverAttempt(intent.key, 0, {
        reservations, sessions, access, lookup: (...request) => ask(host.lookup(...request)), refusal: id => ask(host.refusal(id)),
        async cancel() { throw Error('A reader cannot cancel') },
      })
      if (isDeepStrictEqual(read(), before)) {
        if (recovered !== 'uncertain') status = confirmed[recovered.disposition]
        else if (silent && !before.saved) status = 'Admitted, no confirmed start'
        // A saved session ID without an answer from its owner says neither that it started nor that it waits.
        else if (silent && before.saved?.[2] === undefined) status = 'Opening saved, not confirmed'
      }
    }
  } catch { /* An unreadable record resolves nothing. */ }
  if (!access()) return 'withheld'
  show(status)
  return 'shown'
}
