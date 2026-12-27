import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { quoteReservation, type ReserveRequest, type ReserveResult } from './quote.ts'

/**
 * Install once at the common writer. Only the owner publishes policy, grants and windows together.
 * Bind each approved alias to its canonical account and effective ceiling. Increase the policy revision
 * when a scope or grant changes. The window count covers the entire published policy.
 * Give each reset a new window name. Retain pools through the correction period. Available excludes
 * settled charges but includes open holds. A null selector matches all values for that scope.
 */
export const spendSchema: string = `
  CREATE TABLE spend_policy (
    id INTEGER PRIMARY KEY CHECK (id = 1), revision TEXT NOT NULL, accepting INTEGER NOT NULL, windowCount INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE spend_grants (
    project TEXT NOT NULL, provider TEXT NOT NULL, run TEXT NOT NULL, attempt TEXT NOT NULL, alias TEXT NOT NULL,
    account TEXT NOT NULL, initiative TEXT NOT NULL, policyRev TEXT NOT NULL, enforcementRef TEXT NOT NULL,
    unit TEXT NOT NULL, ceiling TEXT NOT NULL, enforcement TEXT NOT NULL, includedOnly INTEGER NOT NULL, overage TEXT,
    PRIMARY KEY (project, run, attempt)
  ) STRICT;
  CREATE TABLE spend_windows (
    pool TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, policyRev TEXT NOT NULL, unit TEXT NOT NULL, available TEXT,
    account TEXT, project TEXT, provider TEXT, initiative TEXT
  ) STRICT;
  CREATE TABLE spend_holds (
    key TEXT PRIMARY KEY, limitRef TEXT UNIQUE NOT NULL, project TEXT NOT NULL, run TEXT NOT NULL, attempt TEXT NOT NULL,
    account TEXT NOT NULL, unit TEXT NOT NULL, held TEXT NOT NULL, request TEXT NOT NULL, open INTEGER NOT NULL DEFAULT 1 CHECK (open IN (0, 1)),
    UNIQUE (project, run, attempt)
  ) STRICT;
  CREATE TABLE spend_exposure (
    pool TEXT NOT NULL, limitRef TEXT NOT NULL REFERENCES spend_holds(limitRef), name TEXT NOT NULL,
    PRIMARY KEY (pool, limitRef)
  ) STRICT;`

const named = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' &&
  value.isWellFormed() && !value.includes('\0')
const units = (value: unknown): value is string => typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)

type Window = { pool: string, name: string, unit: string, left: string }

function prepare(db: DatabaseSync, sql: string) {
  const statement = db.prepare(sql)
  statement.setReturnArrays(false)
  statement.setReadBigInts(false)
  return statement
}

function remainingWindows(r: ReserveRequest, account: string, db: DatabaseSync):
  Window[] | 'stale' | 'unenforceable' | 'unavailable' {
  const applicable = prepare(db, `SELECT pool, name, policyRev, unit, available FROM spend_windows
    WHERE (account IS NULL OR account=?) AND (project IS NULL OR project=?)
      AND (provider IS NULL OR provider=?) AND (initiative IS NULL OR initiative=?)`)
    .all(account, r.project, r.provider, r.initiative)
  const names = new Set(r.windows)
  if (!names.size || names.size !== r.windows.length || names.size !== applicable.length) return 'stale'
  // Keep charging open holds against their stable pool across resets, regardless of alias or project.
  const exposure = prepare(db, `SELECT held, unit FROM spend_exposure JOIN spend_holds USING (limitRef)
    WHERE pool=? AND open=1`)
  const windows: Window[] = []
  for (const { pool, name, policyRev, unit, available } of applicable) {
    if (!named(pool) || !named(name) || !names.has(name) || policyRev !== r.policyRev) return 'stale'
    if (unit !== r.unit) return 'unenforceable'
    if (!units(available)) return 'unavailable'
    let left = BigInt(available)
    for (const hold of exposure.iterate(pool)) {
      if (hold.unit !== unit || !units(hold.held)) return 'unavailable'
      left -= BigInt(hold.held)
    }
    windows.push({ name, unit, left: left < 0n ? '0' : String(left), pool })
  }
  return windows
}

