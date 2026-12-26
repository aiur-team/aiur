/** Stable transcript identity. Ticket identifies an incarnation and account includes the provider. */
export type Source = {
  project: string, repository: string, ticket: string, account: string
  run: string, attempt: string, session: string, child?: string
}

/** Public snapshot identifiers. Grant changes with viewer or permissions and conveys no authority. */
export type ReadScope = { source: Source, revision: string, grant: string }

/** An exclusive backward boundary, valid only for the original read scope. */
export type Cursor = ReadScope & { before: number }

/** Display-safe text and optional event references. Times are milliseconds since the Unix epoch. */
export type Entry = {
  position: number, role: 'user' | 'assistant' | 'tool' | 'system', excerpt: string
  occurredMs?: number, recorded?: string, cause?: string
}

/** The adapter redacts the excerpt and marks rows visible under this grant. Raw tool arguments stay private. */
export type JournalRow = Entry & { source: Source, visibility: 'visible' | 'hidden', toolArguments?: unknown }

/** An explicitly public inclusive span of missing journal positions. */
export type MissingRange = { from: number, to: number }

/** A pinned export. Positions can be sparse. Only public, ordered, inclusive missing ranges belong in missing. */
export type Snapshot = {
  scope: ReadScope, rows: readonly JournalRow[], complete: boolean, missing?: readonly MissingRange[]
}

/** Synchronous host operations under a single authenticated reader. Neither operation attaches to a worker. */
export type History = {
  /** Check the current grant without opening the session. Hold it through disclosure. */
  grant(source: Source): ReadScope | undefined
  /** Resolve the saved export within maxRows. Mark partial coverage incomplete. Return undefined for a lost journal. */
  load(scope: ReadScope, maxRows: number): Snapshot | undefined
}

/** Entries ordered by position. Any gap limits evidence across this snapshot. Omitted reveals no private counts. */
export type ExchangePage = { scope: ReadScope, entries: Entry[], gaps: (MissingRange | 'omitted')[], next?: Cursor }

/** Select one authorized source and at most limit visible entries before an exclusive boundary. */
export type ExchangeQuery = { source: Source, before?: number | Cursor, limit: number }

const end = Number.MAX_SAFE_INTEGER
const maxRows = 5_000
const maxPage = 200
const named = (s: string) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()
const validPosition = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < end

function identify({ project, repository, ticket, account, run, attempt, session, child }: Source) {
  if (![project, repository, ticket, account, run, attempt, session].every(named) ||
      (child !== undefined && !named(child))) return
  return Object.freeze({ project, repository, ticket, account, run, attempt, session, ...(child && { child }) })
}

function sameSource(a: Source, b: Source) {
  return a.project === b.project && a.repository === b.repository && a.ticket === b.ticket &&
    a.account === b.account && a.run === b.run && a.attempt === b.attempt && a.session === b.session && a.child === b.child
}

function bound(scope: ReadScope, other?: ReadScope) {
  return !!other && scope.grant === other.grant && scope.revision === other.revision && sameSource(scope.source, other.source)
}

function project(position: number, row: JournalRow): Entry | undefined {
  const { role, excerpt, recorded, cause, occurredMs } = row
  if (!['user', 'assistant', 'tool', 'system'].includes(role) || typeof excerpt !== 'string' ||
      (recorded !== undefined && !named(recorded)) || (cause !== undefined && !named(cause)) ||
      (occurredMs !== undefined && !Number.isSafeInteger(occurredMs))) return
  const entry: Entry = { position, role, excerpt }
  if (recorded !== undefined) entry.recorded = recorded
  if (cause !== undefined) entry.cause = cause
  if (occurredMs !== undefined) entry.occurredMs = occurredMs
  return entry
}

function declaredGaps(seen: Set<number>, missing: readonly MissingRange[] = []): ExchangePage['gaps'] | undefined {
  if (!Array.isArray(missing)) return
  const count = missing.length
  if (count > maxPage) return
  const ranges: MissingRange[] = []
  let previous = -1
  for (let i = 0; i < count; i++) {
    const { from, to } = missing[i]
    if (!validPosition(from) || !validPosition(to) || from > to || from <= previous) return
    for (const position of seen) if (position >= from && position <= to) return
    ranges.push({ from, to })
    previous = to
  }
  return ranges
}

function page(scope: ReadScope, snapshot: Snapshot, before: number, limit: number): ExchangePage | undefined {
  const { rows } = snapshot
  if (!Array.isArray(rows)) return
  const count = rows.length
  if (count > maxRows) return
  const seen = new Set<number>()
  const visible: { position: number, row: JournalRow }[] = []
  let omitted = snapshot.complete !== true
  for (let i = 0; i < count; i++) {
    const row = rows[i]
    const source = row?.source
    if (!source) return
    if (!sameSource(scope.source, source)) {
      if (!identify(source)) return
      continue
    }
    const { position, visibility } = row
    // A collision anywhere in this snapshot makes a scalar continuation unreliable.
    if (!validPosition(position) || seen.has(position)) return
    seen.add(position)
    if (visibility !== 'visible') omitted = true
    else if (position < before) visible.push({ position, row })
  }
  const gaps = declaredGaps(seen, snapshot.missing)
  if (!gaps) return
  if (omitted) gaps.push('omitted')
  visible.sort((a, b) => a.position - b.position)
  const entries: Entry[] = []
  for (const { position, row } of visible.slice(-limit)) {
    const item = project(position, row)
    if (!item) return
    entries.push(item)
  }
  const result: ExchangePage = { scope, entries, gaps }
  if (visible.length > limit) result.next = { ...scope, before: entries[0].position }
  return result
}

/**
 * Read the last 1–200 visible entries before an exclusive position or a prior cursor, oldest first.
 * @param query - Omit before to start at the end. Use next unchanged to move back.
 * @param history - A trusted grant and immutable saved export of up to 5,000 rows and 200 public ranges.
 * Missing, oversized or malformed journals (including rows with no source) yield an empty page with a visible omission.
 * @returns A page, denied on invalid requests or loss of access, or staleCursor on a mismatched snapshot.
 */
export function readExchange(query: ExchangeQuery, history: History): ExchangePage | 'denied' | 'staleCursor' {
  try {
    const { limit, before = end } = query
    const source = identify(query.source)
    if (!source || !Number.isSafeInteger(limit) || limit < 1 || limit > maxPage) return 'denied'
    const allowed = history.grant(source)
    if (!allowed || !sameSource(source, allowed.source)) return 'denied'
    const { revision, grant } = allowed
    if (!named(revision) || !named(grant)) return 'denied'
    const scope = Object.freeze({ source, revision, grant })
    if (typeof before !== 'number' && !bound(scope, before)) return 'staleCursor'
    const boundary = typeof before === 'number' ? before : before.before
    if (!Number.isSafeInteger(boundary) || boundary < 0) return 'staleCursor'
    const snapshot = history.load(scope, maxRows)
    if (snapshot && !bound(scope, snapshot.scope)) return 'staleCursor'
    const result = snapshot ? page(scope, snapshot, boundary, limit) : undefined
    if (!bound(scope, history.grant(source))) return 'denied'
    return result ?? { scope, entries: [], gaps: ['omitted'] }
  } catch {
    return 'denied'
  }
}
