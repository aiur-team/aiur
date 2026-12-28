import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { RecordView, Snapshot } from './cleanup.ts'
import { prepare } from './prepare.ts'
import type { ManagedRecord } from './worktree.ts'

const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/

// Only trusted repositories and native registered worktrees. Fail closed on
// unreadable output, missing history, timeouts and unexpected path encodings.
/** @internal */
export function git(cwd: string, args: string[], input?: string) {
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

/** @internal */
export function absent(path: string) {
  return !lstatSync(path, { throwIfNoEntry: false })
}

/** @internal */
export function rows(repo: string) {
  return git(repo, ['worktree', 'list', '--porcelain', '-z']).split('\0\0').map(row => row.split('\0'))
}

/** @internal All linked worktrees share one namespace, including reservations made before Git starts. */
export function branchConflict(a: ManagedRecord, b: ManagedRecord) {
  return a.branch !== undefined && b.branch !== undefined && (a.repo === b.repo || a.registry === b.registry) &&
    (a.branch === b.branch || a.branch.startsWith(b.branch + '/') || b.branch.startsWith(a.branch + '/'))
}

/** @internal A named writer may advance its branch, but cannot resume on an unrelated history. */
export function basedOn(record: ManagedRecord, head: string) {
  return record.branch === undefined || (oid.test(record.revision) && oid.test(head) &&
    (head === record.revision || git(record.repo, ['merge-base', '--is-ancestor', record.revision, head]) === ''))
}

/** @internal Resolve both sides of a single live Git registration, including its exact local branch. */
export function checkout(repo: string, path: string) {
  const list = rows(repo)
  const matches = list.slice(1).filter(row => row[0] === 'worktree ' + path)
  if (matches.length !== 1 || matches[0].some(v => /^(locked|prunable)( |$)/.test(v))) return
  const row = matches[0], head = row.find(v => v.startsWith('HEAD '))?.slice(5)
  if (!head || !oid.test(head) || git(path, ['rev-parse', '--verify', 'HEAD']) !== head + '\n') return
  let branch: string | undefined
  if (!row.includes('detached')) {
    const ref = row.find(v => v.startsWith('branch refs/heads/'))
    if (!ref || list.filter(r => r.includes(ref)).length !== 1 ||
        git(path, ['symbolic-ref', '--no-recurse', 'HEAD']) !== ref.slice('branch '.length) + '\n') return
    branch = ref.slice('branch refs/heads/'.length)
  }
  const registration = git(path, ['rev-parse', '--absolute-git-dir']).slice(0, -1)
  const info = statSync(path, { bigint: true })
  if (realpathSync.native(path) !== path || !info.isDirectory() ||
      !lstatSync(join(path, '.git')).isFile() || realpathSync(registration) !== registration ||
      readFileSync(join(registration, 'gitdir'), 'utf8') !== join(path, '.git') + '\n') return
  return { head, branch, made: { registration, identity: info.dev + ':' + info.ino } }
}

/** @internal */
export function registered(repo: string, path: string, r: RecordView) {
  const now = checkout(repo, path)
  return now && now.head === r.head && now.made.identity === r.identity &&
    now.made.registration === r.registration && marked(r.registration, r.ownershipRef, now.branch)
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

/** @internal */
export function positive(n: number) {
  return Number.isSafeInteger(n) && n > 0
}

/** @internal */
export function evidence(s: Snapshot, r: RecordView, idle: number) {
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
}

/** @internal */
export function hold(s: Snapshot, r: RecordView, idle: number) {
  const reason = evidence(s, r, idle)
  if (reason) return reason
  try {
    if (dirname(r.path) !== (r.stagedAt === null ? s.workRoot : s.trashRoot) ||
        !oid.test(r.head) || !registered(s.repo, r.path, r)) return 'unconfirmed registration'
    return localWork(s.repo, r)
  } catch { return 'incomplete inspection' }
}

/** @internal Pin the branch across cleanup moves. Keep existing detached markers unchanged. */
export function marker(ownershipRef: string, branch?: string) {
  return branch === undefined ? ownershipRef : ownershipRef + '\nrefs/heads/' + branch
}

/** @internal Check the private registration, including the marker written by createManaged. */
export function marked(registration: string, ownershipRef: string, branch?: string) {
  const file = join(registration, 'aiur-owner')
  return realpathSync(file) === file && lstatSync(file).isFile() && readFileSync(file, 'utf8') === marker(ownershipRef, branch)
}

/** @internal A missing checkout alone does not establish removal. */
export function removed(repo: string, path: string, registration: string) {
  return absent(path) && absent(registration) && !rows(repo).some(row => row[0] === 'worktree ' + path)
}

/** @internal Bind cleanup and recovery to the identical receipt fields. */
export function actionIdentity(s: Snapshot, r: RecordView) {
  return { ownershipRef: r.ownershipRef, attempt: r.attempt, outputReceipt: r.outputReceipt,
    revision: s.revision, repo: s.repo, path: r.path, identity: r.identity,
    registration: r.registration, head: r.head, bytes: r.bytes }
}
