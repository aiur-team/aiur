import type { DatabaseSync } from 'node:sqlite'
import type { ReserveRequest, SettleRequest, SettleResult } from './quote.ts'

type Scope = Pick<ReserveRequest, 'project' | 'provider' | 'run' | 'attempt' | 'account' | 'unit'>
type Measurement = Scope & { usageRef: string, snapshot: string, actual: string, complete: true }

/**
 * Trusted synchronous reads at the writer. Resolve the original terminal receipt and the current
 * authorized Usage Ledger snapshot covering that stop. Never let a caller pick an earlier snapshot.
 */
export type SettlementSource = {
  stop(limitRef: string): (Scope & { limitRef: string, stopReceipt: string, stopped: boolean }) | undefined
  currentUsage(limitRef: string, stopReceipt: string): Measurement | { complete: false } | 'unavailable' | 'forbidden'
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' &&
  value.isWellFormed() && !value.includes('\0')
const units = (value: unknown): value is string => typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)
const fields = ['project', 'provider', 'run', 'attempt', 'account', 'unit'] as const

function prepare(db: DatabaseSync, sql: string) {
  const statement = db.prepare(sql)
  statement.setReturnArrays(false)
  statement.setReadBigInts(false)
  return statement
}

function readEvidence(r: SettleRequest, scope: Scope, source: SettlementSource) {
  const stop = source.stop(r.limitRef)
  if (!stop || stop.stopped !== true) return 'uncertain'
  if (stop.limitRef !== r.limitRef || stop.stopReceipt !== r.stopReceipt ||
      fields.some(field => stop[field] !== scope[field])) return 'conflict'
  const usage = source.currentUsage(r.limitRef, r.stopReceipt)
  if (!usage || typeof usage !== 'object' || usage.complete !== true) return 'uncertain'
  if (usage.usageRef !== r.usageRef || fields.some(field => usage[field] !== scope[field])) return 'conflict'
  const { actual, snapshot } = usage
  if (!units(actual) || !text(snapshot)) return 'uncertain'
  return { actual: BigInt(actual), snapshot }
}

// Every charge belongs to the original exposure rows. Only a window still current can lose headroom.
function debit(db: DatabaseSync, limitRef: string, request: ReserveRequest, delta: bigint, correction: boolean) {
  const original = prepare(db, `SELECT x.pool, x.name, w.name AS current, w.available, w.unit, w.account, w.project, w.provider, w.initiative
    FROM spend_exposure x LEFT JOIN spend_windows w USING (pool) WHERE x.limitRef=?`).all(limitRef)
  const names = new Set(request.windows)
  if (!names.size || original.length !== names.size) return 'uncertain'
  const pending = prepare(db, `SELECT held, unit FROM spend_exposure JOIN spend_holds USING (limitRef)
    WHERE pool=? AND open=1 AND limitRef<>?`)
  const update = prepare(db, 'UPDATE spend_windows SET available=? WHERE pool=? AND name=?')
  let blocked = false
  for (const row of original) {
    const { pool, name, current, available, unit } = row
    if (!text(pool) || !text(name) || !names.delete(name)) return 'uncertain'
    if (!text(current) && !(correction && current === null)) return 'uncertain'
    if (name !== current) {
      // A late increase may consume funds already reused before reset. The old headroom is unavailable.
      if (correction && delta > 0n) blocked = true
      continue
    }
    if (unit !== request.unit || !units(available)) return 'uncertain'
    const selectors = ['account', 'project', 'provider', 'initiative'] as const
    if (selectors.some(field => row[field] !== null && row[field] !== request[field])) return 'uncertain'
    const left = BigInt(available) - delta
    let committed = 0n
    for (const other of pending.iterate(pool, limitRef)) {
      if (other.unit !== unit || !units(other.held)) return 'uncertain'
      committed += BigInt(other.held)
    }
    if (left < committed) blocked = true
    if (update.run(left < 0n ? '0' : String(left), pool, name).changes !== 1) return 'uncertain'
  }
  return blocked
}

function receipt(charged: bigint, held: bigint) {
  return { charged: String(charged), released: String(charged < held ? held - charged : 0n) }
}

