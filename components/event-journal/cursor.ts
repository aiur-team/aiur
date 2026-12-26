import type { DatabaseSync } from 'node:sqlite'
import type { Fact, Filter } from './topics.ts'

type Cursor = { streamGeneration: string, sequence: number }
type Page = { events: Fact[], streamGeneration: string, through: number }
type Gap = { gap: { streamGeneration: string, oldest: number } }

const most = 1000

// SQLite replaces broken Unicode, which could turn one stream's name into another's.
const named = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

// Reads the journal that appendFact writes. `after` is the last position the
// caller applied, or null to start at the first fact. After a gap, resume just
// before `oldest`, but only once the caller has fetched the current state from
// the source. Take the gap first, so a change during that fetch is still read.
// `allowed` checks current access.
export function read(request: Filter & { after: Cursor | null, limit: number }, db: DatabaseSync | undefined,
  allowed: (stream: Filter) => boolean): Page | Gap | 'corrupt' | 'liveOnly' {
  // Copy everything once. Nothing the access check does can change this read.
  const { project, origin, topic, after: given, limit } = request, stream = Object.freeze({ project, origin, topic })
  const after = given && { streamGeneration: given.streamGeneration, sequence: given.sequence }
  for (const [key, value] of Object.entries(stream)) if (!named(value)) throw new TypeError('invalid ' + key)
  if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError('invalid limit')
  if (after !== null && (!named(after?.streamGeneration) ||
    !Number.isSafeInteger(after.sequence) || after.sequence < 0)) throw new TypeError('invalid after')

  const check = () => { if (allowed(stream) !== true) throw new Error('read not allowed') }
  check()
  // An open transaction can show facts that are undone later.
  if (db?.isTransaction) throw new Error('read inside a transaction')
  const result = db ? page(stream, after, Math.min(limit, most), db) : 'liveOnly'
  // Check again, so access lost during the read hides a gap as well as events.
  check()
  return result
}

function page(stream: Filter, after: Cursor | null, limit: number, db: DatabaseSync): Page | Gap | 'corrupt' | 'liveOnly' {
  const from = after?.sequence ?? 0
  let rows
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='streams'").get()) return 'liveOnly'
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='facts'").get()) return 'corrupt'
    // One statement sees one snapshot, even while a writer adds or expires facts.
    rows = db.prepare(`SELECT s.generation, s.last, f.sequence, f.event, f.digest, f.ref,
        (SELECT min(sequence) FROM facts WHERE generation = s.generation) AS oldest
      FROM streams s LEFT JOIN facts f ON f.generation = s.generation AND f.sequence > ? AND f.sequence <= ?
      WHERE s.project=? AND s.origin=? AND s.topic=? ORDER BY f.sequence`)
      .all(from, from + limit, stream.project, stream.origin, stream.topic)
  } catch (error) {
    // SQLITE_CORRUPT and SQLITE_NOTADB. Anything else, such as a lock, can pass.
    if ([11, 26].includes(((error as { errcode?: number }).errcode ?? 0) % 256)) return 'corrupt'
    throw error
  }
  if (!rows.length) return 'liveOnly'

  const streamGeneration = String(rows[0].generation), last = Number(rows[0].last)
  // The newest fact is always kept, so an empty stream has lost data.
  const oldest = Number(rows[0].oldest ?? 0)
  if (!named(streamGeneration) || !Number.isSafeInteger(last) || oldest < 1 || oldest > last) return 'corrupt'
  if (after && after.streamGeneration !== streamGeneration || from > last || from + 1 < oldest) {
    return { gap: { streamGeneration, oldest } }
  }

  const through = Math.min(from + limit, last), events: Fact[] = []
  for (let sequence = from + 1; sequence <= through; sequence++) {
    const row = rows[events.length]
    if (row?.sequence !== sequence || ![row.event, row.digest, row.ref].every(named)) return 'corrupt'
    events.push({ ...stream, eventId: String(row.event), digest: String(row.digest), ref: String(row.ref) })
  }
  return { events, streamGeneration, through }
}
