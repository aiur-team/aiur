import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { readCommitted } from './admission.ts'
import { encodeAdmission, storedText, text, validAdmission, validAttemptKey, type Admission } from './identity.ts'

type Scope = { work: string, generation: string, child: string }
type Intent = { key: string, intentDigest: string, coordinated?: Scope }
type Binding = {
  attempt: string
  payload: Admission
  grant?: Scope & {
    attempt: string, owned: boolean, holdsClear?: boolean, host: boolean, spend: boolean
  }
}

function admissionDigest(binding: Binding) {
  if (!binding?.payload) return
  const { inputHash, revision, deadlineMs, limitRef } = binding.payload
  const payload = { inputHash, revision, deadlineMs, limitRef }
  if (validAdmission(payload)) return encodeAdmission(payload)
}

function encodeScope(coordinated: Scope | undefined) {
  if (coordinated === undefined) return null
  const fields = [coordinated?.work, coordinated?.generation, coordinated?.child]
  if (fields.every(text)) return JSON.stringify(fields)
}

/**
 * Read the exact reservation without admitting, starting or contacting a worker.
 * @param db - The current, continuously trusted store. The host must authorize and serialize
 * recovery with launches. A restored copy cannot exclude admission in the original store.
 * @param binding - Original attempt and proposed payload. Launch grants do not prove past admission.
 * @returns An unbound reservation, the same bound admission, or unknown. No result authorizes
 * a start or releases a slot. Reconcile with the original worker and keep the slot until
 * future starts are fenced and the original process tree is empty.
 */
export function inspectAdmission(intent: Intent, db: DatabaseSync, binding: Binding): 'reserved' | 'admitted' | 'unknown' {
  try {
    const { key, intentDigest, coordinated } = intent
    const scope = encodeScope(coordinated), digest = admissionDigest(binding)
    const attempt = binding?.attempt
    if (!validAttemptKey(key) || !storedText(intentDigest) || scope === undefined ||
        !validAttemptKey(attempt) || !digest || db.isTransaction !== false) return 'unknown'
    return readCommitted(db, reader => {
      const statement = reader.prepare(`SELECT CASE WHEN binding IS NULL THEN 'reserved'
          WHEN binding=? THEN 'admitted' ELSE 'unknown' END AS status
        FROM main.attempts WHERE key=? AND intent=? AND scope IS ? AND attempt=?`)
      statement.setReturnArrays(false)
      const status = statement.get(digest, key, intentDigest, scope, attempt)?.status
      return status === 'admitted' || status === 'reserved' ? status : 'unknown'
    })
  } catch { return 'unknown' }
}

/**
 * Reserve an attempt by intent or bind its first admission.
 * @param db - One trusted database per project and authority.
 * @param binding - Exact reservation, input and current grants for admission.
 * @returns Only a new admission permits a start. A receipt alone cannot confirm launch.
 */
export function reserveAttempt(intent: Intent, db: DatabaseSync, binding?: Binding):
  { attempt: string, admitted?: boolean } | 'conflict' | 'denied' {
  const { key, intentDigest, coordinated } = intent
  if (!validAttemptKey(key) || !storedText(intentDigest) || db.isTransaction) return 'denied'
  const scope = encodeScope(coordinated)
  if (scope === undefined) return 'denied'
  const digest = binding === undefined ? null : admissionDigest(binding)
  if (digest === undefined) return 'denied'

  db.exec(`CREATE TABLE IF NOT EXISTS attempts (
    key TEXT PRIMARY KEY, intent TEXT NOT NULL, scope TEXT UNIQUE,
    attempt TEXT UNIQUE NOT NULL, binding TEXT
  ) STRICT`)
  if (digest === null) {
    db.prepare('INSERT INTO attempts VALUES (?, ?, ?, ?, NULL) ON CONFLICT DO NOTHING')
      .run(key, intentDigest, scope, randomUUID())
  }
  const lookup = db.prepare('SELECT attempt, binding FROM attempts WHERE key=? AND intent=? AND scope IS ?')
  lookup.setReturnArrays(false)
  const row = lookup.get(key, intentDigest, scope)
  if (!row || typeof row.attempt !== 'string') return 'conflict'
  const attempt = row.attempt
  if (digest === null) return { attempt }
  if (binding?.attempt !== attempt) return 'conflict'

  const { grant } = binding
  // A lost reply must find the saved admission, even if a grant changed since.
  if (row.binding !== null) return row.binding === digest ? { attempt, admitted: false } : 'conflict'
  if (coordinated && (!grant || grant.attempt !== attempt || grant.work !== coordinated.work ||
      grant.generation !== coordinated.generation || grant.child !== coordinated.child ||
      grant.owned !== true || grant.holdsClear !== true || grant.host !== true || grant.spend !== true)) {
    return 'denied'
  }

  // Only the first conditional update can win. A lost reply permits lookup,
  // never another admission, even when the entire payload is identical.
  const update = db.prepare('UPDATE attempts SET binding=? WHERE attempt=? AND binding IS NULL')
  update.setReadBigInts(false)
  if (update.run(digest, attempt).changes === 1) return { attempt, admitted: true }
  const saved = db.prepare('SELECT binding FROM attempts WHERE attempt=?')
  saved.setReturnArrays(false)
  return saved.get(attempt)?.binding === digest ? { attempt, admitted: false } : 'conflict'
}
