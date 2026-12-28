// Stop real processes in the middle of setup, edits and cleanup, then continue from the saved records.
// Git, folders and process stops are real. The worker is a small fake, and the host facts for cleanup are supplied.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { cleanup, type Host, type RecordView, type Snapshot } from '../cleanup.ts'
import { createManaged, type CreateRequest, type ManagedHost } from '../worktree.ts'

import { recoverCheckout, type RecoveryEntry as Entry, type RecoveryHost } from '../recovery.ts'

type Stop = 'before confirmation' | 'before the move' | 'after the move'
const day = 86_400_000, gitEnv = { PATH: process.env.PATH, HOME: '/nonexistent', GIT_CONFIG_NOSYSTEM: '1' }

/** The records of one machine. The lock ends with its process, and a saved record survives it. `stop` kills the process there. */
function openStore(state: string, stop?: Stop) {
  const file = join(state, 'records.json'), die = (at: Stop) => { if (stop === at) process.kill(process.pid, 'SIGKILL') }
  const entries = (): Entry[] => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
  function save(entry: Entry) {
    writeFileSync(file + '.new', JSON.stringify([...entries().filter(({ ownershipRef }) => ownershipRef !== entry.ownershipRef), entry]))
    renameSync(file + '.new', file)
    return entry
  }
  function locked<T>(visit: () => T): T {
    const lock = new DatabaseSync(join(state, 'lock.sqlite'), { timeout: 5000 })
    try { lock.exec('begin immediate'); return visit() } finally { lock.close() }
  }
  /** Close the open move. `done` says whether it happened. */
  function finish({ pending, ...entry }: Entry, done: boolean, now: number) {
    if (!done || !pending) return save(entry)
    const { stagedAt: _, ...active } = entry
    if (pending.action === 'purge') return save({ ...entry, purged: pending })
    return save({ ...active, path: pending.destination!, ...(pending.action === 'stage' && { stagedAt: now }) })
  }
  let visits = 0
  const managed: ManagedHost = {
    exclusive: visit => locked(() => {
      if (++visits === 2) die('before confirmation')
      return visit({ all: () => entries().filter(entry => !entry.purged), save })
    }),
    log: (ref, note) => appendFileSync(join(state, 'log'), ref + ' ' + note + '\n'),
  }
  return { state, entries, save, locked, finish, die, managed }
}
type Store = ReturnType<typeof openStore>

type Place = { repo: string, jobs: string, trash: string, now: number }

/** Simulate host claims and durable copies. Inspect the real checkout only when the journal has no open move. */
function observation({ entries }: Store, { repo, jobs, trash, now }: Place): Snapshot {
  const view = ({ path, attempt, ownershipRef, made, stagedAt, revision, pending }: Entry): RecordView => ({
    mode: 'managed', path, attempt, ownershipRef, ...made!, stagedAt: stagedAt ?? null,
    head: pending?.head ?? git(path, 'rev-parse', 'HEAD'), outputReceipt: 'saved',
    bytes: pending?.bytes ?? used(path), endedAt: 1, lastActive: 1, ticket: 'closed',
    treeExited: true, holdsClear: true, safeLocation: true, outputsVerified: true, recovered: {}, durableHead: revision,
  })
  return { repo, workRoot: jobs, trashRoot: trash, now, revision: 'r', mode: 'apply',
    records: entries().filter(({ made, purged }) => made && !purged).map(view) }
}

function cleaner(store: Store, place: Place): Host {
  const { entries, save, locked, finish, die } = store
  const find = (ref: string) => entries().find(({ ownershipRef }) => ownershipRef === ref)!
  return { exclusive: visit => locked(() => visit({
    observe: () => observation(store, place),
    begin(plan) {
      if (find(plan.ownershipRef).pending) return false
      save({ ...find(plan.ownershipRef), pending: plan })
      die('before the move')
      return true
    },
    finish({ ownershipRef }, outcome) { die('after the move'); finish(find(ownershipRef), outcome === 'applied', place.now) },
  })) }
}

