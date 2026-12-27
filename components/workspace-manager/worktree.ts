import { execFile, execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { prepare, type Managed, type ManagedAdapter } from './prepare.ts'

/** A pinned worktree for one attempt. Name the full ref that must still point to the commit, if there is one. */
export type CreateRequest = Managed & { ref?: string, seedDigest?: string }
/**
 * What the host keeps about one managed checkout, outside the checkout. Without `made`, creation did not finish
 * and the folder must stay for recovery.
 */
export type ManagedRecord = {
  path: string, repo: string, revision: string, attempt: string, ref?: string, ownershipRef: string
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
const worktrees = (repo: string) => git(repo, 'worktree', 'list', '--porcelain', '-z')?.split('\0\0').map(row => row.split('\0'))

const bound = ({ repo, revision, ref }: Pick<ManagedRecord, 'repo' | 'revision' | 'ref'>) =>
  ref === undefined || git(repo, 'show-ref', '--verify', '--hash', '--', ref) === revision

// Resolve links in the part that exists, so an alias of a reserved folder is found before the folder is made.
function canonical(path: string): string {
  return present(path) ? realpathSync.native(path) : join(canonical(dirname(path)), basename(path))
}

// Read who a folder is. A path or a commit alone proves nothing, because both can be used again.
function identify(repo: string, path: string) {
  try {
    const registration = git(path, 'rev-parse', '--absolute-git-dir'), info = lstatSync(path, { bigint: true })
    const rows = worktrees(repo)?.slice(1).filter(row => row[0] === 'worktree ' + path)
    // A branch at the same commit is not ours to move.
    if (!registration || realpathSync.native(path) !== path || !info.isDirectory() || rows?.length !== 1 || !rows[0].includes('detached')) return
    const head = rows[0].find(line => line.startsWith('HEAD '))?.slice(5)
    return head && head === git(path, 'rev-parse', '--verify', 'HEAD')
      ? { head, made: { registration, identity: info.dev + ':' + info.ino } } : undefined
  } catch { /* undefined */ }
}

function owned(record: ManagedRecord, made: ManagedRecord['made']) {
  const now = identify(record.repo, record.path)
  try {
    return now && made && now.made.registration === made.registration && now.made.identity === made.identity &&
      readFileSync(join(made.registration, owner), 'utf8') === record.ownershipRef ? now : undefined
  } catch { /* undefined */ }
}

/**
 * Create a detached worktree at one exact commit for one attempt, or return the attempt's finished one again.
 * @param request - Absolute paths of a trusted local repository and of the new folder. Fetch the commit first.
 * @param host - Rejects if the shared lock or records fail before the folder is reserved. Then nothing was created.
 * @returns A verified folder with its ownership receipt. A repeat reports the commit it has now and keeps its work.
 * - `occupied` means that another checkout uses this folder, one above it or one inside it.
 * - `missingCommit` means that the full commit is not available locally. No other commit is used.
 * - `mismatch` means a different request or registration than expected, or a ref that moved. The folder stays.
 * - `interrupted` means that creation did not finish. The folder and the notes stay for recovery.
 *
 * Only a returned folder may start setup. Check it again before editing.
 */
export async function createManaged(request: CreateRequest, host: ManagedHost): ReturnType<ManagedAdapter> {
  const { mode, revision, attempt, ref, seedDigest } = request
  if (mode !== 'managed' || typeof attempt !== 'string' || !attempt.trim() || typeof request.path !== 'string' ||
      resolve(request.path) !== request.path || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision)) return 'mismatch'
  let repo: string, path: string
  const reserved = host.exclusive((records): Awaited<ReturnType<ManagedAdapter>> | { record: ManagedRecord } => {
    try {
      repo = realpathSync.native(request.repo)
      path = canonical(request.path)
    } catch { return 'mismatch' }
    const known = worktrees(repo)
    if (!known || git(repo, 'rev-parse', '--show-toplevel') !== repo) return 'mismatch'

    const mine = records.all().find(record => record.path === path && record.attempt === attempt)
    if (mine) {
      if (mine.repo !== repo || mine.revision !== revision || mine.ref !== ref) return 'mismatch'
      if (!mine.made) return 'interrupted'
      if (!bound(mine)) return 'mismatch'
      const now = owned(mine, mine.made)
      return now ? { path, head: now.head, ownershipRef: mine.ownershipRef } : 'mismatch'
    }
    const roots = [...records.all().map(record => record.path), ...known.map(row => row[0].slice('worktree '.length))]
    if (present(path) || roots.some(root => root && (inside(path, root) || inside(root, path)))) return 'occupied'
    if (git(repo, 'cat-file', '-t', revision) !== 'commit') return 'missingCommit'
    if (!bound({ repo, revision, ref })) return 'mismatch'
    const record = { path, repo, revision, attempt, ...(ref !== undefined && { ref }), ownershipRef: randomUUID() }
    records.save(record)
    return { record }
  })
  if (typeof reserved === 'string' || !('record' in reserved)) return reserved

  const { record } = reserved, { ownershipRef } = record
  try {
    const { stderr } = await start('git', [...flags, 'worktree', 'add', '--detach', record.path, revision], options(record.repo))
    host.log(ownershipRef, 'created\n' + stderr)
    const made = identify(record.repo, record.path)?.made
    if (made) writeFileSync(join(made.registration, owner), ownershipRef, { flag: 'wx' })
    if (made && seedDigest !== undefined) {
      const restored = await host.restore?.(record.path, seedDigest) === true
      host.log(ownershipRef, restored ? 'seed restored' : 'seed not used, cold setup')
      if (!restored && git(record.path, 'ls-files', '--others') !== '') throw Error('the failed seed left files')
    }
    // The registration can disappear while the files stay, and the ref can move.
    return host.exclusive(records => {
      const current = records.all().find(item => item.ownershipRef === ownershipRef), now = owned(record, made)
      if (!current || current.made || !now || !bound(record) ||
          prepare({ mode: 'borrowed', repo: record.repo, path: record.path, revision }) === 'mismatch') throw Error('the checkout is not confirmed')
      records.save({ ...record, made })
      return { path: record.path, head: now.head, ownershipRef }
    })
  } catch (error) {
    try { host.log(ownershipRef, 'interrupted\n' + error) } catch { /* The result says it already. */ }
    return 'interrupted'
  }
}
