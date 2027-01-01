import { createHash, randomUUID } from 'node:crypto'
import { closeSync, lstatSync, openSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual as same } from 'node:util'
import { deserialize, serialize } from 'node:v8'
import { claim, type Claim, type ConditionalStore, type RepositoryState } from '../src/claim.ts'
import { observeTime } from '../src/lease-store.ts'

/** Keep this reference with the trusted lead. The file path never goes into an assignment. */
export type Location = { file: string, repoId: string, journal: string }
/** Use a pseudonymous holder, a unique operation and the complete set of canonical checkout paths. */
export type Task = Omit<Claim, 'action' | 'child'> & { action: 'acquire', base: string, packetDigest: string }
/** One scoped delivery. Even an exact copy gives no permission to edit or publish. */
export type Assignment = Omit<Task, 'action' | 'expectedGeneration' | 'ttlMs'> & {
  journal: string, generation: string, expiresAtMs: number, digest: string
}
type Delivery = {
  assignment: Assignment, status: 'reserved' | 'acknowledged' | 'returned' | 'released' | 'reconciled',
  evidenceDigest?: string, stopEvidenceDigest?: string
}
type Saved = { claims: RepositoryState, deliveries: Map<string, Delivery> }
type Locked = Saved & { now: number, reliable: boolean, store: ConditionalStore }
type Clearance = { workerStopped: boolean, checkoutChecked: boolean, digest: string }
const id = (value: string) => typeof value === 'string' && /^[\w.:-]+$/.test(value)
const evidence = (value: string) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const path = (value: string) => typeof value === 'string' && !/[\\\0]/.test(value) &&
  value.split('/').every(part => part && part !== '.' && part !== '..')
const canonical = (scopes: readonly string[]) => [...new Set(scopes)].sort()

/** Recompute the identifier from the independently expected fields in this order. Check live status with the lead. */
export function assignmentDigest(record: Omit<Assignment, 'digest'>) {
  const { journal, repoId, workKey, op, holder, scopes, base, packetDigest, generation, expiresAtMs } = record
  return createHash('sha256').update(JSON.stringify([
    'desk-v1', journal, repoId, workKey, op, holder, scopes, base, packetDigest, generation, expiresAtMs,
  ])).digest('hex')
}

/** Initialize exactly once in a private directory. Keep the returned identity separately for every restart. */
export function createDesk(file: string, repoId: string): Location {
  if (!id(repoId)) throw new Error('Expected a repository ID')
  const location = { file: resolve(file), repoId, journal: randomUUID() }
  closeSync(openSync(location.file, 'wx', 0o600))
  const db = new DatabaseSync(location.file)
  try {
    const empty: Saved = { claims: { leases: new Map(), receipts: new Map() }, deliveries: new Map() }
    db.exec('CREATE TABLE desk (journal TEXT PRIMARY KEY, repo TEXT NOT NULL, state BLOB NOT NULL)')
    db.prepare('INSERT INTO desk VALUES (?, ?, ?)').run(location.journal, repoId, serialize(empty))
    return location
  } finally { db.close() }
}

function current({ claims, now, reliable }: Locked, assignment: Assignment) {
  const lease = claims.leases.get(assignment.workKey)
  return reliable && lease?.holder === assignment.holder && lease.generation === assignment.generation &&
    lease.expiresAtMs === assignment.expiresAtMs && same(lease.scopes, assignment.scopes) && now < lease.expiresAtMs
}

// Expiry ends the lease. It cannot tell us whether a worker still has unsaved edits in the checkout.
function unresolved({ deliveries, now }: Locked, workKey: string, scopes: string[]) {
  for (const { assignment, status } of deliveries.values()) {
    if (status === 'released' || status === 'reconciled' || now < assignment.expiresAtMs) continue
    if (assignment.workKey === workKey || scopes.some(scope => assignment.scopes.includes(scope))) return true
  }
  return false
}

/**
 * Resume a trusted single-machine journal. The lead authenticates each caller and checks evidence independently.
 * @param clock - Local authority milliseconds, sampled after locking. Inject only for controlled tests.
 */