function recoveryHost(store: Store, now: number, change?: (s: Snapshot) => void): RecoveryHost {
  const home = dirname(store.state)
  const place = { repo: join(home, 'repo'), jobs: join(home, 'jobs'), trash: join(home, 'trash'), now }
  return { exclusive: visit => store.locked(() => visit({
    all: store.entries,
    observe() {
      const s = observation(store, place)
      change?.(s)
      return s
    },
    save(entry) {
      if (!entry.pending) store.die('after the move')
      store.save(entry)
      if (entry.pending) store.die('before the move')
    },
  })) }
}

function reopen(store: Store, ref: string, now: number, restoreTo?: string) {
  const attempt = store.entries().find(e => e.ownershipRef === ref)?.attempt ?? ''
  return recoverCheckout({ ownershipRef: ref, attempt, outputReceipt: 'saved', revision: 'r', restoreTo },
    recoveryHost(store, now))
}

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: gitEnv }).trim()
const present = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined

function machine(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'recover checkout '))), at = (name: string) => join(home, name)
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const repo = at('repo'), jobs = at('jobs'), trash = at('trash'), state = at('state')
  for (const path of [repo, jobs, trash, state]) mkdirSync(path)
  git(repo, 'init', '-q', '-b', 'main', '--template=')
  writeFileSync(join(repo, 'subject'), 'first')
  writeFileSync(join(repo, 'render.bin'), Buffer.alloc(300_000, 7))
  writeFileSync(join(repo, '.gitignore'), 'logs/\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'first')
  const revision = git(repo, 'rev-parse', 'HEAD'), store = openStore(state)
  const ask = (name: string, more: Partial<CreateRequest> = {}): CreateRequest => ({ mode: 'managed', repo, path: join(jobs, name), revision, attempt: name, ...more })
  async function make(name: string) {
    const made = await createManaged(ask(name), store.managed)
    assert.ok(typeof made === 'object', String(made))
    return made
  }
  const clean = (ref: string, now: number) => {
    const { attempt } = store.entries().find(({ ownershipRef }) => ownershipRef === ref)!
    return cleanup({ ownershipRef: ref, attempt, outputReceipt: 'saved', revision: 'r', mode: 'apply' }, cleaner(store, { repo, jobs, trash, now }))
  }
  return { home, repo, jobs, trash, state, revision, store, ask, make, clean }
}

/** Run a step in its own process, which is killed at `stop`. */
function killed(state: string, stop: Stop | undefined, body: string, input: object) {
  const from = (name: string) => JSON.stringify(new URL(name, import.meta.url).href)
  // The child gets the source of the helpers. Importing this file would start the tests again.
  const source = `import { appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process'
    import { dirname, join } from 'node:path'; import { DatabaseSync } from 'node:sqlite'; import { cleanup } from ${from('../cleanup.ts')}; import { createManaged } from ${from('../worktree.ts')}; import { recoverCheckout } from ${from('../recovery.ts')}
    ${openStore.toString()}
    ${cleaner.toString()}
    const gitEnv = ${JSON.stringify(gitEnv)}, git = ${git.toString()}, present = ${present.toString()}
    const used = ${used.toString()}
    ${[observation, recoveryHost, reopen].join('\n')}
    const { state, stop, input } = JSON.parse(process.argv[1]), store = openStore(state, stop)
    ${body}`
  const { signal, stderr } = spawnSync(process.execPath, ['--input-type=module', '--eval', source, JSON.stringify({ state, stop, input })], { encoding: 'utf8', timeout: 20_000 })
  assert.equal(signal, 'SIGKILL', stderr)
}
const setUp = 'await createManaged(input, store.managed)'
const tidy = `cleanup(input.request, cleaner(store, input.place))`

