import { execFile, execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstatSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { basedOn, branchConflict, checkout, marked, marker, rows } from './inspection.ts'
import { prepare, type Managed, type ManagedAdapter } from './prepare.ts'

/** The optional source ref must still point to the commit. Supply an approved short local branch name to create a writer. */
export type CreateRequest = Managed & { ref?: string, seedDigest?: string, branch?: string }
/**
 * What the host keeps about one managed checkout, outside the checkout. Without `made`, creation did not finish
 * and the folder must stay for recovery. Named writers also reserve their branch in the repository's
 * common Git directory (`registry`), which is shared by all linked worktrees.
 */
export type ManagedRecord = {
  path: string, repo: string, revision: string, attempt: string, ref?: string, ownershipRef: string
  branch?: string, registry?: string, seedDigest?: string
  made?: { registration: string, identity: string }
}
/** The host services that every Aiur instance on this machine shares. */
export type ManagedHost = {
  /**
   * Hold one lock across all instances during the visit. `all` returns every checkout in use on this machine,
   * from any repository. `save` replaces the record with the same ownershipRef and is durable when it returns.
   */
  exclusive<T>(visit: (records: { all(): readonly ManagedRecord[], save(record: ManagedRecord): void }) => T): T
  /**
   * Restore a verified seed. Return false only if the checkout is unchanged. Throw if that is unknown.
   */
  restore?(checkout: string, manifestDigest: string): Promise<boolean>
  /** Keep a note outside the checkout, also when creation or the seed fails. */
  log(ownershipRef: string, note: string): void
}

const start = promisify(execFile), owner = 'aiur-owner'
// Run no hooks. Setup starts only after the checkout is verified.
const flags = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'worktree.useRelativePaths=false']
const options = (cwd: string) => ({
  cwd, encoding: 'utf8', maxBuffer: Infinity,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    GIT_CONFIG_NOSYSTEM: '1', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' },
} as const)

// Undefined means that Git refused or could not tell.
function git(cwd: string, ...args: string[]) {
  try {
    return execFileSync('git', [...flags, ...args], { ...options(cwd), stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000 }).replace(/\n$/, '')
  } catch { /* undefined */ }
}

const present = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined
const inside = (path: string, root: string) => path === root || path.startsWith(root + '/')

const bound = ({ repo, revision, ref }: Pick<ManagedRecord, 'repo' | 'revision' | 'ref'>) =>
  ref === undefined || git(repo, 'show-ref', '--verify', '--hash', '--', ref) === revision

// Resolve links in the part that exists, so an alias of a reserved folder is found before the folder is made.
function canonical(path: string): string {
  return present(path) ? realpathSync.native(path) : join(canonical(dirname(path)), basename(path))
}

function identify(record: ManagedRecord) {
  try {
    const now = checkout(record.repo, record.path)
    if (now && now.branch === record.branch && basedOn(record, now.head)) return now
  } catch { /* undefined */ }
}

function sameRequest(a: ManagedRecord, b: ManagedRecord) {
  return a.repo === b.repo && a.path === b.path && a.revision === b.revision && a.attempt === b.attempt &&
    a.ref === b.ref && a.branch === b.branch && a.registry === b.registry &&
    (a.branch === undefined || a.seedDigest === b.seedDigest)
}

function conflicts(record: ManagedRecord, other: ManagedRecord) {
  return record.ownershipRef === other.ownershipRef || branchConflict(record, other) ||
    inside(record.path, other.path) || inside(other.path, record.path) ||
    (record.branch !== undefined && record.made && other.made && (record.made.identity === other.made.identity ||
      record.made.registration === other.made.registration))
}

function branchTaken(repo: string, branch: string, known: string[][]) {
  const name = 'refs/heads/' + branch
  // for-each-ref omits a symbolic ref whose target is still unborn.
  if (git(repo, 'symbolic-ref', '--quiet', '--no-recurse', name) !== undefined) return true
  const refs = git(repo, 'for-each-ref', '--format=%(refname)', 'refs/heads/' + branch.split('/')[0])
  return refs === undefined || refs.split('\n').some(ref => inside(ref, name) || inside(name, ref)) ||
    known.some(row => row.includes('branch ' + name))
}

function owned(record: ManagedRecord, made: ManagedRecord['made']) {
  const now = identify(record)
  try {
    return now && made && now.made.registration === made.registration && now.made.identity === made.identity &&
      marked(made.registration, record.ownershipRef, record.branch) ? now : undefined
  } catch { /* undefined */ }
}

function receipt({ path, ownershipRef, branch }: ManagedRecord, head: string) {
  return { path, head, ownershipRef, ...(branch !== undefined && { branch }) }
}
type Outcome = Awaited<ReturnType<ManagedAdapter>>
type Result = Extract<Outcome, string> | (Extract<Outcome, object> & { branch?: string })

