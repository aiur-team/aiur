import type { DatabaseSync } from 'node:sqlite'
import { read } from './cursor.ts'
import {
  change, claim, count, decode, named, position, reconcile, same, savedEdit, target,
  type Book, type Change, type Edit,
} from './watchBook.ts'

/** One implementation or review seat. Claim numbers increase across attempts, access changes and ticket reopenings. */
export type Claim = Readonly<{
  project: string, ticket: string, opening: string, consumer: string
  claim: number, attempt: string, audience: string
}>

/** Exact retained stream and object. The publisher keeps ref stable across changes to that object. */
export type Target = Readonly<{ source: string, topic: string, ref: string }>
/** Last contiguous observation committed by this consumer. */
export type Position = Readonly<{ streamGeneration: string, sequence: number }>
type Reason = { reason: 'ticket' | 'pull' | 'upstream', via: string }
/** A trusted, monotonically versioned assignment snapshot. Include every reason for a shared source. */
export type WatchReport = { version: number, complete: boolean, required: readonly (Target & Reason)[] }
/** Host permissions and consumer evidence. All checks are synchronous and authoritative through commit. */
export type WatchHost = {
  current(scope: Claim): boolean
  allowed(scope: Claim, target: Target, action: 'read' | 'add' | 'remove'): boolean
  /** Return the proven position captured before pickup or a source snapshot. Never substitute the current tail. */
  initial(scope: Claim, target: Target): Position | null
  /** Confirm a contiguous applied range or a complete source refresh for this exact scope. */
  acknowledged(scope: Claim, target: Target, after: Position | null, through: Position, proof: unknown): boolean
}

type Failure = 'denied' | 'stale' | 'invalid' | 'conflict' | 'unavailable' | 'required' | 'gap'
type Commit<T> = { book: Book, result: T, receipt?: Edit, authorized(): boolean }
type Row = Book['entries'][number]
const schema = `CREATE TABLE IF NOT EXISTS worker_watches (slot TEXT PRIMARY KEY, book TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS watch_receipts (
    slot TEXT NOT NULL, request TEXT NOT NULL, receipt TEXT NOT NULL, PRIMARY KEY (slot, request)
  ) STRICT`

/**
 * Keep required and optional subscriptions on an existing local event journal.
 * @param db - Shared SQLite connection outside other transactions. Serialize each claim through one writer.
 * @param worker - Authenticated assignment. Change claim on transfer and audience on any access discontinuity.
 * @param host - Bind before the first turn. Supply verified source positions, permissions and applied receipts.
 * @returns Operations bound to one attempt. Reading never acknowledges or wakes a worker.
 */