/** Every file with its content, and what Git says about the folder. */
function contents(path: string) {
  const files = readdirSync(path, { recursive: true, withFileTypes: true }).filter(file => file.isFile()).map(file => join(file.parentPath, file.name)).sort()
  return { files: files.map(file => [file, readFileSync(file, 'base64')]), head: git(path, 'rev-parse', 'HEAD'), status: git(path, '--no-optional-locks', 'status', '--porcelain', '--ignored') }
}
/** Allocated bytes below these folders. */
const used = (...roots: string[]) => roots.flatMap(root => readdirSync(root, { recursive: true, encoding: 'utf8' }).map(name => lstatSync(join(root, name)).blocks * 512)).reduce((a, b) => a + b, 0)

test('a setup and a worker that were killed keep their folders and logs while a clean sibling is removed', async t => {
  const { jobs, state, trash, store, ask, make, clean } = machine(t)
  killed(state, 'before confirmation', setUp, ask('setup'))
  const [unfinished] = store.entries(), worker = await make('worker'), sibling = await make('sibling')
  killed(state, undefined, `mkdirSync(join(input.path, 'logs')); writeFileSync(join(input.path, 'logs/run.log'), 'step 1'); writeFileSync(join(input.path, 'subject'), 'mine'); process.kill(process.pid, 'SIGKILL')`, worker)
  const paths = [unfinished.path, worker.path], look = () => [...paths.map(contents), readFileSync(join(state, 'log'), 'utf8')], before = look()
  assert.deepEqual(reopen(store, unfinished.ownershipRef, 1), { kind: 'interrupted', path: join(jobs, 'setup') })
  assert.equal(await createManaged(ask('setup'), store.managed), 'interrupted', 'a repeat does not take it over')
  assert.deepEqual(reopen(store, worker.ownershipRef, 1), { kind: 'unknown', inspect: [worker.path] })
  assert.deepEqual(await make('worker'), worker)
  assert.deepEqual([clean(unfinished.ownershipRef, 9 * day), clean(worker.ownershipRef, 9 * day)], [{ kind: 'preserved', reason: 'receipt' }, { kind: 'preserved', reason: 'changed checkout' }])
  assert.equal(clean(sibling.ownershipRef, 9 * day).kind, 'staged')
  assert.equal(clean(sibling.ownershipRef, 16 * day).kind, 'purged')
  assert.deepEqual([look(), readdirSync(jobs).sort(), readdirSync(trash)], [before, ['setup', 'worker'], []])
  // The direct way needs the caller to know all this. Git alone removes the killed setup without a question.
  git(unfinished.repo, 'worktree', 'remove', unfinished.path)
  assert.equal(present(unfinished.path), false)
})

test('a named writer keeps its branch reservation after a process stop, and only its own branch can move or recover', async t => {
  const { repo, jobs, trash, state, store, ask, clean, revision } = machine(t)
  const stopped = ask('stopped', { branch: 'aiur/stopped' })
  killed(state, 'before confirmation', setUp, stopped)
  const [unfinished] = store.entries()
  assert.equal(git(stopped.path, 'branch', '--show-current'), stopped.branch)
  assert.deepEqual(reopen(store, unfinished.ownershipRef, 1), { kind: 'interrupted', path: stopped.path })
  assert.equal(await createManaged(stopped, store.managed), 'interrupted')
  assert.equal(await createManaged(ask('other', { branch: stopped.branch }), store.managed), 'occupied')

  const branch = 'aiur/ready', request = ask('writer', { branch })
  const job = await createManaged(request, store.managed)
  assert.ok(typeof job === 'object')
  const { ownershipRef, path } = job
  const recover = (destination?: string) => reopen(openStore(state), ownershipRef, 10 * day, destination)
  assert.deepEqual(recover(), { kind: 'ready', path })
  git(path, 'switch', '-q', '--detach')
  assert.equal(clean(ownershipRef, 9 * day).kind, 'preserved')
  assert.deepEqual(recover(), { kind: 'unknown', inspect: [path] })
  git(path, 'switch', '-q', branch)
  const stage = { ownershipRef, attempt: 'writer', outputReceipt: 'saved', revision: 'r', mode: 'apply' }
  killed(state, 'after the move', tidy, { request: stage, place: { repo, jobs, trash, now: 9 * day } })
  const saved = store.entries(), moved = saved.find(e => e.ownershipRef === ownershipRef)!.pending!.destination!
  git(moved, 'branch', '-m', 'renamed')
  assert.deepEqual(recover(), { kind: 'unknown', inspect: [path, moved] })
  assert.deepEqual(store.entries(), saved)
  git(moved, 'branch', '-m', branch)
  assert.deepEqual(recover(), { kind: 'staged', path: moved })
  assert.deepEqual(recover(path), { kind: 'ready', path })
  assert.deepEqual(await createManaged(request, store.managed), job)
  assert.equal(git(path, 'symbolic-ref', 'HEAD'), 'refs/heads/' + branch)
  assert.equal(clean(ownershipRef, 11 * day).kind, 'staged')
  assert.equal(clean(ownershipRef, 18 * day).kind, 'purged')
  assert.equal(git(repo, 'rev-parse', 'refs/heads/' + branch), revision)
  assert.equal(git(stopped.path, 'branch', '--show-current'), stopped.branch)
})

