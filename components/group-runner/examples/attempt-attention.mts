import type { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { readCommitted } from '../src/admission.ts'
import { inspectAdmission } from '../src/attempt.ts'
import { encodeAdmission, validAttemptKey, validAdmission } from '../src/identity.ts'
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

/** What the owner says about all records of a project together. The files alone show none of it. */
export type View = {
  /**
   * Changes with every reservation and admission, with every removal, and with every change of what this viewer may see. It never
   * returns to an earlier value. An owner that cannot promise this returns no view.
   */
  state: string
  /** Whether the records go back to the first admission. After a known loss this stays false, also under a new history name. */
  fromStart: boolean
}
export type ListHost = Host & {
  /** Whether this viewer may see a list of this project at all. */
  list(project: string): boolean
  view(project: string): View | undefined
}

/** One attempt whose start nobody confirmed, as it was when this pass read it. No record says since when. */
export type Open = { attempt: string, coordinated?: Known['intent']['coordinated'], status: Status }
const gapTexts = ['the records cannot be read', 'the owner cannot vouch for the records', 'the records changed during this pass', 'the history was replaced',
  'earlier records are missing', 'a record is unreadable'] as const
export type Gap = typeof gapTexts[number]
/**
 * Where a pass goes on, as plain JSON for the next request or the next process. It holds record keys and attempts that this viewer may
 * not see, so it stays with the host. It is no journal. Without it, a new pass reads everything again.
 */
export type Mark = { project: string, history?: string, state?: string, last?: string, after?: string, open: Open[], gaps: Gap[] }
/** `complete` covers the whole pass. An empty list says only then that nothing waits. */
export type Page = { open: Open[], gaps: Gap[], complete: boolean }

/** The texts without an answer from the owner. A start that the owner confirmed as queued is not open. */
const openTexts: readonly Status[] = ['Admitted, no confirmed start', 'Opening saved, not confirmed', 'Start not resolved']
type Row = Record<'place' | 'key' | 'intent' | 'scope' | 'attempt' | 'binding', string | null>

/** Read the next records by primary key. A key travels as its bytes, because a damaged one is not the same text afterwards. */
function readRows(db: DatabaseSync, { last, after }: Mark, limit: number) {
  if (db.isTransaction) throw Error('Uncommitted view')
  return readCommitted(db, reader => {
    function all(sql: string, ...values: (string | number)[]) {
      const query = reader.prepare(sql)
      query.setReturnArrays(false)
      return query.all(...values) as Row[]
    }
    const end = last ?? all('SELECT hex(key) AS place FROM main.attempts ORDER BY key DESC LIMIT 1')[0]?.place ?? undefined
    // A record that this pass has already seen can only be missing if somebody removed it or brought back an older copy.
    const lost = [last, after].some(place => place !== undefined && !all('SELECT key FROM main.attempts WHERE key=CAST(unhex(?) AS TEXT)', place).length)
    const rows = end === undefined ? [] : all(`SELECT hex(key) AS place, key, intent, scope, attempt, binding FROM main.attempts
      WHERE key${after === undefined ? '>=' : '>'}CAST(unhex(?) AS TEXT) AND key<=CAST(unhex(?) AS TEXT) ORDER BY key LIMIT ?`, after ?? '', end, limit)
    return { rows, end, lost }
  })
}

/** The admission in a record, or undefined if the record does not hold exactly one. */
function decode({ key, intent, scope, attempt, binding }: Row): Omit<Known, 'project' | 'history'> | undefined {
  try {
    const [inputHash, revision, deadlineMs, limitRef] = JSON.parse(binding!), payload = { inputHash, revision, deadlineMs, limitRef }
    if (!validAttemptKey(key) || !intent?.trim() || !validAdmission(payload) || encodeAdmission(payload) !== binding) return
    const coordinated = scopeOf(scope)
    return { intent: { key: key!, intentDigest: intent, ...coordinated && { coordinated } }, binding: { attempt: attempt!, payload } }
  } catch { return }
}
function scopeOf(scope: string | null) {
  if (scope === null) return
  const fields = JSON.parse(scope), [work, generation, child] = fields
  if (fields.length !== 3 || ![work, generation, child].every(one => typeof one === 'string' && one.trim())) throw Error('Invalid scope')
  return { work, generation, child }
}

/** A damaged mark, or one of another project, would hide records. So it ends the request. */
function checkMark(mark: Mark, project: string) {
  const texts = [mark.history, mark.state, mark.last, mark.after].every(one => one === undefined || typeof one === 'string')
  if (mark.project !== project || !texts || ![mark.last, mark.after].every(place => /^(?:[0-9A-F]{2})*$/.test(place ?? '')) || (mark.after !== undefined && mark.last === undefined) || (mark.last !== undefined && mark.history === undefined) ||
      !Array.isArray(mark.open) || !mark.open.every(one => validAttemptKey(one?.attempt) && openTexts.includes(one.status)) ||
      !Array.isArray(mark.gaps) || !mark.gaps.every(gap => gapTexts.includes(gap))) throw Error('Not a mark of this project')
}

/**
 * Show the attempts of one project whose start nobody confirmed, a bounded number of records at a time. It saves nothing.
 * A pass ends at the last key that existed when it began. What comes in meanwhile makes it incomplete, and the next pass finds it.
 * @param limit - The records that one request reads. The owner of each is asked at most once. Open attempts of earlier requests keep
 * their text until the next pass, and only the access to them is checked again.
 * @param mark - From the previous request of this pass. Leave it out to begin.
 * @param show - Runs right after the last check.
 * @returns 'withheld' without access, whatever the records are like. Otherwise `next` if the pass is not finished.
 */
export async function showOpenAttempts({ project, limit = 200, mark }: { project: string, limit?: number, mark?: Mark }, host: ListHost, show: (page: Page) => undefined) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error('Invalid limit')
  const from: Mark = structuredClone(mark ?? { project, open: [], gaps: [] })
  checkMark(from, project)
  function ask<T>(question: () => T) { try { return question() } catch { return } }
  const listed = () => ask(() => host.list(project)) === true
  const visible = ({ attempt, coordinated }: Pick<Open, 'attempt' | 'coordinated'>) =>
    ['status', 'result'].includes(ask(() => host.access(project, attempt, coordinated?.generation))!)
  const name = () => { const now = ask(() => host.history(project)); return now?.trim() ? now : undefined }
  const view = () => { const now = ask(() => host.view(project)); return now?.state?.trim() ? now : undefined }
  if (!listed()) return 'withheld'

  const history = name()
  let next = from, now: Gap | undefined, done = false
  if (history === undefined) now = 'the owner cannot vouch for the records'
  else {
    if (from.history !== undefined && from.history !== history) {
      // The old references stay visible. Nobody can say any more what became of them, unless the new records hold them too.
      next = { project, open: from.open.map(one => ({ ...one, status: 'Start not resolved' })), gaps: [...from.gaps, 'the history was replaced'] }
    }
    if (next.history === undefined) next = { ...next, history, state: view()?.state }
    try {
      const { rows, end, lost } = readRows(host.reservations, next, limit), open = new Map(next.open.map(one => [one.attempt, one])), gaps = new Set(next.gaps)
      if (lost) gaps.add('the records changed during this pass')
      for (const row of rows) {
        // Nothing may start on a reservation alone.
        if (row.binding === null) continue
        const known = decode(row)
        if (!known) {
          // If the attempt can still be read, its own access decides whether this viewer hears of it.
          if (!validAttemptKey(row.attempt) || visible({ attempt: row.attempt!, coordinated: ask(() => scopeOf(row.scope)) })) gaps.add('a record is unreadable')
          continue
        }
        const { binding: { attempt }, intent: { coordinated } } = known
        await showAttempt({ project, history, ...known }, host, status => {
          open.delete(attempt)
          if (openTexts.includes(status)) open.set(attempt, { attempt, ...coordinated && { coordinated }, status })
        })
      }
      // Under another name these answers say nothing. The next request reads the same records again.
      if (name() !== history) now = 'the owner cannot vouch for the records'
      else {
        const after = rows.at(-1)?.place ?? undefined
        done = rows.length < limit || after === end
        next = { ...next, last: end, after: after ?? next.after, open: [...open.values()], gaps: [...gaps] }
      }
    } catch { now = 'the records cannot be read' }
  }

  const open = next.open.filter(visible)
  // Ask for the view after everything else, so that it also covers the access to each attempt.
  const seen = view(), gaps = new Set(next.gaps)
  if (next.state === undefined || !seen) now ??= 'the owner cannot vouch for the records'
  else if (seen.state !== next.state) gaps.add('the records changed during this pass')
  if (seen && seen.fromStart !== true) gaps.add('earlier records are missing')
  next = { ...next, gaps: [...gaps] }
  if (now) gaps.add(now)
  if (!listed()) return 'withheld'
  show({ open, gaps: [...gaps], complete: done && !gaps.size })
  return done ? {} : { next }
}
