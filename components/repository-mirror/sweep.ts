import type { DatabaseSync } from 'node:sqlite'
import { observe, type Observation } from './observe.ts'

type Scope = Pick<Observation, 'repoId' | 'scope' | 'visibility'>
// The adapter lists changes since the cursor, oldest change first, so an edit
// moves to the end and `next` stays a safe place to resume. `until` is where
// the following window starts. Take it before the first page is read.
export type Page = { items: Observation[] | 'unchanged', next: string | null, until: string }
export type Ports = {
  // Both reads go through the shared budget. 'deferred' means it refused.
  read(at: { since: string | null, page: string | null }): Promise<Page | 'deferred'>
  reread(item: Observation): Promise<Observation | 'deferred'>
  // Return true once the change is safely held. It can arrive again by eventId.
  deliver(eventId: string, change: Observation): Promise<boolean>
}

const same = (a: Scope, b: Scope) => a.repoId === b.repoId && a.scope === b.scope && a.visibility === b.visibility

function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS sweeps (
        repo TEXT, scope TEXT, visibility TEXT, writer INTEGER NOT NULL,
        cursor TEXT, page TEXT, until TEXT, PRIMARY KEY (repo, scope, visibility)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS objects (object TEXT PRIMARY KEY, latest TEXT NOT NULL) STRICT;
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
    const row = db.prepare('SELECT latest FROM objects WHERE object=?').get(key)
    return row ? JSON.parse(String(row.latest)) as Observation : null
  })
  if (typeof seen === 'string') throw new Error(seen)
  // Two sources disagree. Only a fresh read of the object settles it.
  if (seen.action !== 'emit' && !(fresh && seen.action === 'refresh')) return seen.action
  const change = JSON.stringify(input)
  db.prepare('INSERT INTO objects VALUES (?, ?) ON CONFLICT DO UPDATE SET latest = excluded.latest').run(object, change)
  // A settled conflict can share its version with a change already sent.
  const copy = db.prepare('SELECT count(*) AS n FROM changes WHERE event=?').get(seen.eventId)!.n
  db.prepare('INSERT INTO changes (event, copy, repo, scope, visibility, change) VALUES (?, ?, ?, ?, ?, ?)')
    .run(seen.eventId, copy, input.repoId, input.scope, input.visibility, change)
  return 'emit'
}

// A verified webhook uses the same store. On 'refresh' the next sweep settles it.
export function record(db: DatabaseSync, input: Observation) {
  return transaction(db, () => save(db, input, false))
}

// Reads at most `reads` times. The cursor moves only after every page of the
// window is saved. Starting a sweep retires the previous one for this scope.
export async function checkpointSweep(input: Scope, db: DatabaseSync, ports: Ports, reads: number):
  Promise<{ state: 'complete' | 'incomplete' | 'deferred' | 'superseded', cursor: string | null, undelivered: number }> {
  // Copy the scope once. SQLite replaces broken Unicode, which could mix two scopes.
  const { repoId, scope, visibility } = input, target = { repoId, scope, visibility }, key = [repoId, scope, visibility]
  if (key.some(id => typeof id !== 'string' || !id.trim() || !id.isWellFormed())) throw new TypeError('missing scope')
  if (!Number.isSafeInteger(reads) || reads < 1) throw new TypeError('invalid reads')

  const where = 'WHERE repo=? AND scope=? AND visibility=?'
  const current = () => db.prepare('SELECT writer, cursor, page, until FROM sweeps ' + where).get(...key) as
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
  const waiting = () => db.prepare('SELECT id, event, copy, change FROM changes ' + where + ' AND held=0 ORDER BY id').all(...key)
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

    const disputed = owned(() => items === 'unchanged' ? [] : items.filter(item => save(db, item, false) === 'refresh'))
    if (disputed === 'superseded') return finish(disputed)
    for (const item of disputed) {
      if (!left--) return finish('incomplete')
      const fresh = await ports.reread(item)
      if (fresh === 'deferred') return finish(fresh)
      if (!same(fresh, target) || fresh.kind !== item.kind || fresh.objectId !== item.objectId) throw new Error('unusable reread')
      if (owned(() => save(db, fresh, true)) === 'superseded') return finish('superseded')
    }

    const moved = owned(row => {
      const end = row.until ?? until
      if (next === null) db.prepare('UPDATE sweeps SET cursor=?, page=NULL, until=NULL ' + where).run(end, ...key)
      else db.prepare('UPDATE sweeps SET page=?, until=? ' + where).run(next, end, ...key)
    })
    if (moved === 'superseded') return finish(moved)
    if (next === null) return finish('complete')
  }
  return finish('incomplete')
}
