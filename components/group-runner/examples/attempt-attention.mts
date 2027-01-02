import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { readCommitted } from '../src/admission.ts'
import { inspectAdmission } from '../src/attempt.ts'
import { encodeAdmission, validAttemptKey, validAdmission } from '../src/identity.ts'
import { recoverAttempt, type Recovery } from '../src/recovery.ts'
import type { Saved, Store } from '../src/session.ts'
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
  return readAttempt(known, host, status => show(status))
}

/** `showAttempt`, which also says whether the start stays unresolved because a saved session could not be read. Whoever lists several attempts needs that. */
export async function readAttempt(known: Known, host: Host, show: (status: Status, unread: boolean) => undefined) {
  const { project, history, intent, binding } = structuredClone(known), { attempt } = binding
  const access = () => {
    try { return ['status', 'result'].includes(host.access(project, attempt, intent.coordinated?.generation)!) ? 'status' as const : undefined }
    catch { return undefined }
  }
  if (!access()) return 'withheld'
  let status: Status = 'Start not resolved'
  // `failed` is about the last read only, because Runner waits for a lock and then reads again. `unread` keeps what its recovery ended with.
  let failed = false, unread = false
  function saves<T>(read: () => T) { failed = true; const saved = read(); failed = false; return saved }
  try {
    const { reservations } = host, store = saves(() => sessionStore(host.sessions, 'observe'))
    const sessions: Store = { transact: (attempt, decide) => saves(() => store.transact(attempt, decide)) }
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
      unread = failed
      if (isDeepStrictEqual(read(), before)) {
        if (recovered !== 'uncertain') status = confirmed[recovered.disposition]
        else if (silent && !before.saved) status = 'Admitted, no confirmed start'
        // A saved session ID without an answer from its owner says neither that it started nor that it waits.
        else if (silent && before.saved?.[2] === undefined) status = 'Opening saved, not confirmed'
      }
    }
  } catch { /* An unreadable record resolves nothing. */ }
  if (!access()) return 'withheld'
  show(status, status === 'Start not resolved' && (unread || failed))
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
  /** The one viewer whom every answer of this host is about. */
  viewer: string
  /** Whether this viewer may see a list of this project at all. */
  list(project: string): boolean
  view(project: string): View | undefined
}

/** One attempt whose start nobody confirmed, as it was when its page was read. No record says since when. */
export type Open = { attempt: string, coordinated?: Known['intent']['coordinated'], status: Status }
export type Gap = 'the records cannot be read' | 'the owner cannot vouch for the records' | 'the records changed during this pass' | 'the history was replaced' |
  'earlier records are missing' | 'a record is unreadable' | 'an earlier page is missing'
/**
 * Where a pass goes on, as plain JSON for the next request or the next process. It names record keys that this viewer may not see, so it
 * stays with the host. It holds no attempts. The caller keeps those of the earlier pages.
 */
export type Mark = { project: string, viewer: string, pass: string, page?: string, history?: string, state?: string, last?: string, after?: string, gap?: true }
/** What one request found. It never holds more attempts than the limit of the request. */
export type Page = {
  /** One pass, this page, and the page before it in this pass. The first one follows none. All three are random. */
  pass: string, page: string, follows?: string, open: Open[], gaps: Gap[]
  /**
   * This request got no further, and its mark is the old one. Do not loop on it. The reason is only in the `gaps` of this page, because
   * `addPage` does not keep it. So a display has to show them too.
   */
  again: boolean
  /**
   * The pass has ended, and none of its pages had a gap. Only all pages of the pass together say what waits, so an empty last page
   * alone never means that nothing does. It also depends on the owner's `state`: a change that the owner does not notice is missing here.
   */
  complete: boolean
}
/** What the caller keeps of one pass, as plain JSON next to the mark. It grows with the open attempts. */
export type Kept = {
  pass: string, page?: string, follows?: string, gaps: Gap[], complete: boolean
  /** `earlier` says that an earlier page read it, so it can be settled by now. Before anybody acts on it, `findAttempt` and `showAttempt` say what is known now. They do not change this list. The next pass makes a new one. */
  open: (Open & { earlier?: true })[]
}