/**
 * Create a detached worktree or a fresh local branch at one exact commit. Never adopt or reset a branch.
 * @param request - Absolute paths of a trusted local repository and of the new folder. Fetch the commit first.
 * Repeat the original inputs for a named writer, including its source ref and seed digest if supplied.
 * @param host - Rejects if the shared lock or records fail before the folder is reserved. Then nothing was created.
 * @returns A verified folder with its ownership receipt and requested branch. A repeat reports its current commit and keeps its work.
 * - `occupied` means the branch or an overlapping folder is in use.
 * - `missingCommit` means that the full commit is not available locally. No other commit is used.
 * - `mismatch` means a different request or registration than expected, or a ref that moved. The folder stays.
 * - `interrupted` means that creation did not finish. The folder and the notes stay for recovery.
 *
 * Only a returned folder may start setup. Check it again before editing.
 */
export async function createManaged(request: CreateRequest, host: ManagedHost): Promise<Result> {
  const { mode, revision, attempt, ref, seedDigest, branch } = request
  if (mode !== 'managed' || typeof attempt !== 'string' || !attempt.trim() || typeof request.path !== 'string' ||
      resolve(request.path) !== request.path || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision)) return 'mismatch'
  const reserved = host.exclusive((records): Result | { record: ManagedRecord } => {
    let repo: string, path: string, known: string[][]
    try {
      repo = realpathSync.native(request.repo)
      path = canonical(request.path)
      known = rows(repo)
    } catch { return 'mismatch' }
    if (git(repo, 'rev-parse', '--show-toplevel') !== repo) return 'mismatch'

    const all = records.all()
    const mine = all.find(record => record.path === path && record.attempt === attempt)
    const record: ManagedRecord = { path, repo, revision, attempt, ownershipRef: mine?.ownershipRef ?? randomUUID() }
    if (ref !== undefined) record.ref = ref
    if (branch !== undefined) {
      if (typeof branch !== 'string' || branch === '@' || branch.startsWith('refs/') ||
          git(repo, 'check-ref-format', '--branch', branch) !== branch) return 'mismatch'
      record.branch = branch
      record.registry = git(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir')
      if (!record.registry) return 'mismatch'
      if (seedDigest !== undefined) record.seedDigest = seedDigest
    }
    if (mine) {
      if (!sameRequest(mine, record) || all.filter(other => conflicts(mine, other)).length !== 1) return 'mismatch'
      if (!mine.made) return 'interrupted'
      if (!bound(mine)) return 'mismatch'
      const now = owned(mine, mine.made)
      return now ? receipt(mine, now.head) : 'mismatch'
    }
    const roots = known.map(row => row[0].slice('worktree '.length))
    if (present(path) || roots.some(root => root && (inside(path, root) || inside(root, path))) ||
        all.some(other => conflicts(record, other)) || (branch !== undefined && branchTaken(repo, branch, known))) return 'occupied'
    if (git(repo, 'cat-file', '-t', revision) !== 'commit') return 'missingCommit'
    if (!bound(record)) return 'mismatch'
    records.save({ ...record })
    return { record }
  })
  if (typeof reserved === 'string' || !('record' in reserved)) return reserved

  const { record } = reserved, { ownershipRef } = record
  try {
    const args = branch === undefined ? ['--detach'] : ['-b', branch]
    const { stderr } = await start('git', [...flags, 'worktree', 'add', ...args, record.path, revision], options(record.repo))
    host.log(ownershipRef, 'created\n' + stderr)
    const initial = identify(record)
    if (!initial || initial.head !== revision) throw Error('the new checkout is not confirmed')
    const { made } = initial
    writeFileSync(join(made.registration, owner), marker(ownershipRef, branch), { flag: 'wx' })
    if (seedDigest !== undefined) {
      const restored = await host.restore?.(record.path, seedDigest) === true
      host.log(ownershipRef, restored ? 'seed restored' : 'seed not used, cold setup')
      if (!restored && git(record.path, 'ls-files', '--others') !== '') throw Error('the failed seed left files')
    }
    // The registration can disappear while the files stay, and the ref can move.
    return host.exclusive(records => {
      const finished = { ...record, made }, now = owned(record, made)
      const [current, other] = records.all().filter(item => conflicts(finished, item))
      if (!current || other || current.made || current.ownershipRef !== ownershipRef || !sameRequest(current, record) ||
          !now || !bound(record) ||
          prepare({ mode: 'borrowed', repo: record.repo, path: record.path, revision }) === 'mismatch') throw Error('the checkout is not confirmed')
      records.save(finished)
      return receipt(record, now.head)
    })
  } catch (error) {
    try { host.log(ownershipRef, 'interrupted\n' + error) } catch { /* The result says it already. */ }
    return 'interrupted'
  }
}
