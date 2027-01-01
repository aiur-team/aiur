import type { DatabaseSync } from 'node:sqlite'
import { absentNow, busyTimeout, readCommitted } from './admission.ts'
import { bindingFields, text, validAttemptKey } from './identity.ts'
import type { ProgressEvent, Saved, Store } from './session.ts'

const optionalText = (value: unknown) => value === undefined || text(value)
const count = (value: number) => Number.isSafeInteger(value) && value >= 0

function progressRow(key: string, event: ProgressEvent) {
  return event?.attempt === key && text(event.eventId) && text(event.step) && optionalText(event.requestId) &&
    count(event.cursor) && count(event.observedMs) &&
    (event.percent === null || (count(event.percent) && event.percent <= 100))
}

// The list belongs to a turn that was counted. Runner never saves a digest twice.
function guideRow(turns: number, row: Saved['turnGuides']) {
  return !!row && count(row.turn) && row.turn > 0 && row.turn <= turns &&
    Array.isArray(row.digests) && row.digests.every(text) && new Set(row.digests).size === row.digests.length
}

function checked(key: string, state: Saved): Saved {
  if (state?.binding?.attempt !== key || !bindingFields.every(field => text(state.binding[field])) ||
      ![state.binding.generation, state.binding.effort, state.binding.funding, state.session, state.handle].every(optionalText) ||
      !count(state.turns) || typeof state.turnOpen !== 'boolean' ||
      !Array.isArray(state.delivered) || !state.delivered.every(text)) throw Error('Invalid saved session')

  const { retired, spent, deadlineMs, usageIntent, progress, turnGuides } = state
  if ((retired !== undefined && typeof retired !== 'boolean') ||
      (spent !== undefined && typeof spent !== 'string') ||
      (deadlineMs !== undefined && !count(deadlineMs)) ||
      (usageIntent !== undefined && ![usageIntent?.key, usageIntent?.ticket, usageIntent?.model].every(text)) ||
      (turnGuides !== undefined && !guideRow(state.turns, turnGuides)) ||
      (progress !== undefined && (!Array.isArray(progress) || !progress.every(row => progressRow(key, row))))) {
    throw Error('Invalid session metadata')
  }
  return state
}

function decodeSession(attempt: string, state: unknown): Saved {
  if (typeof state !== 'string' || !validAttemptKey(attempt)) throw Error('Unreadable saved session')
  try {
    return checked(attempt, JSON.parse(state))
  } catch {
    // A native parser error can quote the session text.
    throw Error('Unreadable saved session')
  }
}

function sessionReader(db: DatabaseSync) {
  const query = db.prepare('SELECT state FROM main.sessions WHERE attempt=?')
  query.setReturnArrays(false)
  return (attempt: string) => {
    const row = query.get(attempt)
    return row && decodeSession(attempt, row.state)
  }
}

/** @internal The final result check must see the saved session without waiting after a grant. */
export function savedNow(saved: Saved | undefined) {
  return { result: saved }
}

/**
 * Serialize a Runner decision on the host's private SQLite connection. Use a short bounded
 * lock timeout on that connection. A busy lock or a failed commit throws. Reconcile before retry.
 * @param db - A host-owned connection with no active transaction. Keep callbacks synchronous,
 * free of transaction commands and external effects. Add the host's own live owns check for coordinated work.
 * @param mode - Create the table once on a fresh file, reopen an existing table, or observe it
 * through a separate read-only connection. Reopening never recreates missing history.
 * @returns A store for openSession and recovery. The host retains the connection and closes it.
 */
export function sessionStore(db: DatabaseSync, mode: 'create' | 'reopen' | 'observe' = 'reopen'): Store {
  if (mode !== 'create' && mode !== 'reopen' && mode !== 'observe') throw Error('Unknown session store mode')
  if (mode === 'create') db.exec('CREATE TABLE main.sessions (attempt TEXT PRIMARY KEY, state TEXT NOT NULL) STRICT')
  const read = sessionReader(db)
  return {
    transact(attempt, decide) {
      if (!validAttemptKey(attempt)) throw Error('Invalid session key')
      const finalCheck = decide === absentNow || decide === savedNow
      if (mode === 'observe' || finalCheck) {
        if (db.isTransaction) throw Error('Uncommitted session view')
        const saved = readCommitted(db, reader => reader === db ? read(attempt) : sessionReader(reader)(attempt),
          finalCheck ? 0 : busyTimeout(db))
        const { result, save } = decide(saved)
        if (save !== undefined) throw Error('Read-only session store')
        return result
      }
      // A failed nested BEGIN must never roll back its caller's transaction.
      db.exec('BEGIN IMMEDIATE')
      try {
        const { result, save } = decide(read(attempt))
        if (!db.isTransaction) throw Error('Lost session transaction')
        if (save !== undefined) {
          const state = JSON.stringify(checked(attempt, save))
          // JSON can turn array holes into null or replace a value through toJSON.
          decodeSession(attempt, state)
          const write = db.prepare('INSERT INTO main.sessions(attempt, state) VALUES (?, ?) ' +
            'ON CONFLICT(attempt) DO UPDATE SET state=excluded.state')
          write.setReadBigInts(false)
          if (write.run(attempt, state).changes !== 1) throw Error('Session was not saved')
        }
        db.exec('COMMIT')
        return result
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
    },
  }
}
