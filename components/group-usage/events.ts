import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { priceUsage, sums, type Rates } from './price.ts'

type Owner = { project: string, provider: string, run: string, attempt: string, unit: string }
/** One usage number as the provider reported it. The caller must authenticate the host that sends it. */
export type Measurement = Owner & {
  // The units `tokens.input`, `tokens.cached`, `tokens.cacheWrite` and `tokens.output` can be priced. Input includes both cache counts.
  // `charge.USD.4` is a charge of the provider in 1/10000 USD. Every other unit is only counted.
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
/** The ticket and the model of one attempt. An attempt can use several accounts. */
export type Assignment = Omit<Owner, 'unit'> & {
  // The tracker's ID of this ticket. A new ticket with an old number needs another ID.
  ticket: string
  // What the runner observed. null without an observation. Never fill in the model that was asked for.
  model: { family: string, release: string } | null
  // A correction has a higher version and replaces the lower ones.
  version: number
}
/** Proof that a measurement is stored. A repeated measurement returns its first receipt. */
export type Receipt = { usageRef: string | null, snapshot: string, duplicate: boolean }
/** The full identity of one attempt's usage at a fixed point of the ledger. */
export type Scope = Owner & { account: string, snapshot: string }
/** Why a number cannot be given. */
export type Gap = 'unknown account' | 'unnamed stream' | 'contradiction' | 'unknown amount' | 'two kinds' | 'missing epoch' | 'counter dropped' | 'missing reading'
/** One ticket at a fixed point of the ledger, priced with one revision of the rates. */
export type TicketQuery = { project: string, ticket: string, snapshot: string, rateRevision: string }
/** Find the rates of an observed model. Return undefined if this revision has none. */
export type FindRates = (model: { provider: string, family: string, release: string }, revision: string) => Rates | undefined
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

/** Save a row once. All tables share one count, so a snapshot fixes them together. */
function append(table: 'measurements' | 'assignments', row: Record<string, string | number | null>, db: DatabaseSync, initial = false) {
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
      CREATE TABLE IF NOT EXISTS assignments (
        position INTEGER PRIMARY KEY, project TEXT NOT NULL, provider TEXT NOT NULL, run TEXT NOT NULL, attempt TEXT NOT NULL,
        ticket TEXT NOT NULL, family TEXT, release TEXT, version INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS measurements_stream ON measurements (stream, unit, epoch, event);
      CREATE INDEX IF NOT EXISTS measurements_attempt ON measurements (attempt, run);
      CREATE INDEX IF NOT EXISTS assignments_attempt ON assignments (attempt, run)`)
    const names = Object.keys(row), values = Object.values(row)
    const saved = prepare(db, `SELECT position FROM ${table} WHERE ${names.map(name => name + ' IS ?').join(' AND ')}`).get(...values)
    // Test for any other assignment under the write lock, even when the original receipt still exists.
    if (initial && prepare(db, `SELECT 1 FROM assignments
      WHERE project=? AND provider=? AND run=? AND attempt=? AND position IS NOT ?`)
      .get(row.project, row.provider, row.run, row.attempt, saved?.position ?? null)) {
      db.exec('ROLLBACK')
      return 'invalid' as const
    }
    const ledger = prepare(db, 'SELECT id FROM usage_ledger').get()?.id ??
      prepare(db, 'INSERT INTO usage_ledger VALUES (?) RETURNING id').get(randomUUID())!.id
    const position = saved?.position ?? lastPosition(db) + 1
    if (!saved) prepare(db, `INSERT INTO ${table} (position, ${names.join(', ')}) VALUES (?${', ?'.repeat(names.length)})`).run(position, ...values)
    db.exec('COMMIT')
    return { snapshot: ledger + '/' + position, duplicate: !!saved }
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    if (busy(error)) return 'unavailable'
    throw error
  }
}

/** A ledger from before the assignments has only the first table. */
function lastPosition(db: DatabaseSync) {
  const tables = prepare(db, "SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('measurements', 'assignments')").all()
  return Math.max(0, ...tables.map(({ name }) => Number(prepare(db, `SELECT max(position) AS last FROM ${name}`).get()!.last)))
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
  const saved = append('measurements', { project, provider, run, attempt, account, unit, stream, kind, epoch, event, version, amount }, db)
  if (typeof saved === 'string') return saved
  return { usageRef: account === null ? null : reference({ project, provider, run, attempt, account, unit, snapshot: saved.snapshot }), ...saved }
}

/**
 * Store which ticket an attempt worked for and which model its runner observed. The caller must authenticate that runner.
 * Two different records with the same version contradict each other, and a read then says so.
 * @param mode - Use initial for a Runner handoff. Only version one and its identical replay are allowed.
 * @returns `invalid` for a record without a usable identity, or `unavailable` when nothing was saved and the host can send it again.
 */
export function assignAttempt(assignment: Assignment, db: DatabaseSync, mode: 'record' | 'initial' = 'record'):
  Omit<Receipt, 'usageRef'> | 'invalid' | 'unavailable' {
  const { project, provider, run, attempt, ticket, model, version } = assignment
  const family = model?.family ?? null, release = model?.release ?? null
  if (![project, provider, run, attempt, ticket].every(text) || !(model === null || [family, release].every(text)) || !whole(version, 1)) return 'invalid'
  if (mode !== 'record' && (mode !== 'initial' || version !== 1)) return 'invalid'
  return append('assignments', { project, provider, run, attempt, ticket, family, release, version }, db, mode === 'initial')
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

function lastSnapshot(db: DatabaseSync) {
  return prepare(db, 'SELECT id FROM usage_ledger').get()!.id + '/' + lastPosition(db)
}

/** Find a saved position of this ledger. Another ledger can have the same numbers. */
function positionOf(snapshot: string, db: DatabaseSync) {
  const ledger = prepare(db, 'SELECT id FROM usage_ledger').get()
  const position = Number(snapshot.slice(String(ledger?.id).length + 1))
  return ledger && whole(position, 1) && position <= lastPosition(db) && snapshot === ledger.id + '/' + position ? position : undefined
}

/**
 * Read what one attempt used in one unit, up to the snapshot of a receipt. It needs no ticket.
 * @returns The exact amount as a decimal string, or the gaps that prevent it. A missing record is `unavailable` and never zero.
 */
function attempt(query: Scope | { usageRef: string }, ledger: Ledger) {
  return readAttempt(() => 'usageRef' in query ? JSON.parse(query.usageRef) : fields.map(field => query[field]), ledger)
}

/**
 * Read what one attempt used in one unit at the last row of the whole ledger. A correction of another attempt can change this amount
 * without a new row for this one. It also works inside a transaction of the caller and leaves it open. Take the write lock first
 * (`BEGIN IMMEDIATE`), so that nothing is saved between this read and the decision.
 *
 * Any new measurement or assignment moves the reference on, also when the amount stays the same.
 * This sees saved rows only. The host must know that the attempt stopped and that all its measurements arrived.
 * @returns The same answers as `attempt`. The `usageRef` gives this result again later.
 */
function currentAttempt(scope: Omit<Scope, 'snapshot'>, ledger: Ledger) {
  return readAttempt(() => fields.map(field => field === 'snapshot' ? 'current' : scope[field]), ledger, true)
}

function readAttempt(identity: () => unknown, ledger: Ledger, current = false) {
  try {
    const parts = identity()
    if (!Array.isArray(parts) || parts.length !== fields.length || !parts.every(text)) return 'unavailable'
    const [project, provider, run, name, account, unit, asked] = parts
    if (ledger.permits(project, 'usage:read') !== true) return 'forbidden'
    const { db } = ledger, snapshot = current ? lastSnapshot(db) : asked, position = positionOf(snapshot, db)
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

type Name = Pick<Owner, 'provider' | 'run' | 'attempt'>
type Claim = { ticket: string, family: string | null, release: string | null, version: number }
type Amount = { account: string | null, unit: string, usageRef: string | null, actual: string | null, gaps: string[] }

/** Read every account and unit of one attempt with the same rules as `attempt`. */
function measured(name: Name, { project, snapshot }: TicketQuery, position: number, ledger: Ledger): Amount[] {
  return prepare(ledger.db, `SELECT DISTINCT account, unit FROM measurements WHERE attempt=? AND run=? AND project=? AND provider=? AND position<=?
    ORDER BY unit, account`).all(name.attempt, name.run, project, name.provider, position).map(row => {
    const account = row.account as string | null, unit = String(row.unit)
    const found = account === null ? 'unknown account' : attempt({ project, ...name, account, unit, snapshot }, ledger)
    if (typeof found === 'object' && found.complete) return { account, unit, usageRef: found.usageRef, actual: found.actual, gaps: [] }
    return { account, unit, usageRef: null, actual: null, gaps: typeof found === 'object' ? found.gaps : [found === 'unknown account' ? found : 'no evidence'] }
  })
}

type Costs = Record<'units' | 'reported' | 'estimate', Record<string, string> | null>

/** Price the measured tokens of one account of one attempt. The charge of the provider stays apart. A provider that charges nothing must report 0. */
function costs(rows: readonly Amount[], model: Parameters<FindRates>[0] | null, revision: string, find: FindRates, gaps: Set<string>): Costs {
  const units = rows.every(row => row.actual !== null) ? sums(rows.map(row => ({ name: row.unit, amount: row.actual! }))) : null
  if (!units) return { units, reported: null, estimate: null }
  const charges = Object.entries(units).flatMap(([unit, amount]) => {
    const [, currency, places] = /^charge\.([A-Z]{3})\.(\d)$/.exec(unit) ?? []
    if (!currency) return []
    const digits = amount.padStart(Number(places), '0'), point = digits.length - Number(places)
    return [{ name: currency, amount: digits.slice(0, point) + (Number(places) ? '.' + digits.slice(point) : '') }]
  })
  if (!charges.length) gaps.add('missing charge')
  const count = (kind: string) => units['tokens.' + kind] === undefined ? null : Number(units['tokens.' + kind])
  function estimate() {
    if (!model) return null
    const rates = find({ ...model }, revision)
    if (rates?.revision !== revision) { gaps.add(rates ? 'other rate revision' : 'no rates'); return null }
    const tokens = { input: count('input'), cached: count('cached'), cacheWrite: count('cacheWrite'), output: count('output') }
    const priced = priceUsage({ tokens, charges: null, subscription: null }, rates)
    if (priced !== 'invalid' && priced.estimate.complete) return { [priced.estimate.currency]: priced.estimate.amount }
    gaps.add(priced === 'invalid' ? 'impossible count or rate' : 'missing count or rate')
    return null
  }
  return { units, reported: sums(charges), estimate: estimate() }
}

/** One unknown part makes the sum unknown. */
function total(rows: readonly Costs[]): Costs {
  const add = (kind: keyof Costs) => rows.some(row => row[kind] === null) ? null : sums(rows.flatMap(row => Object.entries(row[kind]!).map(([name, amount]) => ({ name, amount }))))
  return { units: add('units'), reported: add('reported'), estimate: add('estimate') }
}

/**
 * Read what one ticket used, by attempt and by observed model, from the same attempts. Totals are null when one part is unknown.
 * `unattributed` holds measured attempts of the project without any ticket. They are in no total.
 * @returns `noRecord` when no attempt belongs to this ticket, which does not mean that it used nothing.
 */
function ticketCosts(query: TicketQuery, ledger: Ledger, find: FindRates) {
  try {
    const { project, ticket: id, snapshot, rateRevision } = query, asked = { project, ticket: id, snapshot, rateRevision }
    if (!Object.values(asked).every(text)) return 'unavailable'
    if (ledger.permits(project, 'usage:read') !== true) return 'forbidden'
    const position = positionOf(snapshot, ledger.db)
    if (position === undefined) return 'unavailable'

    // Every attempt that has a measurement or an assignment at this point.
    const names = prepare(ledger.db, `SELECT provider, run, attempt FROM assignments WHERE project=? AND position<=?
      UNION SELECT provider, run, attempt FROM measurements WHERE project=? AND position<=? ORDER BY provider, run, attempt`)
      .all(project, position, project, position) as Name[]
    const newest = prepare(ledger.db, `SELECT ticket, family, release, version FROM assignments WHERE attempt=? AND run=? AND project=? AND provider=? AND position<=?
      ORDER BY version DESC, position`)
    const read = (name: Name, claims: readonly Claim[]) => {
      const { provider, run, attempt } = name, gaps = new Set<string>()
      const [{ family, release }] = claims.length ? claims : [{ family: null, release: null }]
      const same = claims.every(claim => claim.family === family && claim.release === release)
      const model = same && family !== null && release !== null ? { provider, family, release } : null
      if (!model) gaps.add(same ? 'unknown model' : 'two models')
      // Each account is checked and priced alone, so none of them lends its evidence to another one.
      const accounts = [...Map.groupBy(measured(name, asked, position, ledger), row => row.account)].map(([account, usage]) => {
        const own = new Set(usage.flatMap(row => row.gaps)), cost = costs(usage, model, rateRevision, find, own)
        for (const gap of own) gaps.add(gap)
        return { account, usage, ...cost, gaps: [...own].sort() }
      })
      if (!accounts.length) gaps.add('no evidence')
      // Two tickets claim it, so its usage is certain for neither.
      const contested = new Set(claims.map(claim => claim.ticket)).size > 1
      if (contested) gaps.add('two tickets')
      return { provider, run, attempt, model, accounts, ...(contested ? { units: null, reported: null, estimate: null } : total(accounts)), gaps: [...gaps].sort() }
    }
    const attempts: ReturnType<typeof read>[] = [], unattributed: typeof attempts = []
    for (const { provider, run, attempt } of names) {
      const all = newest.all(attempt, run, project, provider, position) as Claim[], claims = all.filter(claim => claim.version === all[0].version)
      if (!claims.length) unattributed.push(read({ provider, run, attempt }, claims))
      else if (claims.some(claim => claim.ticket === id)) attempts.push(read({ provider, run, attempt }, claims))
    }
    // The grant can end while this reads.
    if (ledger.permits(project, 'usage:read') !== true) return 'forbidden'
    if (!attempts.length) return 'noRecord'
    const models = [...Map.groupBy(attempts, row => JSON.stringify(row.model)).values()].map(rows => ({ model: rows[0].model, attempts: rows.length, ...total(rows) }))
    return { ...asked, attempts, models, totals: total(attempts), unattributed, complete: attempts.every(row => !row.gaps.length) }
  } catch {
    return 'unavailable'
  }
}

/** Read-only usage queries scoped to an attempt or a ticket and a ledger snapshot. Only `currentAttempt` finds the snapshot itself. */
export const usage = { attempt, currentAttempt, ticketCosts }
