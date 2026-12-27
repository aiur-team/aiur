import type { Fact } from './measure.ts'

type Scope = Extract<Fact['scope'], readonly ['factory', string, string]>
type Event = Pick<Fact, 'source' | 'occurredMs'> & {
  pull: string, kind: 'opened' | 'closed' | 'reopened' | 'merged', draft?: boolean, sequence?: number, scope?: Scope
}
type Span = { fromMs: number, untilMs: number, open: readonly string[], events: readonly Event[] }
type Repository = { scope: Scope, name: string, spans: readonly Span[] }

/**
 * Frozen PR history. A repository's scope is ['factory', project, stable repository ID].
 * Its events inherit that scope. A supplied scope must agree. Source and pull IDs are repository-local.
 * Each repository supplies complete, non-overlapping spans in Unix milliseconds. Omit gaps.
 * Each span starts with the IDs open immediately before fromMs, then covers [fromMs, untilMs).
 * Include drafts. Use closed only for an unmerged closure. Number same-PR ties with sequence.
 */
export type PullHistory = {
  project: string, untilMs: number, count?: number, repositories: readonly Repository[]
}

/**
 * Hour-end backlog and merge counts in ascending repository ID order.
 * A gap makes that repository's hour and total unknown, plus the combined backlog for that hour.
 */
export type PullFlow = {
  project: string, fromMs: number, untilMs: number
  repositories: { id: string, name: string, merged: number | null }[]
  hours: { fromMs: number, merged: (number | null)[], open: number | null }[]
}

const hour = 3_600_000
const maxCells = 65_536
const named = (value: string) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const integer = (value: number) => Number.isSafeInteger(value) && value >= 0
const time = (value: number) => integer(value) && value <= 8_640_000_000_000_000

function same(a: Event, b: Event) {
  return a.pull === b.pull && a.kind === b.kind && a.occurredMs === b.occurredMs &&
    a.sequence === b.sequence && a.draft === b.draft
}

function matches(scope: Scope, project: string, id: string) {
  return Array.isArray(scope) && scope.length === 3 && scope[0] === 'factory' && scope[1] === project && scope[2] === id
}

function eventsIn(span: Span, project: string, id: string) {
  const events: Event[] = []
  for (const event of span.events) {
    if (!event) return
    if (event.scope !== undefined && !matches(event.scope, project, id)) return 'forbidden'
    const { source, pull, draft, sequence, occurredMs } = event
    if (!named(source) || !named(pull) || !time(occurredMs) || occurredMs < span.fromMs || occurredMs >= span.untilMs ||
        (sequence !== undefined && !integer(sequence)) || (draft !== undefined && typeof draft !== 'boolean')) return
    events.push(event)
  }
  return events.sort((a, b) => a.occurredMs - b.occurredMs || (a.sequence ?? 0) - (b.sequence ?? 0))
}

function series(spans: readonly Span[], project: string, id: string, fromMs: number, count: number) {
  const rows: ({ merged: number, open: number } | null)[] = Array(count).fill(null)
  const sources = new Map<string, Event>()
  const latest = new Map<string, Event | null>()
  let open = new Set<string>()
  let through = -1, next = 0, merged = 0

  function finish(until: number) {
    while (next < count && fromMs + (next + 1) * hour <= until) {
      rows[next++] = { merged, open: open.size }
      merged = 0
    }
  }

  if (!Array.isArray(spans)) return
  const sorted: Span[] = [...spans]
  if (sorted.some(span => !time(span?.fromMs))) return
  for (const span of sorted.sort((a, b) => a.fromMs - b.fromMs)) {
    if (!time(span.untilMs) || span.fromMs < through || span.fromMs >= span.untilMs ||
        !Array.isArray(span.open) || !Array.isArray(span.events)) return
    const initial = new Set(span.open)
    if (initial.size !== span.open.length) return
    for (const pull of initial) {
      if (!named(pull) || latest.get(pull)?.kind === 'merged') return
      if (!latest.has(pull)) latest.set(pull, null)
    }
    if (span.fromMs === through) {
      if (open.size !== initial.size || span.open.some(pull => !open.has(pull))) return
    } else {
      // A new opening balance restores the next complete hour, never the missing interval.
      next = Math.max(0, Math.ceil((span.fromMs - fromMs) / hour))
      merged = 0
      open = initial
    }
    through = span.untilMs
    const events = eventsIn(span, project, id)
    if (!events || events === 'forbidden') return events
    for (const event of events) {
      const { source, pull, kind, occurredMs, sequence } = event
      const prior = sources.get(source)
      if (prior && !same(prior, event)) return
      sources.set(source, event)
      const last = latest.get(pull)
      if (last && same(last, event)) continue
      if (last?.kind === 'merged' || (last && last.occurredMs === occurredMs &&
          (last.sequence === undefined || sequence === undefined || last.sequence === sequence))) return

      finish(occurredMs)
      if (kind === 'opened' || kind === 'reopened') {
        if (open.has(pull) || (kind === 'opened' && latest.has(pull))) return
        open.add(pull)
      } else {
        if ((kind !== 'closed' && kind !== 'merged') || !open.delete(pull)) return
        if (kind === 'merged' && occurredMs >= fromMs + next * hour) merged++
      }
      latest.set(pull, event)
    }
    finish(through)
  }
  return rows
}

/**
 * Count pull requests independently of ticket completion. The default is 72 hours ending just before untilMs.
 * Limit the result to 65,536 repository-hour cells. Recheck current factory grants before returning the series.
 */
export function pullFlow(history: PullHistory, permits: (scope: Scope) => boolean): PullFlow | 'forbidden' | 'invalid-history' {
  if (!history) return 'invalid-history'
  const { project, untilMs, count = 72, repositories } = history
  if (!named(project) || !Array.isArray(repositories) || !repositories.length || !time(untilMs) ||
      !integer(count) || count < 1 || count * repositories.length > maxCells || untilMs < count * hour) return 'invalid-history'
  const selected: { id: string, repo: Repository }[] = []
  try {
    for (const repo of repositories) selected.push({ id: repo?.scope?.[2], repo })
  } catch { return 'forbidden' }
  function authorized() {
    try {
      return selected.every(({ id, repo }) => named(id) && matches(repo.scope, project, id) &&
        permits(['factory', project, id]) === true)
    } catch { return false }
  }
  if (!authorized()) return 'forbidden'
  if (new Set(selected.map(r => r.id)).size !== selected.length) return 'invalid-history'
  const fromMs = untilMs - count * hour
  const hours: PullFlow['hours'] = Array.from({ length: count }, (_, i) =>
    ({ fromMs: fromMs + i * hour, merged: [], open: 0 }))
  const result: PullFlow = { project, fromMs, untilMs, repositories: [], hours }
  for (const { id, repo } of selected.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const { name } = repo
    if (!named(name)) return 'invalid-history'
    const rows = series(repo.spans, project, id, fromMs, count)
    if (rows === 'forbidden') return rows
    if (!rows) return 'invalid-history'
    let merged: number | null = 0
    for (const [i, row] of rows.entries()) {
      const bucket = hours[i]
      bucket.merged.push(row?.merged ?? null)
      if (!row) merged = bucket.open = null
      else {
        if (merged !== null) merged += row.merged
        if (bucket.open !== null) bucket.open += row.open
      }
    }
    result.repositories.push({ id, name, merged })
  }
  return authorized() ? result : 'forbidden'
}
