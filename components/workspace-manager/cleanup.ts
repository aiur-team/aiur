import { realpathSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { absent, actionIdentity, git, hold, positive, registered, removed } from './inspection.ts'

/** Evidence tying one checkout to the attempt that owns it and its saved output. */
export type Receipt = {
  ownershipRef: string, attempt: string, outputReceipt: string
}
/** Inspect or apply cleanup against one authorized receipt and revision. */
export type Request = Receipt & { revision: string, mode: 'report' | 'apply' }

/**
 * Evidence for retaining or cleaning up a checkout. An incomplete or unavailable source can never
 * confirm a condition that would permit deletion.
 */
export type RecordView = Receipt & {
  mode: 'managed' | 'borrowed', path: string, head: string,
  registration: string, identity: string, bytes: number,
  endedAt: number, lastActive: number, stagedAt: number | null,
  // For tracked work "closed" requires fresh terminal evidence and no PR or review.
  ticket: 'closed' | 'standalone' | 'waiting' | 'unknown',
  treeExited: boolean, holdsClear: boolean, safeLocation: boolean,
  // Verified by the store outside the checkout, scoped to this attempt.
  outputsVerified: boolean, recovered: Readonly<Record<string,string>>, durableHead: string
}

/** The host’s current worktrees, cleanup policy and retention limits at one revision. */
export type Snapshot = {
  repo: string, workRoot: string, trashRoot: string, now: number, revision: string,
  mode: 'off' | 'report' | 'apply', idleHours?: number, trashDays?: number, trashBytes?: number,
  records: readonly RecordView[]
}

/** Stage or purge one verified checkout with its identity and revision pinned. */
export type Action = Receipt & {
  revision: string, repo: string,
  action: 'stage' | 'purge', path: string, destination?: string, identity: string,
  registration: string, head: string, bytes: number
}

/** Hold one exclusive writer lock while recording intent, observing the worktree and settling cleanup. */
export type Host = {
  exclusive(visit: (lock: {
    observe(): Snapshot, begin(action: Action): boolean, finish(action: Action, outcome: 'applied' | 'cancelled'): void
  }) => void): void
}

type Result = { kind: 'preserved', reason: string } | { kind: 'unknown' }
  | { kind: 'proposed' | 'staged' | 'purged', plan: Action }

const hour = 3_600_000, day = 24 * hour
// Project expiry before spending the size budget. Protected entries count
// towards usage but never become candidates simply because space is scarce.
function due(s: Snapshot, r: RecordView, idle: number, lifetime: number, limit: number) {
  const staged = s.records.filter(x => x.stagedAt !== null)
  const age = (x: RecordView) => s.now - x.stagedAt!
  if (age(r) < day) return false
  if (age(r) >= lifetime) return true
  if (staged.some(x => !Number.isSafeInteger(x.bytes) || x.bytes < 0 || !Number.isSafeInteger(x.stagedAt))) return false
  for (const key of ['identity', 'registration', 'path', 'ownershipRef'] as const) {
    if (new Set(staged.map(r => r[key])).size !== staged.length) return false
  }
  let total = staged.reduce((sum, x) => sum + x.bytes, 0)
  if (!Number.isSafeInteger(total)) return false
  staged.sort((a,b) => a.stagedAt! - b.stagedAt! || (a.ownershipRef < b.ownershipRef ? -1 : 1))
  for (const x of staged) {
    if (total <= limit) break
    if (age(x) < day || !x.bytes || hold(s, x, idle)) continue
    if (x === r) return true
    total -= x.bytes
  }
  return false
}

function select(req: Request, s: Snapshot): Action | string {
  const idle = s.idleHours === undefined ? 24 : s.idleHours
  const lifetime = s.trashDays === undefined ? 7 : s.trashDays
  const limit = s.trashBytes === undefined ? 100 * 1024 ** 3 : s.trashBytes
  if ((req.mode !== 'report' && req.mode !== 'apply') ||
      (s.mode !== 'apply' && !(s.mode === 'report' && req.mode === 'report')) ||
      !s.revision.trim() || req.revision !== s.revision || !positive(s.now) ||
      ![idle, lifetime, idle * hour, lifetime * day, limit].every(positive)) return 'policy'
  const r = s.records.find(x => x.ownershipRef === req.ownershipRef)
  if (!r || req.attempt !== r.attempt || req.outputReceipt !== r.outputReceipt) return 'receipt'
  const roots = [s.repo, s.workRoot, s.trashRoot]
  if (s.workRoot === s.trashRoot || roots.some(p => realpathSync(p) !== p || p === r.path || p.startsWith(r.path + '/'))) return 'invalid roots'
  const reason = hold(s, r, idle * hour)
  if (reason) return reason
  const common = actionIdentity(s, r)
  if (r.stagedAt !== null) {
    if (!due(s, r, idle * hour, lifetime * day, limit)) return 'retained'
    return { ...common, action: 'purge' }
  }
  const destination = join(s.trashRoot, basename(r.registration))
  if (!absent(destination) || statSync(r.path).dev !== statSync(s.trashRoot).dev) return 'unavailable trash'
  return { ...common, action: 'stage', destination }
}

function apply(plan: Action, record: RecordView) {
  if (plan.action === 'stage') {
    git(plan.repo, ['worktree', 'move', '--', plan.path, plan.destination!])
    return absent(plan.path) && registered(plan.repo, plan.destination!, record)
  }
  git(plan.repo, ['worktree', 'remove', '--', plan.path])
  return removed(plan.repo, plan.path, plan.registration)
}

/**
 * Inspect or perform a permitted cleanup. Leave ambiguous Git effects for the host to reconcile before
 * retrying.
 */
export function cleanup(request: Request, host: Host): Result {
  const req = { ...request }
  let result: Result = { kind: 'preserved', reason: 'no exclusive observation' }
  let active = true
  try {
    host.exclusive(lock => {
      if (!active) return
      active = false
      const plan = select(req, lock.observe())
      if (typeof plan === 'string') {
        result = { kind: 'preserved', reason: plan }
        return
      }
      if (req.mode === 'report') {
        result = { kind: 'proposed', plan }
        return
      }
      result = { kind: 'unknown' }
      if (lock.begin(Object.freeze(plan)) !== true) {
        result = { kind: 'preserved', reason: 'intent refused' }
        return
      }
      const fresh = lock.observe()
      if (!isDeepStrictEqual(select(req, fresh), plan)) {
        lock.finish(plan, 'cancelled')
        result = { kind: 'preserved', reason: 'changed' }
        return
      }
      if (!apply(plan, fresh.records.find(r => r.ownershipRef === plan.ownershipRef)!)) return
      lock.finish(plan, 'applied')
      result = { kind: plan.action === 'stage' ? 'staged' : 'purged', plan }
    })
  } catch {
    // Keep unknown across any interruption after the start of durable intent.
  } finally {
    active = false
  }
  return result
}
