import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, normalize, resolve, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Managed, ManagedAdapter } from './prepare.ts'

// The seed owner supplies checked file hashes and copies its files into an empty directory.
export type Seed = { files: Readonly<Record<string, string>>, restore(directory: string): Promise<void> }
export type Host = {
  db: DatabaseSync // One file shared by every Aiur instance on this host.
  state: string // Logs and seed staging. Keep it outside every checkout.
  seed?: Seed
}
// ref names the fetched branch that must still point at the revision.
export type Request = Managed & { ref?: string }
type Failure = Extract<Awaited<ReturnType<ManagedAdapter>>, string>
export type Created = { path: string, head: string, ownershipRef: string, seeded: boolean }

const overlaps = (a: string, b: string) => a === b || a.startsWith(b + sep) || b.startsWith(a + sep)
const exists = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined

// Resolve directory aliases even when the last parts of the path do not exist yet.
function canonical(path: string) {
  let base = resolve(path)
  const rest: string[] = []
  for (; !exists(base); base = dirname(base)) rest.unshift(basename(base))
  return join(realpathSync(base), ...rest)
}

// The same isolation from inherited Git settings as prepare. Repository hooks never run here.
function git(cwd: string, args: string[], input = ''): Promise<string> {
  return new Promise((done, fail) => {
    const child = execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd, encoding: 'utf8', timeout: 600_000, maxBuffer: Infinity,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
        GIT_CONFIG_NOSYSTEM: '1', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' },
    }, (error, stdout) => error ? fail(error) : done(stdout.replace(/\n$/, '')))
    child.stdin!.on('error', () => {}).end(input)
  })
}

async function registered(repo: string) {
  const list = await git(repo, ['worktree', 'list', '--porcelain', '-z'])
  return list.split('\0\0').filter(Boolean).map(row => {
    const [path, ...facts] = row.split('\0')
    return { path: canonical(path.slice('worktree '.length)), facts }
  })
}

// Registration, commit and clean files must all agree. Files on disk alone prove nothing.
async function verified(repo: string, path: string, revision: string) {
  const row = (await registered(repo)).find(tree => tree.path === path)
  return !!row && row.facts.includes('detached') &&
    await git(path, ['rev-parse', '--verify', 'HEAD']) === revision &&
    await git(path, ['status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none']) === ''
}

// Check the seed in its own directory first, so a broken one never touches the checkout.
async function applySeed(seed: Seed, staging: string, path: string) {
  await seed.restore(staging)
  const names = Object.keys(seed.files)
  const found = readdirSync(staging, { recursive: true, withFileTypes: true }).filter(entry => !entry.isDirectory())
  if (found.length !== names.length || found.some(entry => !entry.isFile())) throw Error('seed files differ from the manifest')
  for (const name of names) {
    if (isAbsolute(name) || normalize(name) !== name || ['..', '.git'].includes(name.split(sep)[0])) throw Error('seed path is unsafe')
    if (createHash('sha256').update(readFileSync(join(staging, name))).digest('hex') !== seed.files[name]) throw Error('seed hash differs: ' + name)
  }
  // Git lists only untracked ignored paths. It refuses paths outside the checkout or behind a link.
  const ignored = await git(path, ['check-ignore', '-z', '--stdin'], names.join('\0') + '\0')
  if (ignored.split('\0').filter(Boolean).length !== names.length) throw Error('seed path is not ignored by Git')
  return () => {
    for (const name of names) {
      mkdirSync(dirname(join(path, name)), { recursive: true })
      copyFileSync(join(staging, name), join(path, name), constants.COPYFILE_EXCL)
    }
  }
}

// Create one detached worktree at an exact commit. The caller runs setup only on success.
// A failure after the reservation keeps the files, the log and the reservation for recovery.
export async function createManaged(request: Request, { db, state, seed }: Host): Promise<Created | Failure> {
  const { mode, attempt, revision, ref } = request
  if (mode !== 'managed' || !attempt || !isAbsolute(request.path) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision)) return 'mismatch'
  let repo: string, path: string, taken: string[]
  try {
    repo = realpathSync(request.repo)
    path = canonical(request.path)
    if (await git(repo, ['rev-parse', '--show-toplevel']) !== repo) return 'mismatch'
    if (await git(repo, ['cat-file', '-t', revision]).catch(() => '') !== 'commit') return 'missingCommit'
    // A missing or moved branch is a new decision for the caller, never a fallback.
    if (ref !== undefined && await git(repo, ['rev-parse', '--verify', '--end-of-options', ref]) !== revision) return 'mismatch'
    taken = [canonical(state), ...(await registered(repo)).map(tree => tree.path)]
  } catch { return 'mismatch' }

  db.exec(`PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS worktrees (
    path TEXT PRIMARY KEY, attempt TEXT UNIQUE NOT NULL, repo TEXT NOT NULL, revision TEXT NOT NULL,
    owner TEXT NOT NULL, ready INTEGER NOT NULL, seeded INTEGER NOT NULL) STRICT`)
  const owner = randomUUID()
  // The write lock covers the overlap check and the insert, across processes.
  db.exec('BEGIN IMMEDIATE')
  let prior: Record<string, unknown> | undefined, occupied = false
  try {
    const rows = db.prepare('SELECT * FROM worktrees').all()
    prior = rows.find(row => row.attempt === attempt)
    occupied = !prior && (exists(path) || [...taken, ...rows.map(row => String(row.path))].some(other => overlaps(path, other)))
    if (!prior && !occupied) db.prepare('INSERT INTO worktrees VALUES (?, ?, ?, ?, ?, 0, 0)').run(path, attempt, repo, revision, owner)
  } finally { db.exec('COMMIT') }
  if (occupied) return 'occupied'
  if (prior) {
    // A repeated call finds the finished tree. It never repairs or resets one.
    if (prior.path !== path || prior.repo !== repo || prior.revision !== revision) return 'mismatch'
    if (!prior.ready) return 'interrupted'
    const head = await git(path, ['rev-parse', '--verify', 'HEAD']).catch(() => '')
    return head === revision && (await registered(repo)).some(tree => tree.path === path)
      ? { path, head, ownershipRef: String(prior.owner), seeded: prior.seeded === 1 } : 'mismatch'
  }

  const logs = join(state, 'logs')
  mkdirSync(logs, { recursive: true })
  const log = (line: string) => appendFileSync(join(logs, owner + '.log'), line + '\n')
  try {
    log('create ' + revision)
    await git(repo, ['worktree', 'add', '--detach', path, revision])
    if (!await verified(repo, path, revision)) throw Error('worktree not confirmed')
    let seeded = false
    if (seed) {
      const staging = mkdtempSync(join(state, 'seed-'))
      try {
        const copy = await applySeed(seed, staging, path).catch(error => log('cold: ' + error.message))
        if (copy) {
          copy()
          seeded = true
        }
      } finally { rmSync(staging, { recursive: true, force: true }) }
      if (!await verified(repo, path, revision)) throw Error('worktree changed before handoff')
    }
    db.prepare('UPDATE worktrees SET ready=1, seeded=? WHERE owner=?').run(Number(seeded), owner)
    log('ready')
    return { path, head: revision, ownershipRef: owner, seeded }
  } catch (error) {
    log('interrupted: ' + (error as Error).message)
    return 'interrupted'
  }
}
