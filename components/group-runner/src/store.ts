import type { DatabaseSync } from 'node:sqlite'
import { bindingFields, text, validAttemptKey } from './identity.ts'
import type { Saved, Store } from './session.ts'

function checked(key: string, state: Saved): Saved {
  if (state?.binding?.attempt !== key || !bindingFields.every(field => text(state.binding[field])) ||
      !Number.isSafeInteger(state.turns) || state.turns < 0 || typeof state.turnOpen !== 'boolean' ||
      !Array.isArray(state.delivered) || !state.delivered.every(text) ||
      (state.session !== undefined && !text(state.session))) throw Error('Invalid saved session')
  return state
}

/** @internal Decode a present session row. A missing row is a separate observation. */
export function decodeSession(attempt: string, state: unknown): Saved {
  if (typeof state !== 'string' || !validAttemptKey(attempt)) throw Error('Unreadable saved session')
  try {
    return checked(attempt, JSON.parse(state))
  } catch {
    // A native parser error can quote the session text.
    throw Error('Unreadable saved session')
  }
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
  const read = db.prepare('SELECT state FROM main.sessions WHERE attempt=?')
  return {
    transact(attempt, decide) {
      if (!validAttemptKey(attempt)) throw Error('Invalid session key')
      // A failed nested BEGIN must never roll back its caller's transaction.
      db.exec(mode === 'observe' ? 'BEGIN' : 'BEGIN IMMEDIATE')
      try {
        const row = read.get(attempt)
        const saved = row && decodeSession(attempt, row.state)
        const { result, save } = decide(saved)
        if (!db.isTransaction) throw Error('Lost session transaction')
        if (save !== undefined) {
          if (mode === 'observe') throw Error('Read-only session store')
          const state = JSON.stringify(checked(attempt, save))
          const write = db.prepare('INSERT INTO main.sessions(attempt, state) VALUES (?, ?) ' +
            'ON CONFLICT(attempt) DO UPDATE SET state=excluded.state')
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