test('another machine prepares the exact commit without the files or the seed of the first one', async t => {
  const a = machine(t), b = machine(t)
  killed(a.state, 'before confirmation', setUp, a.ask('job'))
  const before = contents(join(a.jobs, 'job'))
  // B has the same history, but the requested commit is newer than its copy.
  writeFileSync(join(a.repo, 'subject'), 'second')
  git(a.repo, 'commit', '-qam', 'second')
  const revision = git(a.repo, 'rev-parse', 'HEAD'), request = b.ask('job', { revision, seedDigest: 'only on A' })
  assert.equal(await createManaged(request, b.store.managed), 'missingCommit')
  assert.deepEqual([b.store.entries(), readdirSync(b.jobs)], [[], []])
  git(b.repo, 'fetch', '-q', a.repo, 'main')
  const made = await createManaged(request, b.store.managed)
  assert.ok(typeof made === 'object')
  assert.deepEqual([made.head, readFileSync(join(made.path, 'subject'), 'utf8'), git(made.path, 'status', '--porcelain')], [revision, 'second', ''])
  assert.deepEqual(contents(join(a.jobs, 'job')), before)
})

test('a lost staging reply is settled once from the disk, and only the later removal frees space', async t => {
  const { repo, jobs, trash, state, store, make, clean } = machine(t), job = await make('job'), space = () => used(jobs, trash)
  const input = { request: { ownershipRef: job.ownershipRef, attempt: 'job', outputReceipt: 'saved', revision: 'r', mode: 'apply' }, place: { repo, jobs, trash, now: 9 * day } }
  const full = space()
  // The first stop comes before the move. Nothing happened, so the folder is still in use.
  killed(state, 'before the move', tidy, input)
  for (let i = 0; i < 2; i++) assert.deepEqual(reopen(openStore(state), job.ownershipRef, 9 * day), { kind: 'ready', path: job.path })
  killed(state, 'after the move', tidy, input)
  assert.deepEqual([present(job.path), store.entries()[0].path, store.entries()[0].pending?.action], [false, job.path, 'stage'])
  const staged = reopen(openStore(state), job.ownershipRef, 10 * day)
  assert.ok(staged.kind === 'staged')
  // A second recovery changes nothing, and the rest period does not start again.
  const saved = store.entries()
  assert.deepEqual([reopen(openStore(state), job.ownershipRef, 12 * day), store.entries(), saved[0].stagedAt], [staged, saved, 10 * day])
  assert.ok(full > 300_000)
  assert.equal(space(), full, 'a move frees nothing')
  assert.deepEqual(clean(job.ownershipRef, 16 * day), { kind: 'preserved', reason: 'retained' })
  const purge = { ...input, place: { ...input.place, now: 17 * day } }
  killed(state, 'before the move', tidy, purge)
  for (let i = 0; i < 2; i++) assert.deepEqual(reopen(openStore(state), job.ownershipRef, 17 * day), staged)
  assert.deepEqual(store.entries(), saved)
  assert.equal(space(), full)
  killed(state, 'after the move', tidy, purge)
  const bytes = store.entries()[0].pending!.bytes
  assert.ok(bytes > 300_000)
  assert.deepEqual(reopen(openStore(state), job.ownershipRef, 17 * day), { kind: 'purged', removedBytes: bytes })
  assert.deepEqual(reopen(openStore(state), job.ownershipRef, 17 * day), { kind: 'purged', removedBytes: 0 })
  assert.equal(space(), 0)
})