function post(r: SettleRequest, db: DatabaseSync, source: SettlementSource): SettleResult | 'disputed' {
  const hold = prepare(db, 'SELECT request, account, held, open FROM spend_holds WHERE limitRef=?').get(r.limitRef)
  if (!hold) return 'conflict'
  if (!text(hold.request) || !text(hold.account) || !units(hold.held)) return 'uncertain'
  const request: ReserveRequest = { ...JSON.parse(hold.request), account: hold.account }
  const held = BigInt(hold.held)
  db.exec(`CREATE TABLE IF NOT EXISTS spend_settlements (
    position INTEGER PRIMARY KEY, limitRef TEXT NOT NULL REFERENCES spend_holds(limitRef), stopReceipt TEXT NOT NULL,
    usageRef TEXT UNIQUE NOT NULL, snapshot TEXT NOT NULL, reported TEXT NOT NULL, charged TEXT NOT NULL,
    delta TEXT NOT NULL, blocked INTEGER NOT NULL, UNIQUE (limitRef, snapshot)
  ) STRICT`)
  const previous = prepare(db, 'SELECT * FROM spend_settlements WHERE limitRef=? ORDER BY position DESC LIMIT 1').get(r.limitRef)
  if (hold.open !== (previous ? 0 : 1)) return 'conflict'
  let prior = 0n
  if (previous) {
    if (previous.stopReceipt !== r.stopReceipt || !units(previous.charged)) return 'conflict'
    prior = BigInt(previous.charged)
    if (previous.usageRef === r.usageRef) {
      return previous.reported === previous.charged ? receipt(prior, held) : 'conflict'
    }
  }
  if (prepare(db, 'SELECT 1 FROM spend_settlements WHERE usageRef=?').get(r.usageRef)) return 'conflict'
  const reading = readEvidence(r, request, source)
  if (typeof reading === 'string') return reading

  // A lower correction cannot restore capacity without an owner's decision.
  const lower = reading.actual < prior
  const delta = lower ? 0n : reading.actual - prior
  const blocked = lower || debit(db, r.limitRef, request, delta, !!previous)
  if (blocked === 'uncertain') return blocked
  const charged = prior + delta
  const dispute = blocked || charged > held
  if (dispute && prepare(db, 'UPDATE spend_policy SET accepting=0 WHERE id=1').run().changes !== 1) return 'uncertain'
  if (!previous && prepare(db, 'UPDATE spend_holds SET open=0 WHERE limitRef=? AND open=1').run(r.limitRef).changes !== 1)
    return 'uncertain'
  const saved = prepare(db, `INSERT INTO spend_settlements (limitRef, stopReceipt, usageRef, snapshot, reported, charged, delta, blocked)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(r.limitRef, r.stopReceipt, r.usageRef, reading.snapshot, String(reading.actual),
      String(charged), String(delta), Number(dispute))
  if (saved.changes !== 1) return 'uncertain'
  return lower ? 'disputed' : receipt(charged, held)
}

/**
 * Charge one stopped attempt and retire its hold atomically. Incomplete evidence leaves the hold intact.
 * @param request - The original limit reference, terminal receipt and current usage reference.
 * @param db - The same shared writer as reserve, with no open transaction.
 * @param source - Trusted terminal and usage readers, independent of the submitted references.
 * @returns Cumulative charge and verified release in the original unit, or a refusal. Corrections
 * debit only the increase. A decrease, overrun or disputed capacity pauses new reservations.
 * Even a successful charge can set spend_policy.accepting to zero. Review blocked entries in
 * spend_settlements for any excess beyond the zero balance before resuming admissions.
 */
export function settle(request: SettleRequest, db: DatabaseSync | null, source: SettlementSource): SettleResult {
  if (!request) return 'uncertain'
  const { limitRef, usageRef, stopReceipt } = request
  if (![limitRef, usageRef, stopReceipt].every(text) || !db?.isOpen || db.isTransaction) return 'uncertain'
  try {
    db.exec('BEGIN IMMEDIATE')
    const result = post({ limitRef, usageRef, stopReceipt }, db, source)
    db.exec(result === 'uncertain' || result === 'conflict' ? 'ROLLBACK' : 'COMMIT')
    return result === 'disputed' ? 'conflict' : result
  } catch {
    if (db.isTransaction) db.exec('ROLLBACK')
    return 'uncertain'
  }
}
