const HOUR = 3_600_000, LIMIT = 48 * HOUR
type Range = [from: number, until: number]

/** A half-open period in Unix milliseconds. null means that it has not ended yet. */
export type Span = { fromMs: number, untilMs: number | null }

/** Records of one ticket. Several copies of the same ticket are read as one. */
export type Work = {
  ticket: string, openedMs: number, endedMs?: number
  /** Actual work by anyone, nested agents included. An event at one moment starts and ends there. An idle session is no progress. */
  progress: readonly Span[]
  /** Deliberate waits such as a hold, a blocker or a review. */
  waits: readonly Span[]
  /** Periods in which the records of progress and waits are complete. */
  covered: readonly Span[]
}

const time = (value: number) => Number.isSafeInteger(value) && value >= 0
const valid = ({ fromMs, untilMs }: Span) => time(fromMs) && (untilMs === null || (time(untilMs) && untilMs >= fromMs))

/** The parts of one range that no span touches. */
function outside(spans: readonly Range[], from: number, until: number) {
  const free: Range[] = []
  for (const [start, end] of spans.toSorted((a, b) => a[0] - b[0])) {
    if (start >= until) break
    if (start > from) free.push([from, start])
    from = Math.max(from, end)
  }
  if (from < until) free.push([from, until])
  return free
}

function measureTicket(ticket: string, copies: readonly Work[], fromMs: number, untilMs: number) {
  const [{ openedMs, endedMs }] = copies
  const row = (open: boolean | null, hung: boolean | null, idle: Range[] | null, gap?: string) => ({ gap, ticket, open, hung,
    hours: idle && idle.reduce((sum, [from, until]) => sum + until - from, 0) / HOUR,
    intervals: idle && idle.map(([from, until]): Span => ({ fromMs: from, untilMs: until })) })
  if (!ticket.trim() || !time(openedMs) || (endedMs !== undefined && (!time(endedMs) || endedMs < openedMs)) ||
      !copies.every(copy => [copy.progress, copy.waits, copy.covered].every(spans => spans.every(valid)))) return row(null, null, null, 'invalid record')
  if (copies.some(copy => copy.openedMs !== openedMs || copy.endedMs !== endedMs)) return row(null, null, null, 'copies disagree on the start or the end')

  const open = endedMs === undefined || endedMs >= untilMs
  const start = Math.max(fromMs, openedMs), end = open ? untilMs : endedMs
  if (start >= end) return
  const ranges = (kind: 'progress' | 'waits' | 'covered') => copies.flatMap(copy => copy[kind].map((span): Range => [span.fromMs, span.untilMs ?? Infinity]))
  // Progress more than 48 hours before the window cannot change a moment inside it.
  if (outside(ranges('covered'), Math.max(openedMs, fromMs - LIMIT), end).length) return row(open, open ? null : false, null, 'incomplete records of progress or waits')

  const progress = ranges('progress').filter(([from]) => from < end)
  const last = Math.max(openedMs, ...progress.map(([, until]) => until))
  const quiet = outside([[openedMs, openedMs + LIMIT], ...progress.map(([from, until]): Range => [from, until + LIMIT])], start, end)
  const busy = [...outside([...quiet, ...ranges('waits')], start, end), ...progress.filter(([from, until]) => until > from)]
  return row(open, open && end - last >= LIMIT, outside(busy, start, end))
}

/**
 * Measure `hung_tickets` and `no_progress_hours` version 1 over a half-open window, from records of one authorized scope.
 * A ticket is hung when it is open at the end and had no progress for 48 hours. Its hours are the time beyond 48 quiet hours
 * together with its waits, without the time of actual work. Each hour counts once.
 * The total covers only the observed tickets. A ticket with incomplete records has null values and a line in `gaps`.
 */
export function quietIntervals({ fromMs, untilMs, work }: { fromMs: number, untilMs: number, work: readonly Work[] }) {
  if (!time(fromMs) || !time(untilMs) || fromMs >= untilMs) return 'invalid-window'
  const measured = [...Map.groupBy(work, item => item.ticket)].flatMap(([ticket, copies]) => measureTicket(ticket, copies, fromMs, untilMs) ?? [])
  const tickets = measured.map(({ gap, ...row }) => row)
  const total = (id: string, unit: string, values: (number | null)[]) => {
    const known = values.filter(value => value !== null)
    return { id: 'delivery-speed/' + id, version: 1, unit, eligible: values.length, observed: known.length,
      value: known.length ? known.reduce((sum, value) => sum + value, 0) : null }
  }
  return {
    rows: [
      total('hung_tickets', 'count', tickets.filter(row => row.open !== false).map(row => row.hung === null ? null : Number(row.hung))),
      total('no_progress_hours', 'hours', tickets.map(row => row.hours)),
    ],
    tickets, gaps: measured.flatMap(({ ticket, gap }) => gap ? [ticket + ': ' + gap] : []),
  }
}
