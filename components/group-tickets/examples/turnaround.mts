import { isDeepStrictEqual } from 'node:util'

/** One claim of one ticket. Another attempt or a later claim is other work. */
export type Work = { scope: string, ref: string, generation: string, attempt: string, claimGeneration: string }
/** Milliseconds on the project's clock, saved by the owner of the fact when it happened. Null if nobody saved it. Never fill in a time. */
type Saved = number | null
const answers = { findings: true, failedCheck: true, landed: true, withdrawn: true, replaced: true, approved: false, passed: false }

/**
 * What the project saved about this ticket, read at one moment. Each list comes from its own owner and has every row.
 * Give null for a list that could not be read completely.
 */
export type Turnaround = {
  /** The newest time that this host saved or showed for the ticket. */
  lastMs: number
  /** The agreement at pickup, as lengths of the worker's own time. */
  pickup: { work: Work, savedMs: Saved, estimateMs: number | null, graceMs: number | null } | null
  /** A new estimate for the whole work since pickup. Without a reason it is only a progress report. Reuse an ID only for the same revision. */
  revisions: readonly { work: Work, id: string, savedMs: Saved, estimateMs: number | null, reason: string | null }[] | null
  /** Work that the project received for an exact head. Blocking means that the worker cannot go on before an answer. */
  submissions: readonly { work: Work, head: string, blocking: boolean, savedMs: Saved, receivedMs: Saved, acceptedMs: Saved }[] | null
  /**
   * What the project saved about a head. An approval or a passed check still waits for the landing.
   * Save `replaced` on the old head when a newer one was pushed without its own submission.
   */
  results: readonly { work: Work, head: string, kind: keyof typeof answers, savedMs: Saved }[] | null
  /**
   * One row per revision of a Request, with its own ID. Equal rows count once. Rows that differ give `unknown`.
   * An answer or a newer revision closes it.
   */
  requests: readonly { work: Work, id: string, blocking: boolean, createdMs: Saved, closed: boolean, closedMs?: Saved }[] | null
}

type Source = 'host' | Exclude<keyof Turnaround, 'lastMs'>
type Reason = 'unreadable' | 'work' | 'time' | 'clock' | 'order' | 'estimate'
type Unknown = { status: 'unknown', source: Source, reason: Reason }
type Row<K extends 'revisions' | 'submissions' | 'results' | 'requests'> = NonNullable<Turnaround[K]>[number]
/** Time that the worker waited for the project. A null end means that it still waits. */
export type Wait = { source: 'submission' | 'request', ref: string, startMs: number, endMs: number | null, endedBy?: string, receivedMs?: Saved, acceptedMs?: Saved }
type Period = { nowMs: number, fromMs: number }

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const time = (value: unknown): value is number => Number.isSafeInteger(value) && value as number >= 0
const length = (value: unknown, least: number): value is number => time(value) && value >= least
const parts = ['scope', 'ref', 'generation', 'attempt', 'claimGeneration'] as const
const named = (work: Work) => parts.every(part => text(work?.[part]))
const same = (a: Work, b: Work) => parts.every(part => a[part] === b[part])
const unknown = (source: Source, reason: Reason): Unknown => ({ status: 'unknown', source, reason })
const isUnknown = (value: object): value is Unknown => 'status' in value

/**
 * Read whether a worker is still within the agreed time. Time that the project kept the worker waiting does not count.
 * It changes, sends and starts nothing. `due` asks for a check and never says that the worker stopped.
 * @param work - The claim to read. Rows of other claims play no part.
 * @param nowMs - The project's clock in milliseconds.
 * @returns The counted time, each wait and the time it is due, or null while it waits. Without the needed evidence `unknown` names the source and the reason.
 */
