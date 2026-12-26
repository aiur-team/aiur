import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, lstatSync, openSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { prepare } from './prepare.ts'

// One authorized receipt per call, within a single trusted host and repository.
// The host owns durable records, an exclusive writer fence and fresh observations.
// An unavailable or incomplete source never supplies a positive fact.
export type Receipt = {
  ownershipRef: string, attempt: string, outputReceipt: string
}
export type Request = Receipt & { revision: string, mode: 'report' | 'apply' }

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

export type Snapshot = {
  repo: string, workRoot: string, trashRoot: string, now: number, revision: string,
  mode: 'off' | 'report' | 'apply', idleHours?: number, trashDays?: number, trashBytes?: number,
  records: readonly RecordView[]
}

export type Action = Receipt & {
  revision: string, repo: string,
  action: 'stage' | 'purge', path: string, destination?: string, identity: string,
  registration: string, head: string, bytes: number
}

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
  const result = execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
    cwd, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 10_000, maxBuffer: 16 * 1024 ** 2,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
      GIT_CONFIG_NOSYSTEM: '1', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' },
  })
  if (result.includes('\ufffd')) throw Error('Unknown Git output')
  return result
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

function safe(s: Snapshot, r: RecordView) {
  if (r.mode !== 'managed' || r.treeExited !== true || r.holdsClear !== true || r.safeLocation !== true ||
      r.outputsVerified !== true || (r.ticket !== 'closed' && r.ticket !== 'standalone') ||
      dirname(r.path) !== (r.stagedAt === null ? s.workRoot : s.trashRoot) ||
      !oid.test(r.head) || !oid.test(r.durableHead) || !registered(s.repo, r.path, r)) return false
  if (prepare({ mode: 'borrowed', repo: s.repo, path: r.path, revision: r.head }) === 'mismatch') return false
  for (const rel of git(r.path, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z']).split('\0')) {
    if (rel && (!Object.hasOwn(r.recovered, rel) || !recovered(join(r.path, rel), r.recovered[rel]!))) return false
  }

  // Check detached commits even after a switch back to a published HEAD.
  if (git(r.path, ['stash', 'list', '--format=%H']) ||
      git(r.path, ['cat-file', '-t', r.durableHead]) !== 'commit\n') return false
  const history = git(r.path, ['reflog', 'show', '--format=%H', 'HEAD']).trim().split('\n')
  if (!history.every(id => oid.test(id))) return false
  return !git(r.path, ['rev-list', '--max-count=1', '--stdin'], [r.head, ...history, '^' + r.durableHead, ''].join('\n'))
}

function positive(n: number) {
  return Number.isSafeInteger(n) && n > 0
}

function eligible(s: Snapshot, r: RecordView, idle: number) {
  if (![r.endedAt, r.lastActive, r.stagedAt === null ? 0 : r.stagedAt].every(t => Number.isSafeInteger(t) && t >= 0 && t <= s.now) ||
      ![r.attempt, r.ownershipRef, r.outputReceipt].every(v => typeof v === 'string' && v.trim()) ||
      !Number.isSafeInteger(r.bytes) || r.bytes < 0) return false
  const activity = Math.max(r.endedAt, r.lastActive)
  if (s.now - activity < idle || (r.stagedAt !== null && r.stagedAt < activity)) return false
  if (s.records.filter(x => x.path === r.path || x.registration === r.registration ||
      x.identity === r.identity || x.ownershipRef === r.ownershipRef).length !== 1) return false
  try { return safe(s, r) } catch { return false }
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
    if (age(x) < day || !x.bytes || !eligible(s, x, idle)) continue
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
  if (s.workRoot === s.trashRoot || roots.some(p => realpathSync(p) !== p || p === r.path || p.startsWith(r.path + '/')) ||
      !eligible(s, r, idle * hour)) return 'unconfirmed workspace'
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

// Host records intent outside the worktree and reconciles unresolved actions
// before granting another fence. Never retry an uncertain Git effect here.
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
