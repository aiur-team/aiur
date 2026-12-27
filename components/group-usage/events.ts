import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

type Owner = { project: string, provider: string, run: string, attempt: string, unit: string }
/** One usage number as the provider reported it. The caller must authenticate the host that sends it. */
export type Measurement = Owner & {
  // Leave out the account or the stream if the provider did not prove it. Never
  // fill in a display name or the name of the host that delivered the record.
  account?: string
  // The provider's own ID of the session or child that numbers these events.
  stream?: string
  // event: one use. counter: the running total of this stream since its epoch
  // began. Number its readings from 1 without a hole in each epoch. Another
  // attempt can have used the tokens of a missing reading.
  kind: 'event' | 'counter'
  epoch: number, event: number
  // A correction has a higher version and replaces the lower ones.
  version: number
  // In whole units. null when the provider sent the record without this number.
  amount: number | null
}
/** Proof that a measurement is stored. A repeated measurement returns its first receipt. */
export type Receipt = { usageRef: string | null, snapshot: string, duplicate: boolean }
/** The full identity of one attempt's usage at a fixed point of the ledger. */
export type Scope = Owner & { account: string, snapshot: string }
/** Why a number cannot be given. */
export type Gap = 'unknown account' | 'unnamed stream' | 'contradiction' | 'unknown amount' | 'two kinds' | 'missing epoch' | 'counter dropped' | 'missing reading'
/** The ledger and the check of the caller's own access to a project. */
export type Ledger = { db: DatabaseSync, permits(project: string, action: 'usage:read'): boolean }

type Row = Owner & { kind: string, epoch: number, event: number, version: number, amount: number | null }
const fields = ['project', 'provider', 'run', 'attempt', 'account', 'unit', 'snapshot'] as const
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const whole = (value: unknown, least: number) => Number.isSafeInteger(value) && Number(value) >= least
const reference = (scope: Scope) => JSON.stringify(fields.map(field => scope[field]))
const busy = (error: unknown) => ((error as { errcode?: number }).errcode ?? 0) % 256 === 5

function prepare(db: DatabaseSync, sql: string) {
  const statement = db.prepare(sql)
  statement.setReturnArrays(false)
  statement.setReadBigInts(false)
  return statement
}

/**
 * Store one measurement and return its receipt after the commit. Rows are never changed, so an old snapshot keeps its total.
 * Use a database with a busy timeout and no open transaction.
 * @returns `invalid` for a record without a usable identity, or `unavailable` when nothing was saved and the host can send it again.
 */