export function readTurnaround(work: Work, record: Turnaround, nowMs: number) {
  if (!named(work)) throw new TypeError('Name the scope, ticket, generation, attempt and claim.')
  const { pickup, lastMs } = record
  if (!time(nowMs) || !time(lastMs) || nowMs < lastMs) return unknown('host', 'clock')
  if (!pickup) return unknown('pickup', 'unreadable')
  if (!named(pickup.work) || !same(pickup.work, work)) return unknown('pickup', 'work')
  const { savedMs: fromMs, estimateMs: agreedMs, graceMs } = pickup, wrong = timeFault(fromMs, { nowMs, fromMs: 0 })
  if (wrong) return unknown('pickup', wrong)
  if (!length(agreedMs, 1) || !length(graceMs, 0)) return unknown('pickup', 'estimate')

  const period = { nowMs, fromMs: fromMs! }
  const revisions = revisionsOf(own('revisions', record, work), period)
  if (isUnknown(revisions)) return revisions
  const reviews = reviewsOf(own('submissions', record, work), own('results', record, work), period)
  if (isUnknown(reviews)) return reviews
  const requests = requestsOf(own('requests', record, work), period)
  if (isUnknown(requests)) return requests

  const waits = [...reviews, ...requests].sort((a, b) => a.startMs - b.startMs)
  const estimateMs = revisions.at(-1)?.estimateMs ?? agreedMs
  const { countedMs, dueMs } = count(waits, period, estimateMs + graceMs)
  return { status: dueMs !== null && nowMs >= dueMs ? 'due' as const : 'within' as const, countedMs, dueMs, estimateMs, graceMs, revisions, waits }
}

/** This claim's rows. A row that names no claim could be one of them. */
function own<K extends 'revisions' | 'submissions' | 'results' | 'requests'>(source: K, record: Turnaround, work: Work): Row<K>[] | Unknown {
  const rows = record[source] as readonly Row<K>[] | null
  if (!rows) return unknown(source, 'unreadable')
  return rows.every(row => named(row?.work)) ? rows.filter(row => same(row.work, work)) : unknown(source, 'work')
}

function timeFault(value: Saved | undefined, { nowMs, fromMs }: Period): Reason | undefined {
  return !time(value) ? 'time' : value > nowMs ? 'clock' : value < fromMs ? 'order' : undefined
}

/** A time that moves nothing can be missing. If it is there, it must still be possible. */
function shownFault(values: (Saved | undefined)[], { nowMs }: Period) {
  return values.filter(value => value != null).map(value => timeFault(value, { nowMs, fromMs: 0 })).find(Boolean)
}

/** The reasoned revisions, oldest first. The last one counts. */
function revisionsOf(rows: Row<'revisions'>[] | Unknown, period: Period) {
  if (isUnknown(rows)) return rows
  const found = new Map<string, { id: string, savedMs: number, estimateMs: number, reason: string }>()
  for (const { id, savedMs, estimateMs, reason } of rows) {
    const reasoned = text(reason), fault = !text(id) ? 'work' : shownFault([savedMs], period)
    if (fault) return unknown('revisions', fault)
    if (rows.some(row => row.id === id && text(row.reason) !== reasoned)) return unknown('revisions', 'order')
    if (!reasoned) continue
    const wrong = timeFault(savedMs, period) ?? (length(estimateMs, 1) ? undefined : 'estimate')
    if (wrong) return unknown('revisions', wrong)
    const row = { id, savedMs: savedMs!, estimateMs: estimateMs!, reason }, first = found.get(id)
    if (first && (first.estimateMs !== estimateMs || first.reason !== reason)) return unknown('revisions', 'order')
    if (!first || row.savedMs < first.savedMs) found.set(id, row)
  }
  const sorted = [...found.values()].sort((a, b) => a.savedMs - b.savedMs)
  return sorted.some((row, i) => row.savedMs === sorted[i - 1]?.savedMs) ? unknown('revisions', 'order') : sorted
}