/** Name a new pass before the first request, so that no late page of another pass can take its place. Nothing is known yet, so it is not complete. */
export function beginPass(project: string, viewer: string): { mark: Mark, kept: Kept } {
  const pass = randomUUID()
  return { mark: { project, viewer, pass }, kept: { pass, open: [], gaps: [], complete: false } }
}

/**
 * Join a page to the earlier ones of its pass. It saves nothing. Keep the result of the pass before for as long as it is
 * needed. A result names no project and no viewer, so keep one for each.
 * Each page was checked for access only when it was delivered. So whoever shows kept attempts later has to ask for the access again,
 * and `showAttempt` does that.
 * @throws For a page of another pass. A late reply must not replace what a newer pass found.
 */
export function addPage(before: Kept, page: Page): Kept {
  if (before.pass !== page.pass) throw Error('A page of another pass')
  if (page.again) return { ...before, open: before.open.map(one => ({ ...one, earlier: true })) }
  const open = new Map<string, Kept['open'][number]>(), gaps = new Set([...before.gaps, ...page.gaps])
  // It follows the last page, or it answers for the same place once more. Anything else would hide what another page found.
  if (page.follows !== before.page && page.follows !== before.follows) gaps.add('an earlier page is missing')
  const replaced = page.gaps.includes('the history was replaced')
  // Nobody can say any more what became of an attempt in the old records.
  for (const one of before.open) open.set(one.attempt, { ...one, ...replaced && { status: 'Start not resolved' }, earlier: true })
  for (const one of page.open) open.set(one.attempt, one)
  return { pass: page.pass, page: page.page, follows: page.follows, open: [...open.values()], gaps: [...gaps], complete: page.complete && !gaps.size }
}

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

/**
 * What `showAttempt` needs to check one attempt again, from the current records. It holds more than a viewer may see, so it stays with the host.
 * Undefined means that the records do not show this admission. That settles nothing.
 */
export function findAttempt(project: string, attempt: string, host: Pick<Host, 'reservations' | 'history'>): Known | undefined {
  try {
    const db = host.reservations, history = host.history(project)
    if (!history?.trim() || db.isTransaction) return
    const known = readCommitted(db, reader => {
      const query = reader.prepare('SELECT key, intent, scope, attempt, binding FROM main.attempts WHERE attempt=?')
      query.setReturnArrays(false)
      const row = query.get(attempt) as Omit<Row, 'place'> | undefined
      return row && decode(row)
    })
    return known && { project, history, ...known }
  } catch { return }
}