export function openWatches(db: DatabaseSync, worker: Claim, host: WatchHost) {
  const scope = claim(worker)
  const slot = JSON.stringify([scope.project,scope.ticket,scope.consumer])
  const active = () => host.current(scope) === true
  const allowed = (address: Target) => host.allowed(scope,target(address),'read') === true

  function snapshot() {
    const q = db.prepare('SELECT book FROM worker_watches WHERE slot=?')
    q.setReturnArrays(false)
    const row = q.get(slot)
    if (!row) return
    const b = decode(String(row.book))
    if (b.scope.project !== scope.project || b.scope.consumer !== scope.consumer || b.scope.ticket !== scope.ticket)
      throw Error('Mismatched watch owner')
    return b
  }

  function update<T>(edit: (b?: Book) => Commit<T> | Failure): T | Failure {
    if (db.isTransaction) return 'unavailable'
    try {
      if (!active()) return 'denied'
      db.exec('BEGIN IMMEDIATE')
      db.exec(schema)
      const before = snapshot()
      const result = edit(before)
      if (typeof result === 'string') return result
      const raw = JSON.stringify(result.book)
      decode(raw)
      db.prepare('INSERT INTO worker_watches VALUES (?,?) ON CONFLICT(slot) DO UPDATE SET book=excluded.book')
        .run(slot,raw)
      if (!before || !same(scope,before.scope)) db.prepare('DELETE FROM watch_receipts WHERE slot=?').run(slot)
      if (result.receipt) {
        db.prepare('INSERT INTO watch_receipts VALUES (?,?,?)').run(slot,result.receipt.key,JSON.stringify(result.receipt))
      }
      if (!result.authorized() || !active()) return 'denied'
      db.exec('COMMIT')
      return result.result
    } catch {
      return 'unavailable'
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK')
    }
  }

  function bind(input: WatchReport) {
    return update<'bound'>(before => {
      const book = reconcile(before,scope,structuredClone(input),host)
      if (typeof book === 'string') return book
      return { book,result:'bound',authorized:()=>book.entries.every(allowed) }
    })
  }

  function revise(action: Change, key: string) {
    return update<{ id:string, revision:number }>(book => {
      if (!book || !same(scope,book.scope)) return 'stale'
      if (!named(key)) return 'invalid'
      const query = db.prepare('SELECT receipt FROM watch_receipts WHERE slot=? AND request=?')
      query.setReturnArrays(false)
      const saved = query.get(slot,key)
      const replay = saved && savedEdit(key,String(saved.receipt))
      const result = change(book,structuredClone(action),key,host,replay)
      if (typeof result === 'string') return result
      const permission = 'add' in action ? 'add' : 'remove'
      return { book,result:result.receipt,receipt:replay ? undefined : result,authorized:()=>allowed(result.target) &&
        host.allowed(scope,target(result.target),permission) === true }
    })
  }

  function inspect<T>(show: (b: Book) => T): T | Failure {
    if (db.isTransaction) return 'unavailable'
    try {
      if (!active()) return 'denied'
      const book = snapshot()
      if (!book || !same(scope,book.scope)) return 'stale'
      const result = show(book)
      if (!active()) return 'denied'
      if (JSON.stringify(book) !== JSON.stringify(snapshot())) return 'stale'
      return result
    } catch { return 'unavailable' }
  }

  function checked(entry: Row, after: Position, limit: number) {
    const { project } = scope
    const { source: origin, topic } = entry
    return read({ project,origin,topic,after,limit },db,()=>active() && allowed(entry))
  }

  function list() {
    return inspect(book => {
      const visible = book.entries.filter(allowed)
      const complete = book.complete && visible.length === book.entries.length
      const watches = visible.map(e => {
        const p = complete && e.cursor ? checked(e,e.cursor,1) : null
        const required = e.required.map(({ reason,via })=>({reason,via}))
        return { ...target(e),id:e.id,revision:e.revision,optional:e.optional,required,cursor:position(e.cursor),
          gap: !p || typeof p === 'string' || 'gap' in p }
      })
      if (!visible.every(allowed)) return 'denied' as const
      return { claim:scope.claim, version:book.version, complete, watches }
    })
  }

  function page(id: string, limit: number) {
    return inspect(book => {
      if (!named(id) || !count(limit)) return 'invalid' as const
      const entry = book.entries.find(row=>row.id===id)
      if (!entry) return 'stale' as const
      if (!allowed(entry)) return 'denied' as const
      if (!book.complete || !entry.cursor) return 'gap' as const
      const result = checked(entry,entry.cursor,limit)
      if (typeof result === 'string') return result
      if ('gap' in result) return 'gap' as const
      return { events:result.events.filter(f=>f.ref===entry.ref),
        through:{streamGeneration:result.streamGeneration,sequence:result.through} }
    })
  }

  function confirm(id: string, previous: Position | null, next: Position, proof: unknown) {
    const after = position(previous), through = position(next)
    if (!named(id) || !through) return 'invalid' as const
    const available = inspect(book => {
      const e = book.entries.find(row=>row.id===id)
      if (!e) return 'stale' as const
      if (!allowed(e)) return 'denied' as const
      if (!book.complete) return 'gap' as const
      const result = checked(e,through,1)
      return typeof result === 'object' && !('gap' in result) ? true : 'gap' as const
    })
    if (available !== true) return available
    return update<'confirmed'>(book => {
      if (!book || !same(scope,book.scope)) return 'stale'
      const row = book.entries.find(e=>e.id===id)
      if (!row || !book.complete || JSON.stringify(row.cursor) !== JSON.stringify(after)) return 'stale'
      if (after && after.streamGeneration===through.streamGeneration && after.sequence>through.sequence) return 'stale'
      if (!allowed(row)) return 'denied'
      row.cursor = through
      return { book,result:'confirmed',authorized:()=>allowed(row) &&
        host.acknowledged(scope,target(row),after,through,proof) === true && allowed(row) }
    })
  }

  return {
    bind, list, read:page, confirm,
    add: (address:Target,key:string) => revise({add:address},key),
    remove: (id:string,revision:number,key:string) => revise({remove:id,revision},key),
  }
}
