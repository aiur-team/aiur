import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { EnrollmentState, EnrollmentStore } from './enroll.ts'

const named = (id: string) => typeof id === 'string' && id.trim() !== '' && id.isWellFormed() && !id.includes('\0')

const schema = `
  CREATE TABLE IF NOT EXISTS device_enrollment (
    gateway TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, record TEXT NOT NULL,
    PRIMARY KEY(gateway, kind, name), CHECK(kind IN ('approvals','bindings','receipts')),
    CHECK(json_valid(record) AND json_extract(record, '$.gateway') IS gateway)
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS device_approval_winner
    ON device_enrollment(gateway, json_extract(record, '$.approvalRef')) WHERE kind = 'receipts';
`

function records(db: DatabaseSync, gateway: string) {
  const state: EnrollmentState = { approvals: new Map(), bindings: new Map(), receipts: new Map() }
  const read = db.prepare('SELECT name, record FROM device_enrollment WHERE gateway=? AND kind=?')
  read.setReturnArrays(false)
  const write = db.prepare(`INSERT INTO device_enrollment VALUES(?, ?, ?, ?)
    ON CONFLICT(gateway, kind, name) DO UPDATE SET record=excluded.record`)
  const kinds = ['approvals', 'bindings', 'receipts'] as const
  const before = {
    approvals: new Map<string, string>(), bindings: new Map<string, string>(), receipts: new Map<string, string>(),
  }
  for (const kind of kinds) {
    for (const { name, record } of read.all(gateway, kind)) {
      if (typeof name !== 'string' || typeof record !== 'string') throw Error('Unreadable enrollment')
      state[kind].set(name, JSON.parse(record))
      before[kind].set(name, record)
    }
  }

  // Leave unchanged records untouched, especially on receipt lookup.
  function save() {
    for (const kind of kinds) {
      const old = before[kind]
      for (const [name, row] of state[kind]) {
        const record = JSON.stringify(row)
        if (record !== old.get(name)) {
          if (!named(name) || (kind === 'receipts' && old.has(name))) throw Error('Invalid enrollment change')
          write.run(gateway, kind, name, record)
        }
        old.delete(name)
      }
      if (old.size) throw Error('Keep enrollment history')
    }
  }
  return { state, save }
}

/**
 * Commit approvals, bindings and receipts together for one gateway. Use synchronous trusted decisions.
 * @param db - Caller-owned SQLite connection shared through a durable file. Set a busy timeout for competing writers.
 * @param now - Trusted gateway clock in whole seconds, read under the writer lock.
 */
export function enrollmentStore(db: DatabaseSync, now: () => number): EnrollmentStore {
  return {
    transact(gateway, decide) {
      if (!named(gateway) || db.isTransaction) throw Error('Invalid enrollment transaction')
      db.exec('BEGIN IMMEDIATE')
      try {
        db.exec(schema)
        const { state, save } = records(db, gateway)
        const result = decide(state, now(), randomUUID)
        if (result instanceof Promise) {
          void result.catch(() => {})
          throw Error('Enrollment decisions must be synchronous')
        }
        save()
        db.exec('COMMIT')
        return result
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
    },
  }
}
