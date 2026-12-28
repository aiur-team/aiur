import { realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { Action, Receipt, RecordView, Snapshot } from './cleanup.ts'
import { absent, actionIdentity, basedOn, branchConflict, evidence, git, hold, marked, positive, removed, rows } from './inspection.ts'
import type { ManagedRecord } from './worktree.ts'

type Restore = Omit<Action, 'action' | 'destination'> & { action: 'restore', destination: string }

/** Extend the managed record in place. Save the full cleanup action at begin, before Git runs. */
export type RecoveryEntry = ManagedRecord & {
  stagedAt?: number
  pending?: Action | Restore
  purged?: Action
}

type Lock = {
  /** Include incomplete reservations and pending moves across repositories. */
  all(): readonly RecoveryEntry[]
  /** Return current authority and safety facts against the recorded paths, even during a move. */
  observe(): Snapshot
  /** Replace this ownership record atomically and durably or throw. */
  save(entry: RecoveryEntry): void
}

/** Hold the same synchronous host lock as setup and cleanup across observation, Git and durable save. */
export type RecoveryHost = { exclusive(visit: (lock: Lock) => void): void }

/** Reconcile only this receipt. Supply an absolute target to request a separate, explicit restore. */
export type RecoveryRequest = Receipt & { revision: string, restoreTo?: string }

/** removedBytes counts recorded checkout bytes on first confirmed removal only, never net free space. */
export type Recovered =
  | { kind: 'interrupted' | 'ready' | 'staged', path: string }
  | { kind: 'purged', removedBytes: number }
  | { kind: 'unknown', inspect: string[] }

const overlaps = (a: string, b: string) => a === b || a.startsWith(b + sep) || b.startsWith(a + sep)
const child = (root: string, path: string) => resolve(path) === path && dirname(path) === root && root !== path

function consistent(s: Snapshot, e: RecoveryEntry, r: RecordView, req: RecoveryRequest) {
  const roots = [s.repo, s.workRoot, s.trashRoot]
  if (s.mode !== 'apply' || !positive(s.now) || !s.revision.trim() || s.revision !== req.revision ||
      roots.some((root, i) => realpathSync.native(root) !== root || !statSync(root).isDirectory() ||
        roots.slice(i + 1).some(other => overlaps(root, other)))) return false
  const registry = git(s.repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']).slice(0, -1)
  return git(s.repo, ['rev-parse', '--show-toplevel']) === s.repo + '\n' &&
    typeof r.identity === 'string' && /^\d+:\d+$/.test(r.identity) && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(r.head) &&
    e.repo === s.repo && e.path === r.path && (e.stagedAt ?? null) === r.stagedAt &&
    child(r.stagedAt === null ? s.workRoot : s.trashRoot, r.path) &&
    child(join(registry, 'worktrees'), r.registration) &&
    e.made?.registration === r.registration && e.made.identity === r.identity &&
    e.attempt === r.attempt && req.attempt === r.attempt && req.outputReceipt === r.outputReceipt &&
    !evidence(s, r, 0) && (e.branch === undefined || e.registry === registry) && basedOn(e, r.head) &&
    (absent(r.registration) || marked(r.registration, e.ownershipRef, e.branch))
}

function reservation(entries: readonly RecoveryEntry[], e: RecoveryEntry, paths: string[]) {
  return entries.some(other => {
    if (other.ownershipRef === e.ownershipRef || other.purged) return false
    if (branchConflict(other, e)) return true
    if (other.made && (other.made.identity === e.made!.identity ||
        other.made.registration === e.made!.registration)) return true
    return paths.some(p => overlaps(p, other.path) ||
      (other.pending?.destination !== undefined && overlaps(p, other.pending.destination)))
  })
}

function registeredPaths(repo: string) {
  return rows(repo).filter(row => row[0]).map(row => {
    if (!row[0].startsWith('worktree ')) throw Error('Unknown registration')
    return row[0].slice('worktree '.length)
  })
}

function verified(s: Snapshot, record: RecordView, path: string) {
  const active = { ...record, path, stagedAt: child(s.workRoot, path) ? null : record.stagedAt ?? s.now }
  const observed = { ...s, records: s.records.map(r => r === record ? active : r) }
  return !hold(observed, active, 0)
}

function planFor(s: Snapshot, r: RecordView, move: Action | Pick<Restore, 'action' | 'destination'>): Action | Restore | undefined {
  const action = move.action
  const common = actionIdentity(s, r)
  if (action === 'stage' && r.stagedAt === null) {
    return { ...common, action, destination: join(s.trashRoot, basename(r.registration)) }
  }
  if (action === 'purge' && r.stagedAt !== null) return { ...common, action }
  if (action === 'restore' && r.stagedAt !== null && child(s.workRoot, move.destination)) {
    return { ...common, action, destination: move.destination }
  }
}

function current(e: RecoveryEntry): Recovered {
  return { kind: e.stagedAt === undefined ? 'ready' : 'staged', path: e.path }
}

function unchanged(entries: readonly RecoveryEntry[], expected: RecoveryEntry) {
  const matching = entries.filter(e => e.ownershipRef === expected.ownershipRef)
  return matching.length === 1 && isDeepStrictEqual(matching[0], expected)
}

function save(lock: Lock, entry: RecoveryEntry) {
  lock.save(structuredClone(entry))
  if (!unchanged(lock.all(), entry)) throw Error('Unconfirmed journal update')
}

function observe(lock: Lock, entry: RecoveryEntry, req: RecoveryRequest, paths: string[]) {
  const s = lock.observe(), entries = lock.all()
  const r = s.records.find(row => row.ownershipRef === entry.ownershipRef)
  if (!unchanged(entries, entry) || !r || !consistent(s, entry, r, req) || reservation(entries, entry, paths)) return
  if (s.records.some(row => row !== r && paths.some(path => overlaps(path, row.path)))) return
  return { s, r }
}

function location(s: Snapshot, r: RecordView, destination?: string) {
  const source = !absent(r.path)
  if (destination && source === !absent(destination)) return
  const missing = source ? destination : r.path
  if (missing && registeredPaths(s.repo).some(path => overlaps(path, missing))) return
  if (source) return verified(s, r, r.path) ? 'source' : undefined
  if (destination) return verified(s, r, destination) ? 'destination' : undefined
  if (removed(s.repo, r.path, r.registration)) return 'removed'
}

function reconcile(lock: Lock, entry: RecoveryEntry, req: RecoveryRequest, paths: string[]): Recovered | undefined {
  const { pending, ...before } = entry
  const facts = observe(lock, entry, req, paths)
  if (!facts) return
  const { s, r } = facts
  if (!pending && req.restoreTo === undefined) return verified(s, r, r.path) ? current(entry) : undefined
  const move = pending ?? { action: 'restore' as const, destination: req.restoreTo! }
  const plan = planFor(s, r, move)
  if (!plan || (pending && !isDeepStrictEqual(pending, plan))) return
  const at = location(s, r, plan.destination)
  if (!at) return

  if (!pending) {
    if (plan.action !== 'restore' || at !== 'source' || statSync(r.path).dev !== statSync(s.workRoot).dev) return
    const started = { ...entry, pending: plan }
    save(lock, started)
    const fresh = observe(lock, started, req, paths)
    if (!fresh || !isDeepStrictEqual(planFor(fresh.s, fresh.r, plan), plan) ||
        location(fresh.s, fresh.r, plan.destination) !== 'source') return
    try { git(s.repo, ['worktree', 'move', '--', r.path, plan.destination]) } catch { /* Inspect both paths. */ }
    return reconcile(lock, started, req, paths)
  }

  if (at === 'removed') {
    if (plan.action !== 'purge') return
    save(lock, { ...before, purged: plan })
    return { kind: 'purged', removedBytes: r.bytes }
  }
  const { stagedAt, ...active } = before
  const after = at === 'source' ? before : { ...active, path: plan.destination!, ...(plan.action === 'stage' && { stagedAt: s.now }) }
  save(lock, after)
  return current(after)
}

function completed(e: RecoveryEntry, req: RecoveryRequest) {
  const p = e.purged
  return p && !e.pending && p.action === 'purge' && p.path === e.path && p.repo === e.repo &&
    p.identity === e.made?.identity && p.registration === e.made?.registration &&
    p.ownershipRef === req.ownershipRef && p.outputReceipt === req.outputReceipt &&
    p.attempt === req.attempt && p.revision === req.revision
}

/**
 * Reconcile one interrupted operation under the host lock. Never retry a move or a deletion.
 * An explicit restore starts only from an already settled staged checkout. If timing was lost,
 * retention begins at the first confirmed observation. On uncertainty keep both locations for inspection.
 */
export function recoverCheckout(request: RecoveryRequest, host: RecoveryHost): Recovered {
  const req = { ...request }, inspect: string[] = []
  const unknown: Recovered = { kind: 'unknown', inspect }
  let result: Recovered | undefined
  let active = true
  try {
    host.exclusive(lock => {
      if (!active) return
      active = false
      const matches = lock.all().filter(e => e.ownershipRef === req.ownershipRef)
      if (matches.length !== 1) return
      const entry = structuredClone(matches[0])
      inspect.push(entry.path)
      const target = entry.pending ? entry.pending.destination : req.restoreTo
      if (target !== undefined) inspect.push(target)
      if (entry.attempt !== req.attempt) return
      if (!entry.made) {
        if (!entry.pending && !entry.purged) result = { kind: 'interrupted', path: entry.path }
      } else if (entry.purged) {
        if (completed(entry, req)) result = { kind: 'purged', removedBytes: 0 }
      } else {
        result = reconcile(lock, entry, req, inspect)
      }
    })
    return result ?? unknown
  } catch {
    return unknown
  } finally { active = false }
}