/** One wait per head, from its first blocking submission to the first answer or the next head. */
function reviewsOf(rows: Row<'submissions'>[] | Unknown, results: Row<'results'>[] | Unknown, period: Period): Wait[] | Unknown {
  if (isUnknown(rows)) return rows
  if (isUnknown(results)) return results
  for (const row of rows) {
    const wrong = !text(row.head) || typeof row.blocking !== 'boolean' ? 'work' : timeFault(row.savedMs, period) ?? shownFault([row.receivedMs, row.acceptedMs], period)
    if (wrong) return unknown('submissions', wrong)
  }
  const turns: { head: string, rows: Row<'submissions'>[] }[] = []
  for (const row of rows.toSorted((a, b) => a.savedMs! - b.savedMs!)) {
    const turn = turns.at(-1)
    const last = turn?.rows.at(-1), together = last?.savedMs === row.savedMs
    if (turn?.head === row.head && !(together && last?.blocking !== row.blocking)) turn.rows.push(row)
    // An old head came back, or two different submissions have the same time. Nobody can tell which one waits.
    else if (together || turns.some(({ head }) => head === row.head)) return unknown('submissions', 'order')
    else turns.push({ head: row.head, rows: [row] })
  }
  if (results.some(({ head, kind }) => !text(head) || !Object.hasOwn(answers, kind))) return unknown('results', 'work')
  const fault = shownFault(results.map(row => row.savedMs), period)
  if (fault) return unknown('results', fault)

  const waits: Wait[] = []
  for (const [i, { head, rows }] of turns.entries()) {
    const ends = results.filter(row => row.head === head && answers[row.kind]).map(({ kind, savedMs }) => ({ kind: kind as string, savedMs }))
    for (const { savedMs } of ends) {
      const wrong = timeFault(savedMs, { ...period, fromMs: 0 })
      if (wrong) return unknown('results', wrong)
    }
    // Findings stay true for this head. After a withdrawal, a landing or a replacement it must not be submitted again.
    if (ends.some(({ kind, savedMs }) => kind !== 'findings' && kind !== 'failedCheck' && savedMs! <= rows.at(-1)!.savedMs!)) return unknown('submissions', 'order')
    const first = rows.find(row => row.blocking)
    if (!first) continue
    const next = turns[i + 1]?.rows[0]
    const [end] = [...ends, ...(next ? [{ kind: 'newer head', savedMs: next.savedMs }] : [])].sort((a, b) => a.savedMs! - b.savedMs!)
    const { savedMs, receivedMs, acceptedMs } = first
    // An answer from before the submission leaves nothing to wait for.
    waits.push({ source: 'submission', ref: head, startMs: savedMs!, endMs: end ? Math.max(savedMs!, end.savedMs!) : null, ...(end && { endedBy: end.kind }), receivedMs, acceptedMs })
  }
  return waits
}

function requestsOf(rows: Row<'requests'>[] | Unknown, period: Period): Wait[] | Unknown {
  if (isUnknown(rows)) return rows
  const found = new Map<string, Row<'requests'>>(), waits: Wait[] = []
  for (const row of rows) {
    const { id, blocking, createdMs, closed, closedMs } = row
    if (!text(id) || typeof blocking !== 'boolean' || typeof closed !== 'boolean') return unknown('requests', 'work')
    const fault = shownFault([createdMs, closedMs], period), first = found.get(id)
    if (fault) return unknown('requests', fault)
    // An open row with an end, or two rows that differ: nobody can tell whether it still waits.
    if ((!closed && closedMs != null) || (first && !isDeepStrictEqual(first, row))) return unknown('requests', 'order')
    found.set(id, row)
    if (!blocking || first) continue
    // It can be older than this claim and block it from the first minute.
    const wrong = timeFault(createdMs, { ...period, fromMs: 0 }) ?? (closed ? timeFault(closedMs, { ...period, fromMs: createdMs! }) : undefined)
    if (wrong) return unknown('requests', wrong)
    waits.push({ source: 'request', ref: id, startMs: createdMs!, endMs: closed ? closedMs! : null, ...(closed && { endedBy: 'closed' }) })
  }
  return waits
}

/** Count the time outside all waits, and find when it reaches the limit. Waits that overlap count once. */
function count(waits: Wait[], { nowMs, fromMs }: Period, limitMs: number) {
  let countedMs = 0, atMs = fromMs, dueMs: number | null = null
  for (const { startMs, endMs } of [...waits, { startMs: Infinity, endMs: null }]) {
    if (dueMs === null && countedMs + startMs - atMs >= limitMs) dueMs = atMs + limitMs - countedMs
    countedMs += Math.max(0, Math.min(startMs, nowMs) - atMs)
    if (endMs === null) break
    atMs = Math.max(atMs, endMs)
  }
  return { countedMs, dueMs }
}
