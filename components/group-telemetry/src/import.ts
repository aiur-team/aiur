import type { DatabaseSync } from 'node:sqlite'
import { observe, type Observation, type Store } from './observe.ts'

/** One JSON observation with its payload encoded as text. */
export type Line = Omit<Observation, 'bytes'> & { data: string }
/** A readable trace identified by file and generation so replacement starts at a new cursor. */
export type Trace = {
  file: string
  // Changes when the file is replaced, so an old position is never reused.
  fileEpoch: string
  /** Read up to `most` bytes at this offset, returning an empty page at the current end. */
  read(offset: number, most: number): Promise<Uint8Array>
}

function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS imports (
        file TEXT, epoch TEXT, offset INTEGER NOT NULL, PRIMARY KEY (file, epoch)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS rejected (
        file TEXT, epoch TEXT, offset INTEGER, reason TEXT NOT NULL, PRIMARY KEY (file, epoch, offset)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS observations (
        position INTEGER PRIMARY KEY, stream TEXT NOT NULL, seq INTEGER NOT NULL, revision INTEGER NOT NULL,
        entry TEXT NOT NULL, corrects INTEGER REFERENCES observations, UNIQUE (stream, seq, revision)
      ) STRICT`)
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

function query(db: DatabaseSync, sql: string) {
  const statement = db.prepare(sql)
  statement.setReturnArrays(false)
  statement.setReadBigInts(false)
  return statement
}

// A correction gets its own position and points back. Nothing is rewritten.
function journal(db: DatabaseSync): Pick<Store, 'get' | 'set'> {
  const split = (key: string) => {
    const parts = JSON.parse(key) as unknown[], seq = Number(parts.pop())
    return [JSON.stringify(parts), seq] as const
  }
  const rows = (key: string) => query(db,
    'SELECT position, entry FROM observations WHERE stream=? AND seq=? ORDER BY revision').all(...split(key))
  return {
    get: key => rows(key).map(row => JSON.parse(String(row.entry))),
    set(key, history) {
      const entry = history.at(-1)!, corrects = rows(key).at(-1)?.position ?? null
      db.prepare('INSERT INTO observations (stream, seq, revision, entry, corrects) VALUES (?, ?, ?, ?, ?)')
        .run(...split(key), entry.revision, JSON.stringify(entry), corrects)
      return this as Store
    },
  }
}

function add(line: Uint8Array, store: Pick<Store, 'get' | 'set'>) {
  let event: Line
  try {
    event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(line))
    // Encoding replaces broken Unicode, so two different texts could match.
    if (typeof event?.data !== 'string' || !event.data.isWellFormed()) return 'malformed'
  } catch { return 'malformed' }
  const status = observe({ ...event, bytes: new TextEncoder().encode(event.data) }, store)
  // Undo the whole page. Its lines are read again from the same position.
  if (status === 'unavailable') throw new Error('store unavailable')
  return status
}

/**
 * Import one page of complete JSON lines, committing observations, rejections and the offset together.
 * An unterminated line stays unread. Increase `most` if a single line fills the page without a newline.
 */
export async function importTrace(trace: Trace, db: DatabaseSync, most: number) {
  const { file, fileEpoch } = trace
  for (const value of [file, fileEpoch]) {
    if (typeof value !== 'string' || !value.trim() || !value.isWellFormed()) throw new TypeError('missing file identity')
  }
  if (!Number.isSafeInteger(most) || most < 1) throw new TypeError('invalid page size')

  // A damaged position could skip lines, so stop instead of guessing.
  const position = (offset: number) => {
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('unusable position')
    return offset
  }
  const saved = () => position(Number(query(db, 'SELECT offset FROM imports WHERE file=? AND epoch=?')
    .get(file, fileEpoch)?.offset ?? 0))
  const from = transaction(db, saved), counts = { inserted: 0, superseded: 0, duplicate: 0, rejected: 0 }
  const page = await trace.read(from, most)
  if (page.length > most) throw new Error('page larger than requested')
  const end = page.lastIndexOf(10) + 1
  if (!end) return { state: page.length === most ? 'oversized' as const : 'waiting' as const, offset: from, ...counts }

  const next = position(from + end)
  return transaction(db, () => {
    // Another importer saved this page first.
    if (saved() !== from) return { state: 'moved' as const, offset: saved(), ...counts }
    const store = journal(db)
    for (let start = 0; start < end;) {
      const stop = page.indexOf(10, start), status = add(page.subarray(start, stop), store)
      if (status === 'inserted' || status === 'superseded' || status === 'duplicate') counts[status]++
      else {
        // A bad line stays bad, so note where it is and go on.
        counts.rejected++
        db.prepare('INSERT INTO rejected VALUES (?, ?, ?, ?)').run(file, fileEpoch, from + start, status)
      }
      start = stop + 1
    }
    db.prepare('INSERT INTO imports VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET offset = excluded.offset')
      .run(file, fileEpoch, next)
    return { state: 'imported' as const, offset: next, ...counts }
  })
}

/**
 * Report distinct sequences and internal gaps for one stream, or `null` if none were observed.
 * Only the producer can establish completeness outside the first and last known positions.
 */
export function coverage(stream: Pick<Observation, 'scope' | 'source' | 'epoch'>, db: DatabaseSync) {
  const { scope: { project, run, attempt }, source, epoch } = stream
  const rows = query(db, `SELECT seq, lead(seq) OVER (ORDER BY seq) AS next FROM
    (SELECT DISTINCT seq FROM observations WHERE stream=?) ORDER BY seq`)
    .all(JSON.stringify([project, run, attempt, source, epoch])) as { seq: number, next: number | null }[]
  if (!rows.length) return null
  return {
    first: rows[0].seq, last: rows.at(-1)!.seq, events: rows.length,
    gaps: rows.flatMap(({ seq, next }) => next !== null && next > seq + 1 ? [{ from: seq + 1, to: next - 1 }] : []),
  }
}
