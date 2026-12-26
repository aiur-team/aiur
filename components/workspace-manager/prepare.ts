import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'

// repo is a trusted local repository root. path selects the exact worktree.
type Checkout = { repo: string, path: string, revision: string }
type Verified = { path: string, head: string }
/** A caller-owned checkout to inspect at a pinned commit without taking ownership. */
export type Borrowed = Checkout & { mode: 'borrowed' }
/** A request for a separate worktree owned by a single attempt. */
export type Managed = Checkout & { mode: 'managed', attempt: string }
/** Create the managed checkout and return its ownership receipt or a specific reason preparation failed. */
export type ManagedAdapter = (request: Managed) => Promise<
  (Verified & { ownershipRef: string }) | 'occupied' | 'mismatch' | 'missingCommit' | 'interrupted'
>

function git(cwd: string, ...args: string[]) {
  // Ignore inherited Git directory/index overrides and suppress index refresh writes.
  // Keep the user's own ignore file and filters, or a clean checkout looks edited.
  return execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000, maxBuffer: Infinity,
    env: { PATH: process.env.PATH, HOME: process.env.HOME,
      XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, GIT_CONFIG_NOSYSTEM: '1',
      GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' },
  }).replace(/\n$/, '')
}

function identity(root: string) {
  if (realpathSync(git(root, 'rev-parse', '--show-toplevel')) !== root) return
  return realpathSync(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'))
}

/**
 * Check that a borrowed worktree belongs to the expected repository and is clean at the pinned commit.
 * Recheck before editing.
 */
export function prepare(request: Borrowed): Verified | 'mismatch' {
  if (request.mode !== 'borrowed' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(request.revision)) {
    return 'mismatch'
  }
  try {
    const path = realpathSync(request.path)
    const repo = realpathSync(request.repo)
    const id = identity(path)
    if (!id || (path !== repo && id !== identity(repo))) return 'mismatch'
    const head = git(path, 'rev-parse', '--verify', 'HEAD')
    if (head !== request.revision || git(path, 'cat-file', '-t', head) !== 'commit') return 'mismatch'

    // A clean status can hide assume-unchanged or skip-worktree entries.
    const entries = git(path, 'ls-files', '-v', '-z')
    if (entries.split('\0').some(entry => entry && !entry.startsWith('H '))) return 'mismatch'
    if (git(path, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=none')) {
      return 'mismatch'
    }
    return git(path, 'rev-parse', '--verify', 'HEAD') === head ? { path, head } : 'mismatch'
  } catch {
    return 'mismatch'
  }
}
