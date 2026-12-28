import type { DatabaseSync } from 'node:sqlite'
import { observe, type Observation } from './observe.ts'

type Scope = Pick<Observation, 'repoId' | 'scope' | 'visibility'>
/**
 * Return the oldest change first so edits move to the end and the next page stays safe to resume.
 * Fix the next window’s starting point before the first read.
 */
export type Page = { items: Observation[] | 'unchanged', next: string | null, until: string }
/** The authorized page reader and refresh operations used to reconcile saved repository state. */
export type Ports = {
  /** Read a page within the shared budget, or return `deferred` when denied. */
  read(at: { since: string | null, page: string | null }): Promise<Page | 'deferred'>
  /** Spend the same budget to resolve one disputed revision from the source. */
  reread(item: Observation): Promise<Observation | 'deferred'>
  /** Acknowledge only after storing the change. Retries reuse the event ID. */
  deliver(eventId: string, change: Observation): Promise<boolean>
}

const same = (a: Scope, b: Scope) => a.repoId === b.repoId && a.scope === b.scope && a.visibility === b.visibility

function query(db: DatabaseSync, sql: string) {
  const statement = db.prepare(sql)
  statement.setReturnArrays(false)
  statement.setReadBigInts(false)
  return statement
}

function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS sweeps (
        repo TEXT, scope TEXT, visibility TEXT, writer INTEGER NOT NULL,
        cursor TEXT, page TEXT, until TEXT, PRIMARY KEY (repo, scope, visibility)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS objects (object TEXT PRIMARY KEY, latest TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS disputes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, object TEXT UNIQUE NOT NULL, repo TEXT NOT NULL, scope TEXT NOT NULL,
        visibility TEXT NOT NULL, item TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS changes (
        id INTEGER PRIMARY KEY, event TEXT NOT NULL, copy INTEGER NOT NULL, repo TEXT NOT NULL, scope TEXT NOT NULL,
        visibility TEXT NOT NULL, change TEXT NOT NULL, held INTEGER NOT NULL DEFAULT 0, UNIQUE (event, copy)
      ) STRICT`)
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

function save(db: DatabaseSync, input: Observation, fresh: boolean) {
  let object = ''
  const seen = observe(input, key => {
    object = key
    const row = query(db, 'SELECT latest FROM objects WHERE object=?').get(key)
    return row ? JSON.parse(String(row.latest)) as Observation : null
  })
  if (typeof seen === 'string') throw new Error(seen)
  const change = JSON.stringify(input)
  if (seen.action === 'refresh' && !fresh) {
    // Two sources disagree. Keep that until a fresh read settles it. A new row
    // has a new ID, so an answer to an earlier question is recognized.
    db.prepare('INSERT OR REPLACE INTO disputes (object, repo, scope, visibility, item) VALUES (?, ?, ?, ?, ?)')
      .run(object, input.repoId, input.scope, input.visibility, change)
    return seen.action
  }
  // An older answer, or a repeat of what is already known, settles nothing.
  if (seen.action === 'older' || (seen.action === 'duplicate' && !fresh)) return seen.action
  db.prepare('DELETE FROM disputes WHERE object=?').run(object)
  if (seen.action === 'duplicate') return seen.action
  db.prepare('INSERT INTO objects VALUES (?, ?) ON CONFLICT DO UPDATE SET latest = excluded.latest').run(object, change)
  // A settled conflict can share its version with a change already sent.
  const copy = query(db, 'SELECT count(*) AS n FROM changes WHERE event=?').get(seen.eventId)!.n
  db.prepare('INSERT INTO changes (event, copy, repo, scope, visibility, change) VALUES (?, ?, ?, ?, ?, ?)')
    .run(seen.eventId, copy, input.repoId, input.scope, input.visibility, change)
  return 'emit'
}

/**
 * Save a verified webhook in the sweep journal. A `refresh` blocks completion for its scope
 * until a fresh read resolves the disagreement.
 */
export function record(db: DatabaseSync, input: Observation, delivery?: { id: string, digest: string }) {
  return transaction(db, () => {
    if (delivery) {
      // Delivery IDs are retry hints. The durable object revision still joins hook and sweep.
      db.exec('CREATE TABLE IF NOT EXISTS hook_deliveries (id TEXT PRIMARY KEY, digest TEXT NOT NULL) STRICT')
      const id = JSON.stringify([input.repoId, input.scope, input.visibility, delivery.id])
      const prior = query(db, 'SELECT digest FROM hook_deliveries WHERE id=?').get(id)
      if (prior) return prior.digest === delivery.digest ? 'duplicate' : 'denied'
      db.prepare('INSERT INTO hook_deliveries VALUES (?, ?)').run(id, delivery.digest)
    }
    return save(db, input, false)
  })
}

/**
 * Take over this scope and use at most `reads` page or reconciliation requests.
 * Advance only after the whole window is saved and its disputes are settled.
 * Unacknowledged changes remain available for delivery even after the cursor advances.
 */
export async function checkpointSweep(input: Scope, db: DatabaseSync, ports: Ports, reads: number):
  Promise<{ state: 'complete' | 'incomplete' | 'deferred' | 'superseded', cursor: string | null, undelivered: number }> {
  // Copy the scope once. SQLite replaces broken Unicode, which could mix two scopes.
  const { repoId, scope, visibility } = input, target = { repoId, scope, visibility }, key = [repoId, scope, visibility]
  if (key.some(id => typeof id !== 'string' || !id.trim() || !id.isWellFormed())) throw new TypeError('missing scope')
  if (!Number.isSafeInteger(reads) || reads < 1) throw new TypeError('invalid reads')

  const where = 'WHERE repo=? AND scope=? AND visibility=?'
  const current = () => query(db, 'SELECT writer, cursor, page, until FROM sweeps ' + where).get(...key) as
    { writer: number, cursor: string | null, page: string | null, until: string | null }
  const writer = transaction(db, () => {
    db.prepare(`INSERT INTO sweeps (repo, scope, visibility, writer) VALUES (?, ?, ?, 1)
      ON CONFLICT DO UPDATE SET writer = writer + 1`).run(...key)
    return current().writer
  })
  // Check the writer and save in one transaction, so a late page changes nothing.
  const owned = <T>(work: (row: ReturnType<typeof current>) => T) => transaction(db, () => {
    const row = current()
    return row.writer === writer ? work(row) : 'superseded' as const
  })
  const waiting = () => query(db, 'SELECT id, event, copy, change FROM changes ' + where + ' AND held=0 ORDER BY id').all(...key)
  const deliver = async () => {
    for (const row of waiting()) {
      if (current().writer !== writer) return
      const eventId = row.copy ? row.event + ':' + row.copy : String(row.event)
      // Keep the order. A later change waits until this one is held.
      if (await ports.deliver(eventId, JSON.parse(String(row.change))) !== true) return
      db.prepare('UPDATE changes SET held=1 WHERE id=?').run(row.id)
    }
  }
  const finish = async (state: 'complete' | 'incomplete' | 'deferred' | 'superseded') => {
    await deliver()
    return { state, cursor: current().cursor, undelivered: waiting().length }
  }

  for (let left = reads; left > 0;) {
    // Saved changes go out first, so a page that keeps failing holds none back.
    await deliver()
    const start = owned(row => row)
    if (start === 'superseded') return finish(start)
    left--
    const page = await ports.read({ since: start.cursor, page: start.page })
    if (page === 'deferred') return finish(page)
    const { items, next, until } = page
    // An unchanged page says nothing new only if this scope was once complete.
    if (typeof until !== 'string' || !until || (next !== null && (!next || next === start.page)) ||
        (items === 'unchanged' ? start.cursor === null : !items.every(item => same(item, target)))) {
      throw new Error('unusable page')
    }

    owned(() => { if (items !== 'unchanged') for (const item of items) save(db, item, false) })
    for (;;) {
      // Look for disagreements and move in one transaction, so none slips between.
      // A retired reader stops here. Nothing it did above was saved.
      const open = owned(row => {
        const dispute = query(db, 'SELECT id, item FROM disputes ' + where + ' ORDER BY id').get(...key)
        if (dispute) return { id: dispute.id, item: JSON.parse(String(dispute.item)) as Observation }
        const end = row.until ?? until
        if (next === null) db.prepare('UPDATE sweeps SET cursor=?, page=NULL, until=NULL ' + where).run(end, ...key)
        else db.prepare('UPDATE sweeps SET page=?, until=? ' + where).run(next, end, ...key)
        return null
      })
      if (open === 'superseded') return finish(open)
      if (!open) break
      if (!left--) return finish('incomplete')
      const { id, item } = open, fresh = await ports.reread(item)
      if (fresh === 'deferred') return finish(fresh)
      if (!same(fresh, target) || fresh.kind !== item.kind || fresh.objectId !== item.objectId) throw new Error('unusable reread')
      // If a webhook changed the question meanwhile, this answer may be too old.
      owned(() => { if (db.prepare('SELECT 1 FROM disputes WHERE id=?').get(id!)) save(db, fresh, true) })
    }
    if (next === null) return finish('complete')
  }
  return finish('incomplete')
}
