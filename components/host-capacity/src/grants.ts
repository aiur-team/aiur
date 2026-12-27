import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { admit, diskPoolId, type Amounts, type HostHold, type HostState } from './admit.ts'

/** One authorized dispatch. A step asks only for the increment above its own session. */
export type HostReservation = {
  action: 'reserve'
  host: string
  boot: string
  project: string
  attempt: string
  /** Host-wide, stable dispatch identity. Include the project and attempt when deriving it from a ticket. */
  dispatch: string
  digest: string
  binding: string
  need: Amounts
} & ({ kind: 'worker' } | { kind: 'step', parent: string, invocation: string })

/** A grant and its exact process tree on one physical host boot. */
export type GrantTree = Readonly<{ host: string, boot: string, grant: string, binding: string }>
type Command = HostReservation | (GrantTree & { action: 'release' | 'settle' })
type View = Omit<HostState, 'grants'> & {
  aliases?: readonly string[]
  allowed: boolean
  parent?: GrantTree & { attempt: string, live: boolean, expiresAtMs: number }
}

/** Local authority, called under the same writer lock as the grant decision. */
export interface HostAuthority {
  /**
   * Resolve a canonical physical budget, current boot, time, limits and exact caller authorization.
   * Only include sample coverage for unambiguously attributed use. For steps verify the live session
   * itself, not just surviving helpers. A missing sample does not prevent recovery or release.
   * Bind any diskPool to this dispatch's actual storage. Omit it if the work can use shared space.
   */
  current(command: Command): View
  /** Count every member of this tree and verify the host prevents further joins. */
  observe(tree: GrantTree): (GrantTree & { sealed: boolean, members: number }) | null
}

type Result =
  | { kind: 'granted' | 'receipt' | 'released' | 'ended', tree: GrantTree }
  | { kind: 'held', holds: readonly HostHold[] }
  | { kind: 'busy' | 'conflict' | 'denied' | 'unknown' }

const named = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' &&
  value.isWellFormed() && !value.includes('\0')
const count = (n: number) => Number.isSafeInteger(n) && n >= 0

// The order of properties on a caller's object is not part of the dispatch identity.
function reservation(input: HostReservation): HostReservation | undefined {
  const { host, boot, project, attempt, dispatch, digest, binding, kind } = input
  if (![host, boot, project, attempt, dispatch, digest, binding].every(named) || !input.need) return
  const { cpuMillis, memoryBytes, diskBytes, pids } = input.need
  const need = Object.freeze({ cpuMillis, memoryBytes, diskBytes, pids })
  if (!Object.values(need).every(count) || !Object.values(need).some(Boolean)) return
  const request = { action: 'reserve', host, boot, project, attempt, dispatch, digest, binding, need } as const
  if (kind === 'worker' && !('parent' in input) && !('invocation' in input)) return { ...request, kind }
  if (kind === 'step' && named(input.parent) && named(input.invocation)) {
    return { ...request, kind, parent: input.parent, invocation: input.invocation }
  }
}

function openGrants(db: DatabaseSync) {
  const rows = db.prepare(`SELECT grant, request, disk_pool FROM host_grants
    LEFT JOIN host_grant_disks USING(boot, grant) WHERE open=1`).all()
  return rows.map(({ grant, request, disk_pool }) => {
    if (!named(grant) || !named(request)) throw Error('Unreadable host grant')
    const job = reservation(JSON.parse(request))
    if (!job || JSON.stringify(job) !== request) throw Error('Invalid host grant')
    return { id: grant, ...job, diskPool: diskPoolId(disk_pool) }
  })
}

function same(a: GrantTree, b: GrantTree | null | undefined) {
  return a.host === b?.host && a.boot === b.boot && a.grant === b.grant && a.binding === b.binding
}

function close(command: GrantTree & { action: 'release' | 'settle' }, db: DatabaseSync, owner: HostAuthority, view: View): Result {
  const { grant, boot, binding } = command
  const tree = Object.freeze({ host: view.host, boot, binding, grant })
  const saved = db.prepare('SELECT open FROM host_grants WHERE grant=? AND boot=? AND binding=?').get(grant, boot, binding)
  if (!saved) return { kind: 'conflict' }
  if (saved.open === 0) return { kind: 'ended', tree }
  if (command.action === 'settle') {
    if (boot === view.boot) return { kind: 'conflict' }
  } else {
    if (boot !== view.boot) return { kind: 'conflict' }
    const observed = owner.observe(tree)
    if (!observed || !same(tree, observed) || observed.sealed !== true || observed.members !== 0) return { kind: 'unknown' }
  }
  const result = db.prepare('UPDATE host_grants SET open=0 WHERE grant=? AND boot=? AND binding=? AND open=1')
    .run(grant, boot, binding)
  if (result.changes !== 1) return { kind: 'unknown' }
  return { kind: 'released', tree }
}

