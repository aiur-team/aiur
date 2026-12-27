// A second host finds out what a lost worker published. The claim and commit code is real. The SQLite file stands in
// for the shared authority, its clock and a pull request, so it proves nothing about GitHub.
import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { deserialize, serialize } from 'node:v8'
import type { ConditionalStore, RepositoryState } from '../src/claim.ts'
import { commitEffect, type Destination, type Effect, type EffectTransaction } from '../src/commit.ts'

type Saved = { claims: RepositoryState, receipts: Map<string, Effect> }
/** What the authority shows to one authenticated reader. Reading gives no permission to publish. */
export type Reading = Saved & { nowMs: number, access: 'history' | 'denied' | 'unknown' }

/** Create the shared authority once. A host that cannot find it must never create an empty one in its place. */
export function createAuthority(file: string, repoId: string, nowMs: number) {
  const db = new DatabaseSync(file)
  db.exec(`create table clock (ms integer not null); create table comments (op text not null, body text not null);
    create table repositories (id text primary key, state blob not null)`)
  db.prepare('insert into clock values (?)').run(nowMs)
  const empty: Saved = { claims: { leases: new Map(), receipts: new Map() }, receipts: new Map() }
  db.prepare('insert into repositories values (?, ?)').run(repoId, serialize(empty))
  db.close()
}

function open(file: string, readOnly: boolean) {
  if (!existsSync(file)) throw new Error('the authority is missing')
  return new DatabaseSync(file, { readOnly, timeout: 5000 })
}

function load(db: DatabaseSync, repoId: string): Saved & { nowMs: number } {
  const row = db.prepare('select state from repositories where id = ?').get(repoId)
  if (!row) throw new Error('the authority does not know this repository')
  return { ...deserialize(row.state as Uint8Array) as Saved, nowMs: Number(db.prepare('select ms from clock').get()!.ms) }
}

function change<T>(file: string, repoId: string, decide: (db: DatabaseSync, saved: ReturnType<typeof load>) => T): T {
  const db = open(file, false)
  try {
    db.exec('begin immediate')
    const saved = load(db, repoId), result = decide(db, saved)
    const { claims, receipts } = saved
    db.prepare('update repositories set state = ? where id = ?').run(serialize({ claims, receipts }), repoId)
    db.exec('commit')
    return result
  } finally {
    db.close() // This also rolls back what was not committed.
  }
}

/** The claim store of this authority. */
export const claims = (file: string): ConditionalStore => ({
  transact: (repoId, decide) => change(file, repoId, (_, { claims, nowMs }) => decide(claims, nowMs)),
})

/** The pull request of this authority. The comment and its receipt are saved in one transaction. */
export const pullRequest = (file: string, body: string, access: EffectTransaction['access'] = 'publish'): Destination => ({
  transactEffect: (effect, decide) => change(file, effect.repoId, (db, saved) => decide({
    ...saved, access, write() { db.prepare('insert into comments values (?, ?)').run(effect.op, body) },
  })),
})

/** Read the authority on a host that never held the claim. The file is opened read-only. */
export function readAuthority(file: string, repoId: string, access: Reading['access'] = 'history'): Reading {
  const db = open(file, true)
  try {
    db.exec('begin')
    return { ...load(db, repoId), access }
  } finally {
    db.close()
  }
}

/**
 * Find out whether an operation of a lost worker was published. This never writes and never grants a write.
 * @param effect - The original operation with its original holder, generation and digest.
 * @returns `published` with the receipt. `notPublished` only if the receipts were read, this one is absent and the
 * old claim can no longer publish, so the current owner may do the work. `conflict` if this key belongs to other content. `uncertain` for everything else, for
 * example while the old claim can still land or the authority does not answer. Publish nothing in its place then.
 * `current` is the generation that the authority shows now.
 */
export function recoverPublication(effect: Effect, read: (repoId: string) => Reading) {
  let current: string | undefined, over = false, denied = false
  const answer = commitEffect(effect, { transactEffect(_, decide) {
    const seen = read(effect.repoId), lease = seen.claims.leases.get(effect.workKey)
    denied = seen.access === 'denied'
    if (seen.access === 'history' && lease) {
      current = lease.generation
      // Expiry counts only once the authority has saved it. This reader saves nothing, so a clock that steps
      // back could still let the old claim publish.
      over = BigInt(lease.generation) > BigInt(effect.generation) || lease.generation === effect.generation &&
        seen.claims.observedAtMs !== undefined && seen.claims.observedAtMs >= lease.expiresAtMs
    }
    return decide({ ...seen, write() { throw new Error('recovery must not write') } })
  } })
  if (denied) return { kind: 'denied' as const }
  if (typeof answer === 'object') return { kind: 'published' as const, receipt: answer.id, current }
  if (answer === 'conflict') return { kind: 'conflict' as const, current }
  // With the right to read history, only `lost` says that the receipt is absent. A failed lookup is `uncertain`.
  return { kind: over && answer === 'lost' ? 'notPublished' as const : 'uncertain' as const, current }
}