test('a staged checkout returns to an unused path with its registration, and never over another one', async t => {
  const { repo, jobs, state, store, ask, make, clean } = machine(t), job = await make('job')
  clean(job.ownershipRef, 9 * day)
  // Another attempt now uses the old path, and one more reserved a folder that is not there yet.
  const next = await createManaged(ask('job', { attempt: 'next' }), store.managed)
  assert.ok(typeof next === 'object')
  writeFileSync(join(next.path, 'subject'), 'next')
  store.save({ ...store.entries()[0], ownershipRef: 'reserved', path: join(jobs, 'soon'), made: undefined })
  const { path: staged } = store.entries().find(({ ownershipRef }) => ownershipRef === job.ownershipRef)!
  const unknown = (target: string) => ({ kind: 'unknown', inspect: [staged, target] })
  for (const target of [next.path, join(jobs, 'soon')]) assert.deepEqual(reopen(store, job.ownershipRef, 10 * day, target), unknown(target))
  const own = join(jobs, 'own folder'), path = join(jobs, 'job again')
  mkdirSync(own)
  assert.deepEqual([reopen(store, job.ownershipRef, 10 * day, own), readdirSync(own)], [unknown(own), []])
  // Git refuses to move a locked worktree. It stays in the trash, and a later try is free.
  git(repo, 'worktree', 'lock', staged)
  assert.deepEqual(reopen(store, job.ownershipRef, 10 * day, path), unknown(path))
  git(repo, 'worktree', 'unlock', staged)
  const restore = 'reopen(store, input.ref, input.now, input.path)'
  const input = { ref: job.ownershipRef, now: 10 * day, path }
  killed(state, 'before the move', restore, input)
  for (let i = 0; i < 2; i++) assert.deepEqual(reopen(openStore(state), input.ref, input.now), { kind: 'staged', path: staged })
  assert.equal(present(path), false)
  killed(state, 'after the move', restore, input)
  for (let i = 0; i < 2; i++) assert.deepEqual(reopen(openStore(state), input.ref, input.now), { kind: 'ready', path })
  assert.deepEqual(await createManaged(ask('job again', { attempt: 'job' }), store.managed), { ...job, path })
  assert.ok(git(repo, 'worktree', 'list').includes(path))
  assert.equal(readFileSync(join(next.path, 'subject'), 'utf8'), 'next')
  assert.equal(clean(job.ownershipRef, 10 * day).kind, 'staged', 'it is an ordinary checkout again')
})

test('when the disk does not match one answer, the record stays open and nothing is touched', async t => {
  const { repo, jobs, trash, state, store, make } = machine(t), job = await make('job'), other = await make('other')
  const input = { request: { ownershipRef: job.ownershipRef, attempt: 'job', outputReceipt: 'saved', revision: 'r', mode: 'apply' }, place: { repo, jobs, trash, now: 9 * day } }
  killed(state, 'after the move', tidy, input)
  const { path: from, destination: to } = store.entries().find(({ pending }) => pending)!.pending!
  const unknown = { kind: 'unknown', inspect: [from, to] }, saved = store.entries(), check = () => {
    assert.deepEqual(reopen(store, job.ownershipRef, 10 * day, join(jobs, 'new')), unknown)
    assert.deepEqual(store.entries(), saved)
  }
  // Another folder came to the old path.
  mkdirSync(from)
  check()
  // The staged folder is away, and a checkout of the same commit is in its place.
  rmSync(from, { recursive: true })
  renameSync(to!, join(trash, 'away'))
  check()
  renameSync(other.path, to!)
  check()
  assert.deepEqual([contents(to!).status, present(join(trash, 'away')), present(join(jobs, 'new'))], ['', true, false])
  // The checkout is back at its old path, but something is at the new one, too.
  renameSync(join(trash, 'away'), from)
  writeFileSync(join(from, '.git'), 'gitdir: ' + store.entries().find(({ ownershipRef }) => ownershipRef === job.ownershipRef)!.made!.registration + '\n')
  check()
  assert.deepEqual(reopen(store, 'nobody', 10 * day), { kind: 'unknown', inspect: [] })
})