function reserve(job: HostReservation, db: DatabaseSync, view: View): Result {
  const { host, boot, binding, dispatch, attempt, project } = job
  const request = JSON.stringify(job)
  const prior = db.prepare('SELECT request, grant, open FROM host_grants WHERE dispatch=?').get(dispatch)
  if (prior) {
    if (prior.request !== request || !named(prior.grant)) return { kind: 'conflict' }
    return { kind: prior.open === 1 ? 'receipt' : 'ended', tree: { host, boot, binding, grant: prior.grant } }
  }

  // A retry may recover an old grant for settlement. Only the current boot may create a grant.
  if (boot !== view.boot) return { kind: 'conflict' }
  const grants = openGrants(db)
  if (job.kind === 'step') {
    const parent = grants.find(g => g.id === job.parent && g.kind === 'worker' && g.boot === boot &&
      g.project === project && g.attempt === attempt)
    const live = view.parent
    if (!parent || !live || !same({ host, boot, binding: parent.binding, grant: parent.id }, live) ||
        live.attempt !== attempt || live.live !== true || !count(live.expiresAtMs) || live.expiresAtMs <= view.nowMs) {
      return { kind: 'conflict' }
    }
  } else if (grants.some(g => g.kind === 'worker' && g.project === project && g.attempt === attempt)) {
    return { kind: 'conflict' }
  }
  const state = { ...view, grants }
  if (state.sample) {
    const { host, boot, takenMs, free, used, diskPool } = state.sample
    state.sample = { host, boot, takenMs, free, used, diskPool: diskPoolId(diskPool) }
  }
  const fit = admit(job.kind === 'worker' ? { ...job, count: 1 } : job, state)
  if (fit.admitted !== 1) return { kind: 'held', holds: fit.holds }

  const grant = randomUUID()
  const invocation = job.kind === 'step' ? JSON.stringify([project, attempt, job.invocation]) : null
  const inserted = db.prepare('INSERT INTO host_grants VALUES (?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING')
    .run(host, boot, dispatch, grant, binding, invocation, request)
  if (inserted.changes !== 1) return { kind: 'conflict' }
  if (job.need.diskBytes && state.sample?.diskPool) {
    const saved = db.prepare('INSERT INTO host_grant_disks VALUES (?, ?, ?)').run(boot, grant, state.sample.diskPool)
    if (saved.changes !== 1) throw Error('Missing disk reservation')
  }
  return { kind: 'granted', tree: { host, boot, binding, grant } }
}

/**
 * Reserve once per dispatch or close an exact grant. A known reboot permits explicit settlement
 * of an old boot's grant. A restart of a launcher alone proves nothing.
 * @param input - The approved worker or invocation, or the original grant tree for release or settlement.
 * @param db - One durable SQLite store shared by every alias and launcher on the physical machine.
 * @param owner - Trusted current host facts, policy and sealed process counts.
 * @returns Only granted is new. A receipt never authorizes another start. Recheck authority at launch.
 */
export function reserveHost(input: Command, db: DatabaseSync, owner: HostAuthority): Result {
  if (!input || ![input.host, input.boot, input.binding].every(named)) return { kind: 'conflict' }
  const request = input.action === 'reserve' ? reservation(input) : { ...input }
  if (!request || (request.action !== 'reserve' &&
      (!['release', 'settle'].includes(request.action) || !named(request.grant)))) return { kind: 'conflict' }
  if (!db?.isOpen) return { kind: 'unknown' }
  if (db.isTransaction) return { kind: 'busy' }
  try {
    db.exec('BEGIN IMMEDIATE')
    const view = owner.current(Object.freeze(request))
    let result: Result
    if (!view || view.allowed !== true) result = { kind: 'denied' }
    else if (!named(view.host) || !named(view.boot) || !count(view.nowMs) ||
        (request.host !== view.host && !(Array.isArray(view.aliases) && view.aliases.includes(request.host)))) result = { kind: 'conflict' }
    else {
      db.exec(`CREATE TABLE IF NOT EXISTS host_grants (
        host TEXT NOT NULL, boot TEXT NOT NULL, dispatch TEXT PRIMARY KEY, grant TEXT NOT NULL,
        binding TEXT NOT NULL, invocation TEXT UNIQUE, request TEXT NOT NULL,
        open INTEGER NOT NULL CHECK (open IN (0, 1)), UNIQUE(boot, grant), UNIQUE(boot, binding)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS host_grant_disks (
        boot TEXT NOT NULL, grant TEXT NOT NULL, disk_pool TEXT NOT NULL,
        PRIMARY KEY(boot, grant), FOREIGN KEY(boot, grant) REFERENCES host_grants(boot, grant)
      ) STRICT`)
      const stored = db.prepare('SELECT host FROM host_grants LIMIT 1').get()
      if (stored && stored.host !== view.host) result = { kind: 'conflict' }
      else result = request.action === 'reserve'
        ? reserve({ ...request, host: view.host }, db, view)
        : close(request, db, owner, view)
    }
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    const code = error instanceof Error && 'errcode' in error ? error.errcode : undefined
    return { kind: code === 5 || code === 6 ? 'busy' : 'unknown' }
  }
}