export function openDesk({ file, repoId, journal }: Location, clock: () => number = Date.now) {
  function connect() {
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.mode & 0o077) throw new Error('Expected a private regular journal')
    return new DatabaseSync(file, { timeout: 5000 })
  }
  function read(db: DatabaseSync): Saved {
    const row = db.prepare('SELECT state FROM desk WHERE journal = ? AND repo = ?').get(journal, repoId)
    if (!row) throw new Error('Wrong journal or repository')
    return deserialize(row.state as Uint8Array)
  }
  const probe = connect()
  try { read(probe) } finally { probe.close() }

  function transact<T>(decide: (locked: Locked) => T): T {
    const db = connect()
    try {
      db.exec('BEGIN IMMEDIATE')
      const saved = read(db), now = clock(), reliable = observeTime(saved.claims, now)
      const store: ConditionalStore = { transact: (_, run) => run(saved.claims, now) }
      const answer = decide({ ...saved, now, reliable, store })
      const write = db.prepare('UPDATE desk SET state = ? WHERE journal = ? AND repo = ?')
      if (write.run(serialize(saved), journal, repoId).changes !== 1) throw new Error('Decision not saved')
      db.exec('COMMIT')
      return answer
    } finally { db.close() } // Closing also rolls back an interrupted transaction.
  }

  /** Reserve and record a delivery atomically. A replay returns history, even if the lease ended. */
  function reserve(task: Task): Assignment | 'lost' | 'conflict' | 'blocked' {
    const { op, holder, workKey, base, packetDigest, expectedGeneration, ttlMs } = task
    if (task.repoId !== repoId || task.action !== 'acquire' || 'child' in task ||
        ![op, holder, workKey].every(id) || typeof base !== 'string' || !/^[a-f0-9]{40}$/.test(base) ||
        !evidence(packetDigest) || !Array.isArray(task.scopes)) return 'conflict'
    const scopes = canonical(task.scopes)
    if (!scopes.length || !scopes.every(path)) return 'conflict'
    return transact(locked => {
      const prior = locked.deliveries.get(op)
      if (!prior && locked.reliable && unresolved(locked, workKey, scopes)) return 'blocked'
      const result = claim({ repoId, op, holder, workKey, expectedGeneration, ttlMs, scopes, action: 'acquire' }, locked.store)
      if (typeof result === 'string') return result
      const record = { journal, repoId, op, holder, workKey, scopes, base, packetDigest, ...result }
      const assignment = { ...record, digest: assignmentDigest(record) }
      if (prior) return same(prior.assignment, assignment) ? prior.assignment : 'conflict'
      locked.deliveries.set(op, { assignment, status: 'reserved' })
      return assignment
    })
  }

  /** Read a single delivery. Live describes the lease at this observation only. */
  function lookup(op: string) {
    return transact(locked => {
      const row = locked.deliveries.get(op)
      return row && { ...row, live: current(locked, row.assignment) }
    })
  }

  /** Private planning input from one desk observation. Expiry ends authority, not the checkout hold. */
  function snapshot() {
    return transact(locked => {
      if (!locked.reliable) throw new Error('Unreliable desk clock')
      const outstanding = [...locked.deliveries.values()].flatMap(({ assignment, status }) => {
        if (status === 'released' || status === 'reconciled') return []
        const { workKey, op, scopes, generation, expiresAtMs, packetDigest } = assignment
        return [{ workKey, op, scopes: [...scopes], generation, expiresAtMs, packetDigest, status,
          live: current(locked, assignment) }]
      })
      const { leases } = locked.claims
      return { outstanding, generation: (workKey: string) => leases.get(workKey)?.generation ?? '0' }
    })
  }

  /** Read the live reservation for this exact saved request. Never acquire or acknowledge here. */
  function reservation(request: Task) {
    return transact(locked => {
      const { op, expectedGeneration, ttlMs, scopes } = request
      const row = locked.deliveries.get(op)
      if (row?.status !== 'reserved' || !current(locked, row.assignment)) return
      const { generation, expiresAtMs, journal: _journal, digest: _digest, ...identity } = row.assignment
      const task = { ...identity, action: 'acquire' as const, expectedGeneration, ttlMs }
      if (!Array.isArray(scopes) || !same({ ...request, scopes: canonical(scopes) }, task)) return
      // Replay only an existing receipt. Work Claims checks the original duration and prior generation.
      if (task.op !== op || !locked.claims.receipts.get(op)) return
      if (same(claim(task, locked.store), { generation, expiresAtMs })) return row.assignment
    })
  }

  function record(assignment: Assignment, status: 'acknowledged' | 'returned' | 'released' | 'reconciled', digest?: string) {
    return transact(locked => {
      const row = locked.deliveries.get(assignment.op)
      if (!row || !same(row.assignment, assignment) || !locked.reliable) return false
      // A lost handback reply may be replayed after a successor acquires the work.
      if (row.status === 'released') return status === 'released' && row.evidenceDigest === digest
      if (row.status === 'reconciled') return status === 'reconciled' && row.stopEvidenceDigest === digest
      const live = current(locked, assignment)
      if (!live && status !== 'reconciled') return false
      if (status === 'acknowledged') {
        if (row.status !== 'reserved' && row.status !== 'acknowledged') return false
      } else if (status === 'returned') {
        if (row.status !== 'acknowledged' && !(row.status === 'returned' && row.evidenceDigest === digest)) return false
        row.evidenceDigest = digest
      } else {
        if (status === 'released' && (row.status !== 'returned' || row.evidenceDigest !== digest)) return false
        const { workKey, scopes, holder, generation, op } = assignment
        if (live) {
          const released = claim({ repoId, workKey, scopes, holder, expectedGeneration: generation, ttlMs: 1,
            op: JSON.stringify(['release', op]), action: 'release' }, locked.store)
          if (typeof released === 'string') return false
        } else if (locked.now < assignment.expiresAtMs) return false
        if (status === 'reconciled') row.stopEvidenceDigest = digest
      }
      row.status = status
      return true
    })
  }

  return {
    reserve, lookup, snapshot, reservation,
    /** Confirm delivery only after checking the intended recipient on the established channel. */
    acknowledge: (assignment: Assignment) => record(assignment, 'acknowledged'),
    /** Record the acknowledged worker's SHA-256 evidence reference while the lease is current. */
    returnEvidence: (assignment: Assignment, digest: string) => evidence(digest) && record(assignment, 'returned', digest),
    /** Hand back a live reservation after the lead accepts the matching return and verifies the worker has stopped. */
    release: (assignment: Assignment, digest: string) => evidence(digest) && record(assignment, 'released', digest),
    /** Clear an uncertain handoff only after the lead checks both the worker and the checkout. */
    reconcile: (assignment: Assignment, proof: Clearance) => proof?.workerStopped === true && proof.checkoutChecked === true &&
      evidence(proof.digest) && record(assignment, 'reconciled', proof.digest),
  }
}