test('a copy, another registration or another owner at the same path is not the recorded checkout', async t => {
  const { jobs, store, make } = machine(t), job = await make('job'), other = await make('other')
  const now = () => reopen(store, job.ownershipRef, day).kind, { registration } = store.entries()[0].made!
  const swap = (file: string, text: string) => { const before = readFileSync(file, 'utf8'); writeFileSync(file, text); assert.equal(now(), 'unknown'); writeFileSync(file, before); assert.equal(now(), 'ready') }
  swap(join(registration, 'aiur-owner'), other.ownershipRef)
  swap(join(job.path, '.git'), readFileSync(join(other.path, '.git'), 'utf8'))
  renameSync(job.path, join(jobs, 'away'))
  cpSync(join(jobs, 'away'), job.path, { recursive: true })
  assert.equal(now(), 'unknown')
  // A folder that somebody deleted by hand is not a finished removal while Git still has its registration.
  rmSync(job.path, { recursive: true })
  const saved = store.entries().find(({ ownershipRef }) => ownershipRef === job.ownershipRef)!
  store.save({ ...saved, pending: { action: 'purge', path: job.path, repo: saved.repo, attempt: saved.attempt,
    ownershipRef: saved.ownershipRef, outputReceipt: 'saved', revision: 'r', ...saved.made!, head: saved.revision, bytes: 1 } })
  assert.equal(now(), 'unknown')
})

test('an edit after a lost stage reply leaves the receipt open for inspection', async t => {
  const { repo, jobs, trash, state, store, make } = machine(t), job = await make('job')
  const request = { ownershipRef: job.ownershipRef, attempt: 'job', outputReceipt: 'saved', revision: 'r', mode: 'apply' }
  killed(state, 'after the move', tidy, { request, place: { repo, jobs, trash, now: 9 * day } })
  const before = store.entries(), { path: from, destination: to } = before[0].pending!
  writeFileSync(join(to!, 'subject'), 'unsaved')
  assert.deepEqual(reopen(store, job.ownershipRef, 10 * day), { kind: 'unknown', inspect: [from, to] })
  assert.deepEqual(store.entries(), before)
  assert.equal(readFileSync(join(to!, 'subject'), 'utf8'), 'unsaved')
})

test('a path cannot prove ownership, even with the right commit and registration', async t => {
  const { repo, jobs, trash, state, store, make } = machine(t), job = await make('job')
  const request = { ownershipRef: job.ownershipRef, attempt: 'job', outputReceipt: 'saved', revision: 'r', mode: 'apply' }
  killed(state, 'after the move', tidy, { request, place: { repo, jobs, trash, now: 9 * day } })
  const saved = store.entries(), entry = saved[0], to = entry.pending!.destination!
  const unknown = { kind: 'unknown', inspect: [job.path, to] }
  const owner = join(entry.made!.registration, 'aiur-owner')
  writeFileSync(owner, 'new owner')
  assert.equal(!present(job.path) && present(to), true, 'a path-only rule would accept the replacement')
  assert.deepEqual(reopen(store, job.ownershipRef, 10 * day), unknown)
  writeFileSync(owner, job.ownershipRef)
  for (const change of [
    (s: Snapshot) => { s.mode = 'report' },
    (s: Snapshot) => { s.revision = 'next' },
    (s: Snapshot) => { s.records[0].treeExited = false },
    (s: Snapshot) => { s.records[0].holdsClear = false },
    (s: Snapshot) => { s.records[0].outputReceipt = '' },
    (s: Snapshot) => { s.records[0].mode = 'borrowed' },
    (s: Snapshot) => { s.records = [] },
  ]) assert.deepEqual(recoverCheckout(request, recoveryHost(store, 10 * day, change)), unknown)
  assert.deepEqual(store.entries(), saved)
  assert.deepEqual(reopen(store, job.ownershipRef, 10 * day), { kind: 'staged', path: to })
})

