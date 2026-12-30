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
    'SELECT entry FROM observations WHERE stream=? AND seq=? ORDER BY revision').all(...split(key))
  return {
    get: key => rows(key).map(row => JSON.parse(String(row.entry))),
    set(key, history) {
      const entry = history.at(-1)!, identity = split(key)
      const prior = query(db, `SELECT position FROM observations WHERE stream=? AND seq=? AND revision<?
        ORDER BY revision DESC LIMIT 1`).get(...identity, entry.revision)
      db.prepare('INSERT INTO observations (stream, seq, revision, entry, corrects) VALUES (?, ?, ?, ?, ?)')
        .run(...identity, entry.revision, JSON.stringify(entry), prior?.position ?? null)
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

type FileKey = Pick<Trace, 'file' | 'fileEpoch'>

function fileKey({ file, fileEpoch }: FileKey) {
  for (const value of [file, fileEpoch]) {
    if (typeof value !== 'string' || !value.trim() || !value.isWellFormed()) throw new TypeError('missing file identity')
  }
  return Object.freeze({ file, fileEpoch })
}

/**
 * Read the committed byte offset and rejected line count together after a lost reply.
 * @param db - Supply a complete, committed view of the original journal. Deny reads instead of filtering rows or masking columns.
 * @param permits - Authorize this entire file generation before and after the read.
 * @returns Null if no page was committed. A zero count covers only this prefix, never other files.
 * @throws If access ends or the store cannot supply a consistent prefix.
 */
export function importSummary(source: FileKey, db: DatabaseSync, permits: (key: Readonly<FileKey>) => boolean) {
  const key = fileKey(source)
  const authorize = () => {
    try { if (permits(key) === true) return } catch { /* Unavailable grant. */ }
    throw new Error('not authorized')
  }
  authorize()
  const row = query(db, `SELECT i.offset, COUNT(r.file) AS matched, COUNT(r.offset) AS rejected,
    MIN(r.offset) AS first, MAX(r.offset) AS last
    FROM imports i LEFT JOIN rejected r ON i.file=r.file AND i.epoch=r.epoch
    WHERE i.file=? AND i.epoch=? GROUP BY i.offset`).get(key.file, key.fileEpoch)
  authorize()
  if (!row) return null
  const offset = Number(row.offset), rejected = Number(row.rejected)
  if (!validPosition(offset) || offset === 0 || !validPosition(rejected) || row.matched !== row.rejected ||
      (rejected && (Number(row.first) < 0 || Number(row.last) >= offset))) throw new Error('unusable position')
  return { offset, rejected }
}

/**
 * Import one page of complete JSON lines, committing observations, rejections and the offset together.
 * An unterminated line stays unread. Increase `most` if a single line fills the page without a newline.
 */
export async function importTrace(trace: Trace, db: DatabaseSync, most: number) {
  const { file, fileEpoch } = fileKey(trace)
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

type Stream = Pick<Observation, 'scope' | 'source' | 'epoch'>
type Cut = {
  through: number | 'latest'
  permits: (stream: Required<Stream>, through: number | 'latest') => boolean
}
const validPosition = (n: number) => Number.isSafeInteger(n) && n >= 0

function atCut<T>(stream: Stream, db: DatabaseSync, cut: Cut | undefined, read: (key: string, ceiling: number) => T) {
  const { scope: { project, run, attempt }, source, epoch } = stream
  const key = JSON.stringify([project, run, attempt, source, epoch])
  if (cut === undefined) return read(key, Number.MAX_SAFE_INTEGER)
  const { through, permits } = cut
  if (through !== 'latest' && !validPosition(through)) throw new TypeError('invalid position')
  if (!source || ![project, run, attempt, source, epoch].every(s => typeof s === 'string' && s.trim()))
    throw new TypeError('invalid stream')
  const who = Object.freeze({ scope: Object.freeze({ project, run, attempt }), source, epoch })
  const allowed = () => {
    try { return permits(who, through) === true } catch { return false }
  }
  if (!allowed()) throw new Error('not authorized')
  // A rebuilt or lagging journal may end earlier or have a different stream at this position.
  if (through !== 'latest' && through !== 0 &&
    !query(db, 'SELECT 1 FROM observations WHERE stream=? AND position=?').get(key, through)) {
    throw new RangeError('position unavailable')
  }
  const result = read(key, through === 'latest' ? Number.MAX_SAFE_INTEGER : through)
  if (!allowed()) throw new Error('not authorized')
  return result
}

/**
 * Read one page of journal coordinates for the owner's original records. No payload or file reference.
 * Positions belong to this journal. Keep them with the owner. A missing saved position fails the read.
 * @param page - Authorize the full prefix on every read. Start after zero with through 'latest',
 * then keep the returned through and advance after to the last returned position. Stop on an empty page.
 * @returns The last visible position in this stream (zero if empty) and at most limit revisions in commit order.
 */
export function tracePositions(stream: Stream, db: DatabaseSync, page: Cut & { after: number, limit: number }) {
  const { after, limit } = page
  if (!validPosition(after) || !validPosition(limit) || limit === 0) throw new TypeError('invalid page')
  return atCut(stream, db, page, (key, ceiling) => {
    if (after > ceiling) throw new TypeError('invalid page')
    // Walk the position primary key. The stream index orders by sequence and sorts the entire prefix per page.
    const through = Number(query(db, 'SELECT max(position) AS last FROM observations NOT INDEXED WHERE stream=? AND position<=?')
      .get(key, ceiling)?.last ?? 0)
    const rows = query(db, `SELECT position, seq, revision FROM observations NOT INDEXED
      WHERE stream=? AND position>? AND position<=? ORDER BY position LIMIT ?`)
      .all(key, after, through, limit).map(row => ({
        position: Number(row.position), seq: Number(row.seq), revision: Number(row.revision),
      }))
    return { through, rows }
  })
}

/**
 * Report distinct sequences and internal gaps for one stream, or `null` if none were observed.
 * Only the producer can establish completeness outside the first and last known positions.
 * @param cut - Authorize a saved journal position. Omit only for the caller's preauthorized current stream.
 */
export function coverage(stream: Stream, db: DatabaseSync, cut?: Cut) {
  return atCut(stream, db, cut, (key, ceiling) => {
    const rows = query(db, 'SELECT DISTINCT seq FROM observations WHERE stream=? AND position<=? ORDER BY seq')
    const gaps: { from: number, to: number }[] = []
    let first = 0, last = 0, events = 0
    for (const row of rows.iterate(key, ceiling)) {
      const seq = Number(row.seq)
      if (!events) first = seq
      else if (seq > last + 1) gaps.push({ from: last + 1, to: seq - 1 })
      last = seq
      events++
    }
    return events ? { first, last, events, gaps } : null
  })
}
