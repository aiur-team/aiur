import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { prepare } from './prepare.ts'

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
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/

// Only trusted repositories and native registered worktrees. Fail closed on
// unreadable output, missing history, timeouts and unexpected path encodings.
function git(cwd: string, args: string[], input?: string) {
  const result = spawnSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
    cwd, input, encoding: 'utf8', maxBuffer: 16 * 1024 ** 2,
    // Bound observations. Never kill a large native removal partway through.
    timeout: args[0] === 'worktree' && args[1] === 'remove' ? 0 : 10_000,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
      GIT_CONFIG_NOSYSTEM: '1', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' },
  })
  if (result.error || result.status !== 0 || result.stderr || result.stdout.includes('\ufffd')) {
    throw Error('Unknown Git output')
  }
  return result.stdout
}

function recovered(file: string, expected: string) {
  if (!/^[a-f0-9]{64}$/.test(expected) || !lstatSync(file).isFile() || realpathSync(file) !== file) return false
  const fd = openSync(file, 'r')
  try {
    const digest = createHash('sha256'), block = Buffer.alloc(64 * 1024)
    for (let n; (n = readSync(fd, block)) > 0;) digest.update(block.subarray(0, n))
    return digest.digest('hex') === expected
  } finally {
    closeSync(fd)
  }
}

function absent(path: string) {
  return !lstatSync(path, { throwIfNoEntry: false })
}

function rows(repo: string) {
  return git(repo, ['worktree', 'list', '--porcelain', '-z']).split('\0\0').map(row => row.split('\0'))
}

function registered(repo: string, path: string, r: RecordView) {
  const info = statSync(path, { bigint: true })
  if (realpathSync(path) !== path || info.dev + ':' + info.ino !== r.identity ||
      !lstatSync(join(path, '.git')).isFile() || realpathSync(r.registration) !== r.registration ||
      git(path, ['rev-parse', '--absolute-git-dir']) !== r.registration + '\n' ||
      readFileSync(join(r.registration, 'gitdir'), 'utf8') !== join(path, '.git') + '\n') return false
  const matches = rows(repo).slice(1).filter(row => row[0] === 'worktree ' + path)
  return matches.length === 1 && matches[0]!.includes('HEAD ' + r.head)
    && !matches[0]!.some(v => /^(locked|prunable)( |$)/.test(v))
}

function localWork(repo: string, r: RecordView) {
  // A paused rebase can keep the only copy of edits in its private autostash.
  // These operations may have clean status and an empty shared stash list.
  const pending = /^(rebase-|sequencer|REBASE_|MERGE_|AUTO_MERGE|SQUASH_MSG|REVERT_|CHERRY_PICK_|BISECT_|NOTES_MERGE_)/
  if (readdirSync(r.registration).some(v => pending.test(v) || v.endsWith('.lock'))) return 'unfinished Git operation'
  if (prepare({ mode: 'borrowed', repo, path: r.path, revision: r.head }) === 'mismatch') return 'changed checkout'
  for (const rel of git(r.path, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z']).split('\0')) {
    if (rel && (!Object.hasOwn(r.recovered, rel) || !recovered(join(r.path, rel), r.recovered[rel]!))) return 'ignored output'
  }

  // Retention holds unresolved stashes. Shared stashes cannot be attributed to
  // one worktree, so name that scope even when the current tree looks clean.
  if (git(r.path, ['stash', 'list', '--format=%H'])) return 'repository stash'
  if (git(r.path, ['cat-file', '-t', r.durableHead]) !== 'commit\n') return 'missing saved commit'

  // Check detached history after a branch switch, and refs private to this
  // worktree even if the corresponding commits never appeared in HEAD.
  const history = git(r.path, ['reflog', 'show', '--format=%H', 'HEAD']).trim().split('\n')
  const refs = git(r.path, ['for-each-ref', '--format=%(objecttype) %(objectname)',
    'refs/worktree', 'refs/bisect', 'refs/rewritten']).trim().split('\n').filter(Boolean)
  if (refs.some(ref => !ref.startsWith('commit '))) return 'unverified worktree ref'
  if (!absent(join(r.registration, 'ORIG_HEAD'))) history.push(git(r.path, ['rev-parse', '--verify', 'ORIG_HEAD']).trim())
  const commits = [r.head, ...history, ...refs.map(ref => ref.slice(7))]
  if (!commits.every(id => oid.test(id))) return 'unverified history'
  if (git(r.path, ['rev-list', '--max-count=1', '--stdin'], [...commits, '^' + r.durableHead, ''].join('\n'))) {
    return 'unpublished checkout history'
  }
}

function positive(n: number) {
  return Number.isSafeInteger(n) && n > 0
}

function hold(s: Snapshot, r: RecordView, idle: number) {
  if (r.mode !== 'managed' || r.treeExited !== true || r.holdsClear !== true || r.safeLocation !== true) return 'protected'
  if (r.ticket !== 'closed' && r.ticket !== 'standalone') return 'work pending'
  if (r.outputsVerified !== true || !oid.test(r.durableHead)) return 'unverified recovery'
  if (![r.endedAt, r.lastActive, r.stagedAt === null ? 0 : r.stagedAt].every(t => Number.isSafeInteger(t) && t >= 0 && t <= s.now) ||
      ![r.attempt, r.ownershipRef, r.outputReceipt].every(v => typeof v === 'string' && v.trim()) ||
      !Number.isSafeInteger(r.bytes) || r.bytes < 0) return 'unknown evidence'
  const activity = Math.max(r.endedAt, r.lastActive)
  if (s.now - activity < idle || (r.stagedAt !== null && r.stagedAt < activity)) return 'recent activity'
  if (s.records.filter(x => x.path === r.path || x.registration === r.registration ||
      x.identity === r.identity || x.ownershipRef === r.ownershipRef).length !== 1) return 'conflicting ownership'
  try {
    if (dirname(r.path) !== (r.stagedAt === null ? s.workRoot : s.trashRoot) ||
        !oid.test(r.head) || !registered(s.repo, r.path, r)) return 'unconfirmed registration'
    return localWork(s.repo, r)
  } catch { return 'incomplete inspection' }
}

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
  const common = { ownershipRef: r.ownershipRef, attempt: r.attempt, outputReceipt: r.outputReceipt,
    revision: s.revision, repo: s.repo, path: r.path, identity: r.identity,
    registration: r.registration, head: r.head, bytes: r.bytes }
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
  return absent(plan.path) && absent(plan.registration) &&
    !rows(plan.repo).some(row => row[0] === 'worktree ' + plan.path)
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