test('restore is explicit, stays in the authorized root and stops on a new claim under lock', async t => {
  const { home, jobs, store, make, clean } = machine(t), job = await make('job')
  assert.equal(clean(job.ownershipRef, 9 * day).kind, 'staged')
  const before = store.entries(), staged = before[0].path, target = join(jobs, 'new')
  symlinkSync(join(home, 'missing'), join(jobs, 'link'))
  symlinkSync(jobs, join(home, 'alias'))
  for (const dest of [join(home, 'outside'), join(home, 'alias/new'), join(jobs, 'link'), jobs + '/../outside']) {
    assert.deepEqual(reopen(store, job.ownershipRef, 10 * day, dest), { kind: 'unknown', inspect: [staged, dest] })
  }
  assert.deepEqual(store.entries(), before)
  const req = { ownershipRef: job.ownershipRef, attempt: 'job', outputReceipt: 'saved', revision: 'r', restoreTo: target }
  let visits = 0
  const result = recoverCheckout(req, recoveryHost(store, 10 * day, s => {
    if (++visits === 2) s.records[0].holdsClear = false
  }))
  assert.deepEqual(result, { kind: 'unknown', inspect: [staged, target] })
  assert.equal(present(target), false)
  assert.equal(store.entries()[0].pending!.action, 'restore')
  assert.deepEqual(reopen(store, job.ownershipRef, 11 * day), { kind: 'staged', path: staged })
  assert.deepEqual(store.entries(), before)
  assert.deepEqual(reopen(store, job.ownershipRef, 11 * day, target), { kind: 'ready', path: target })
  assert.equal(git(target, 'rev-parse', 'HEAD'), job.head)
})

test('simulated loss of the receipt or a partial purge cannot establish removal', async t => {
  const { repo, jobs, trash, state, store, make, clean } = machine(t), job = await make('job')
  clean(job.ownershipRef, 9 * day)
  const [staged] = store.entries()
  const request = { ownershipRef: job.ownershipRef, attempt: 'job', outputReceipt: 'saved', revision: 'r', mode: 'apply' }
  killed(state, 'before the move', tidy, { request, place: { repo, jobs, trash, now: 18 * day } })
  const [intent] = store.entries()
  renameSync(staged.path, join(trash, 'away'))
  const unknown = { kind: 'unknown', inspect: [staged.path] }
  assert.deepEqual(reopen(store, job.ownershipRef, 18 * day), unknown)
  assert.deepEqual(store.entries(), [intent])
  renameSync(join(trash, 'away'), staged.path)
  git(repo, 'worktree', 'remove', '--', staged.path)
  store.save(staged)
  assert.deepEqual(reopen(store, job.ownershipRef, 19 * day), unknown)
  assert.deepEqual(store.entries(), [staged])
})

test('an altered restore intent cannot redirect the checkout to a different unused path', async t => {
  const { store, jobs, make, clean } = machine(t), job = await make('job')
  clean(job.ownershipRef, 9 * day)
  const source = store.entries()[0].path, requested = join(jobs, 'requested'), changed = join(jobs, 'other')
  const base = recoveryHost(store, 10 * day)
  const host: RecoveryHost = { exclusive: visit => base.exclusive(lock => visit({
    ...lock,
    save(entry) {
      if (entry.pending?.action === 'restore') entry.pending.destination = changed
      lock.save(entry)
    },
  })) }
  const req = { ownershipRef: job.ownershipRef, attempt: 'job', outputReceipt: 'saved', revision: 'r', restoreTo: requested }
  assert.deepEqual(recoverCheckout(req, host), { kind: 'unknown', inspect: [source, requested] })
  assert.deepEqual([present(source), present(requested), present(changed)], [true, false, false])
})
