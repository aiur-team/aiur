import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Fact, Stored } from './topics.ts'

function rowQuery(db: DatabaseSync, sql: string) {
  const statement = db.prepare(sql)
  statement.setReturnArrays(false)
  statement.setReadBigInts(false)
  return statement
}

/**
 * Commit a fact and its sequence before delivery, retaining the newest `keep` facts per stream.
 * Only retained IDs can be recognized as duplicates or conflicts. Sequences are never reused.
 * Use a caller-owned journal with a busy timeout and no open transaction.
 * @param guard - For project publishers, also bind the reference. Confirm current access right before
 * commit or releasing an existing receipt. A lookup cannot append, even when the fact expired.
 */
export function appendFact(fact: Fact, db: DatabaseSync, keep: number,
  guard?: { mode: 'first' | 'lookup', current(): boolean }):
  Stored | 'conflict' | 'unavailable' {
  if (!Number.isSafeInteger(keep) || keep < 1) throw new TypeError('invalid keep')
  const { project, origin, topic, eventId, digest, ref } = fact
  for (const [key, value] of Object.entries({ project, origin, topic, eventId, digest, ref })) {
    // SQLite replaces broken Unicode, which could make two IDs look the same.
    if (typeof value !== 'string' || !value.trim() || !value.isWellFormed()) throw new TypeError('invalid ' + key)
  }
  // The caller could still undo its own transaction after listeners heard.
  if (db.isTransaction) return 'unavailable'

  const current = () => guard === undefined || guard.current() === true
  function existing(): Stored | 'conflict' | undefined {
    const saved = rowQuery(db, `SELECT generation, sequence, digest, ref FROM streams JOIN facts USING (generation)
      WHERE project=? AND origin=? AND topic=? AND event=?`).get(project, origin, topic, eventId)
    if (!saved) return
    if (saved.digest !== digest || guard && saved.ref !== ref) return 'conflict'
    return { streamGeneration: String(saved.generation), sequence: Number(saved.sequence), duplicate: true }
  }

  if (guard && guard.mode !== 'first') {
    try {
      const found = existing()
      return found && guard.mode === 'lookup' && current() ? found : 'unavailable'
    } catch { return 'unavailable' }
  }

  try {
    // Take the write lock first, so a racing relay sees this fact or waits.
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS streams (
        generation TEXT PRIMARY KEY, project TEXT NOT NULL, origin TEXT NOT NULL, topic TEXT NOT NULL,
        last INTEGER NOT NULL, UNIQUE (project, origin, topic)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS facts (
        generation TEXT NOT NULL, sequence INTEGER NOT NULL, event TEXT NOT NULL,
        digest TEXT NOT NULL, ref TEXT NOT NULL,
        PRIMARY KEY (generation, sequence), UNIQUE (generation, event)
      ) STRICT`)
    const saved = existing()
    if (saved) {
      db.exec('ROLLBACK')
      return current() ? saved : 'unavailable'
    }

    const next = rowQuery(db, `INSERT INTO streams VALUES (?, ?, ?, ?, 1)
      ON CONFLICT (project, origin, topic) DO UPDATE SET last = last + 1
      RETURNING generation, last`).get(randomUUID(), project, origin, topic)!
    const streamGeneration = String(next.generation), sequence = Number(next.last)
    db.prepare('INSERT INTO facts VALUES (?, ?, ?, ?, ?)').run(streamGeneration, sequence, eventId, digest, ref)
    db.prepare('DELETE FROM facts WHERE generation=? AND sequence<=?').run(streamGeneration, sequence - keep)
    if (!current()) {
      db.exec('ROLLBACK')
      return 'unavailable'
    }
    db.exec('COMMIT')
    return { streamGeneration, sequence, duplicate: false }
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    // SQLITE_BUSY. Nothing was saved, so the publisher can retry the same fact.
    if (((error as { errcode?: number }).errcode ?? 0) % 256 === 5) return 'unavailable'
    throw error
  }
}