/** The admission in a record, or undefined if the record does not hold exactly one. */
function decode({ key, intent, scope, attempt, binding }: Omit<Row, 'place'>): Omit<Known, 'project' | 'history'> | undefined {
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

/** A damaged mark, or one of another project or viewer, would hide records. So it ends the request. */
function checkMark({ project, viewer, pass, page, history, state, last, after, gap }: Mark, host: { project: string, viewer: string }) {
  const places = [last, after].every(place => place === undefined || (typeof place === 'string' && /^(?:[0-9A-F]{2})*$/.test(place)))
  const begun = [history, last, after, page].every(one => one !== undefined), fresh = [history, state, last, after, page].every(one => one === undefined)
  if (project !== host.project || viewer !== host.viewer || !places || !(begun || fresh) || ![history, state, page].every(one => one === undefined || typeof one === 'string') || typeof pass !== 'string' ||
      (gap !== undefined && gap !== true)) throw Error('Not a mark of this project and viewer')
}

/**
 * Show the attempts of one project whose start nobody confirmed, one page of records at a time. It saves nothing.
 * A saved session that cannot be read is a gap, and its attempt stays on the page as unresolved. The next records are read all the same.
 * Limit: reservations that become unreadable while one attempt is checked leave it unresolved without a gap.
 * A pass ends at the last key that existed when it began. What comes in meanwhile makes it incomplete, and the next pass finds it.
 * @param limit - The records that one request reads, so also the most attempts on its page. The owner of each is asked at most once.
 * @param mark - From `beginPass`, and then from the previous request of this pass.
 * @param show - Runs right after the last check. Give the page to `addPage`.
 * @returns 'withheld' without access, whatever the records are like. Otherwise `next` if the pass is not finished.
 */
export async function showOpenAttempts({ project, limit = 200, mark }: { project: string, limit?: number, mark: Mark }, host: ListHost, show: (page: Page) => undefined) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error('Invalid limit')
  const { viewer } = host
  if (!viewer?.trim()) throw Error('Invalid viewer')
  const from = structuredClone(mark)
  checkMark(from, { project, viewer })
  function ask<T>(question: () => T) { try { return question() } catch { return } }
  const listed = () => ask(() => host.list(project)) === true
  // Only undefined is a clear no, and a no is never mentioned. A failed or other answer may hide an open attempt.
  let unclear = false
  const access: Host['access'] = (...attempt) => {
    try {
      const answer = host.access(...attempt)
      if (answer === undefined || answer === 'status' || answer === 'result') return answer
    } catch { /* As unclear as another answer. */ }
    unclear = true
  }
  const visible = ({ attempt, coordinated }: Pick<Open, 'attempt' | 'coordinated'>) => access(project, attempt, coordinated?.generation) !== undefined
  // A host can keep its state private, so each call goes to the host itself.
  const one: Host = { reservations: host.reservations, sessions: host.sessions, access, history: project => host.history(project),
    lookup: (...request) => host.lookup(...request), refusal: attempt => host.refusal(attempt) }
  const name = () => { const now = ask(() => host.history(project)); return now?.trim() ? now : undefined }
  const view = () => { const now = ask(() => host.view(project)); return now?.state?.trim() ? now : undefined }
  if (!listed()) return 'withheld'

  const history = name(), gaps = new Set<Gap>(), page = randomUUID(), place = { pass: from.pass, page, ...from.page !== undefined && { follows: from.page } }
  /** Read one page, or return the reason why this request gets no further. */
  async function read(history: string) {
    // New records have to be read from their first key. The pass still goes on, because the caller keeps what the old ones showed.
    const replaced = from.history !== undefined && from.history !== history, here = replaced || from.history === undefined
      ? { project, viewer, pass: from.pass, history, state: view()?.state } : from
    const { rows, end, lost } = readRows(host.reservations, here, limit), found: Open[] = [], unreadable = new Set<string>()
    if (replaced) gaps.add('the history was replaced')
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
      await readAttempt({ project, history, ...known }, one, (status, unread) => {
        if (openTexts.includes(status)) found.push({ attempt, ...coordinated && { coordinated }, status })
        if (unread) unreadable.add(attempt)
      })
    }
    // Under another name these answers say nothing. The next request reads the same records again.
    if (name() !== history) return 'the owner cannot vouch for the records'
    const after = rows.at(-1)?.place ?? undefined, done = rows.length < limit || after === end, open = found.filter(visible)
    // Without its saved session, a confirmed start looks like an open one. Only an attempt on this page may say so.
    if (open.some(({ attempt }) => unreadable.has(attempt))) gaps.add('a record is unreadable')
    // Ask for the view after everything else, so that it also covers the access to each attempt.
    const seen = view()
    if (unclear || here.state === undefined || !seen) gaps.add('the owner cannot vouch for the records')
    else if (seen.state !== here.state) gaps.add('the records changed during this pass')
    if (seen && seen.fromStart !== true) gaps.add('earlier records are missing')
    const next: Mark = { ...here, page, last: end, after: after ?? here.after, ...gaps.size && { gap: true as const } }
    return { open, done, next }
  }
  const result = history === undefined ? 'the owner cannot vouch for the records' as const : await read(history).catch(() => 'the records cannot be read' as const)
  if (!listed()) return 'withheld'
  if (typeof result === 'string') {
    show({ ...place, open: [], gaps: [result], again: true, complete: false })
    return { next: from }
  }
  const { open, done, next } = result
  show({ ...place, open, gaps: [...gaps], again: false, complete: done && !next.gap })
  return done ? {} : { next }
}