function underLock(r: ReserveRequest, db: DatabaseSync): ReserveResult {
  const binding = JSON.stringify(r)
  const saved = prepare(db, 'SELECT request, open, limitRef, held FROM spend_holds WHERE key=?').get(r.key)
  if (saved) {
    if (saved.request !== binding) return 'conflict'
    if (saved.open !== 1) return 'stale'
    if (!named(saved.limitRef) || saved.held !== r.ceiling) return 'unavailable'
    return { limitRef: saved.limitRef, held: r.ceiling }
  }
  const attempt = [r.project, r.run, r.attempt]
  if (prepare(db, 'SELECT 1 FROM spend_holds WHERE project=? AND run=? AND attempt=?').get(...attempt)) return 'conflict'

  const policy = prepare(db, `SELECT revision, accepting, windowCount, (SELECT count(*) FROM spend_windows) AS present
    FROM spend_policy WHERE id=1`).get()
  if (!policy || policy.accepting !== 1 || policy.revision !== r.policyRev || policy.windowCount !== policy.present) return 'stale'
  const grant = prepare(db, `SELECT account, enforcement, includedOnly, overage, unit, ceiling, enforcementRef
    FROM spend_grants WHERE project=? AND run=? AND attempt=? AND provider=? AND alias=? AND initiative=? AND policyRev=?`)
    .get(...attempt, r.provider, r.account, r.initiative, r.policyRev)
  if (!grant || !named(grant.account)) return 'stale'
  if (grant.enforcement !== 'verified' || grant.unit !== r.unit || grant.ceiling !== r.ceiling ||
      grant.enforcementRef !== r.enforcementRef || (grant.includedOnly !== 0 && grant.includedOnly !== 1)) return 'unenforceable'

  const windows = remainingWindows(r, grant.account, db)
  if (typeof windows === 'string') return windows
  const quote = quoteReservation({ amount: r.ceiling, unit: r.unit, includedOnly: grant.includedOnly === 1 },
    { windows, enforcement: grant.enforcement, overage: grant.overage === 'blocked' ? 'blocked' : 'unknown' })
  if (!quote.fits) return quote.because.every(reason => reason.reason === 'exhausted') ? 'exhausted' : 'unenforceable'

  const limitRef = randomUUID()
  const hold = prepare(db, `INSERT INTO spend_holds (key, limitRef, project, run, attempt, account, unit, held, request)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(r.key, limitRef, ...attempt, grant.account, r.unit, r.ceiling, binding)
  if (hold.changes !== 1) return 'unavailable'
  const record = prepare(db, 'INSERT INTO spend_exposure (pool, limitRef, name) VALUES (?, ?, ?)')
  for (const { pool, name } of windows) {
    if (record.run(pool, limitRef, name).changes !== 1) return 'unavailable'
  }
  return { limitRef, held: r.ceiling }
}

/**
 * Reserve an exact enforceable ceiling in every applicable pool, or recover the original open receipt.
 * @param request - One attempt and its expected window names. Order has no meaning.
 * @param db - The shared owner's connection with no open transaction, or null if offline.
 * @returns A refusal or a committed hold. Even a replay needs current launch authority before dispatch.
 */
export function reserve(request: ReserveRequest, db: DatabaseSync | null): ReserveResult {
  if (!request) return 'stale'
  const { key, project, provider, run, attempt, account, initiative, policyRev, enforcementRef, unit, ceiling, windows } = request
  if (![key, project, provider, run, attempt, account, initiative, policyRev].every(named) || !Array.isArray(windows)) return 'stale'
  if (!named(enforcementRef) || !named(unit) || !units(ceiling) || ceiling === '0') return 'unenforceable'
  const listed = [...windows]
  if (!listed.every(named)) return 'stale'
  const r = { key, project, provider, run, attempt, account, initiative, policyRev, enforcementRef, unit, ceiling, windows: listed.sort() }
  if (!db?.isOpen || db.isTransaction) return 'unavailable'
  try {
    db.exec('BEGIN IMMEDIATE')
    const result = underLock(r, db)
    db.exec(typeof result === 'string' ? 'ROLLBACK' : 'COMMIT')
    return result
  } catch {
    if (db.isTransaction) db.exec('ROLLBACK')
    return 'unavailable'
  }
}