export function applyMeasurement(measurement: Measurement, db: DatabaseSync): Receipt | 'invalid' | 'unavailable' {
  // Read each value once, so the values that were checked are the values that are saved.
  const { project, provider, run, attempt, account = null, unit, stream = null, kind, epoch, event, version, amount } = measurement
  if (![project, provider, run, attempt, unit].every(text) || ![account, stream].every(value => value === null || text(value)) ||
    !['event', 'counter'].includes(kind) || ![epoch, event, version].every(value => whole(value, 1)) || !(amount === null || whole(amount, 0))) return 'invalid'
  // The caller could still undo its own transaction after it got the receipt.
  if (db.isTransaction) return 'unavailable'
  try {
    // Take the write lock first, so a second host sees this row or waits.
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS usage_ledger (id TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS measurements (
        position INTEGER PRIMARY KEY, project TEXT NOT NULL, provider TEXT NOT NULL, run TEXT NOT NULL, attempt TEXT NOT NULL,
        account TEXT, unit TEXT NOT NULL, stream TEXT, kind TEXT NOT NULL, epoch INTEGER NOT NULL, event INTEGER NOT NULL,
        version INTEGER NOT NULL, amount INTEGER
      ) STRICT;
      CREATE INDEX IF NOT EXISTS measurements_stream ON measurements (stream, unit, epoch, event);
      CREATE INDEX IF NOT EXISTS measurements_attempt ON measurements (attempt, run)`)
    const values = [project, provider, run, attempt, account, unit, stream, kind, epoch, event, version, amount]
    const saved = prepare(db, `SELECT position FROM measurements WHERE project=? AND provider=? AND run=? AND attempt=? AND account IS ?
      AND unit=? AND stream IS ? AND kind=? AND epoch=? AND event=? AND version=? AND amount IS ?`).get(...values)
    const ledger = prepare(db, 'SELECT id FROM usage_ledger').get()?.id ??
      prepare(db, 'INSERT INTO usage_ledger VALUES (?) RETURNING id').get(randomUUID())!.id
    const position = saved?.position ?? prepare(db,
      'INSERT INTO measurements VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING position').get(...values)!.position
    db.exec('COMMIT')
    const snapshot = ledger + '/' + position
    return { usageRef: account === null ? null : reference({ project, provider, run, attempt, account, unit, snapshot }), snapshot, duplicate: !!saved }
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    if (busy(error)) return 'unavailable'
    throw error
  }
}

/** Add up what one attempt used in one stream. A counter gives each reading only the growth since the reading before it. */
function countStream(rows: readonly Row[], mine: (row: Row) => boolean, gaps: Set<Gap>) {
  let used = 0n, found = false
  // Both kinds measure the same session, so they cannot be added.
  if (new Set(rows.map(row => row.kind)).size > 1) { gaps.add('two kinds'); return { used, found } }
  const counter = rows[0].kind === 'counter', epochs = new Set(rows.map(row => row.epoch))
  if (counter && Math.max(...epochs) > epochs.size) gaps.add('missing epoch')

  let last = { epoch: 0, event: 0 }, highest = 0
  // Rows arrive ordered by epoch and event, so a late reading gets its place.
  for (const copies of Map.groupBy(rows, row => row.epoch + '/' + row.event).values()) {
    const version = Math.max(...copies.map(row => row.version)), newest = copies.filter(row => row.version === version)
    // Another attempt's own event says nothing about this one. Its counter does.
    if (!counter && !newest.some(mine)) continue
    const [row] = newest
    if (newest.length > 1) { gaps.add('contradiction'); continue }
    if (row.amount === null) { gaps.add('unknown amount'); continue }
    let growth = row.amount
    if (counter) {
      if (last.epoch !== row.epoch) { last = { epoch: row.epoch, event: 0 }; highest = 0 }
      if (row.amount < highest) gaps.add('counter dropped')
      // Nobody knows who used the tokens of a missing reading, also if this is the only attempt so far.
      if (row.event > last.event + 1) gaps.add('missing reading')
      growth = Math.max(0, row.amount - highest)
      highest = Math.max(highest, row.amount)
      last = row
    }
    if (mine(row)) { found = true; used += BigInt(growth) }
  }
  return { used, found }
}

/** Find a saved position of this ledger. Another ledger can have the same numbers. */
function positionOf(snapshot: string, db: DatabaseSync) {
  const ledger = prepare(db, 'SELECT id, (SELECT max(position) FROM measurements) AS last FROM usage_ledger').get()
  const position = Number(snapshot.slice(String(ledger?.id).length + 1))
  return ledger && whole(position, 1) && position <= Number(ledger.last) && snapshot === ledger.id + '/' + position ? position : undefined
}

/**
 * Read what one attempt used in one unit, up to the snapshot of a receipt. It needs no ticket.
 * @returns The exact amount as a decimal string, or the gaps that prevent it. A missing record is `unavailable` and never zero.
 */
function attempt(query: Scope | { usageRef: string }, { db, permits }: Ledger) {
  try {
    const parts: unknown = 'usageRef' in query ? JSON.parse(query.usageRef) : fields.map(field => query[field])
    if (!Array.isArray(parts) || parts.length !== fields.length || !parts.every(text)) return 'unavailable'
    const [project, provider, run, name, account, unit, snapshot] = parts
    if (permits(project, 'usage:read') !== true) return 'forbidden'
    const position = positionOf(snapshot, db)
    if (position === undefined) return 'unavailable'

    const touched = prepare(db, `SELECT DISTINCT account, stream FROM measurements WHERE attempt=? AND run=? AND project=? AND provider=? AND unit=?
      AND (account=? OR account IS NULL) AND position<=?`).all(name, run, project, provider, unit, account, position)
    const gaps = new Set<Gap>(), mine = (row: Row) => row.project === project && row.run === run && row.attempt === name
    const rows = prepare(db, `SELECT project, run, attempt, kind, epoch, event, version, amount FROM measurements
      WHERE stream=? AND unit=? AND provider=? AND account=? AND position<=? ORDER BY epoch, event, position`)
    let used = 0n, found = false
    for (const { account: known, stream } of touched) {
      if (known === null) gaps.add('unknown account')
      if (stream === null) gaps.add('unnamed stream')
      if (known === null || stream === null) continue
      const result = countStream(rows.all(stream, unit, provider, account, position) as Row[], mine, gaps)
      used += result.used
      found ||= result.found
    }
    if (gaps.size) return { complete: false as const, gaps: [...gaps].sort() }
    // A correction gave its only use to another attempt.
    if (!found) return 'unavailable'
    const scope = { project, provider, run, attempt: name, account, unit, snapshot }
    return { usageRef: reference(scope), ...scope, actual: String(used), complete: true as const }
  } catch {
    return 'unavailable'
  }
}

/** Read-only usage queries scoped to an attempt and a ledger snapshot. */
export const usage = { attempt }
