// Borrow a real Git checkout, bind a local fixture process, and preserve the caller's files.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { prepare } from './prepare.ts'
import { createManaged, type ManagedHost, type ManagedRecord } from './worktree.ts'
import { prepare as restrict, type Observation } from '../agent-sandbox/src/profile.ts'
import { bindWorker, type Host } from '../agent-sandbox/src/binding.ts'
import { finish, type Tree } from '../agent-sandbox/src/cleanup.ts'

function fixture(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'workspace-'))), repo = join(home, 'repo')
  t.after(() => rmSync(home, { recursive: true, force: true }))
  mkdirSync(repo)
  const run = (bin: string, ...args: string[]) => execFileSync(bin, args, {
    cwd: repo, env: { PATH: process.env.PATH, HOME: repo, GIT_CONFIG_NOSYSTEM: '1' },
    encoding: 'utf8', timeout: 5000,
  }).trim()
  run('git', 'init', '-q', '--template=')
  writeFileSync(join(repo, 'subject'), 'before')
  run('git', 'add', 'subject')
  run('git', '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'example')
  return { home, repo, run, revision: run('git', 'rev-parse', 'HEAD') }
}

test('A writer can commit on the assigned branch and resume its draft without editing the borrowed checkout.', async t => {
  const { home, repo, run, revision } = fixture(t)
  const branch = 'aiur/worker', path = join(home, 'writer')
  const request = { mode: 'managed', attempt: 'worker', branch, repo, path, revision } as const
  // One caller supplies the approved name and an in-memory host. Git and the worker process are real.
  let saved: ManagedRecord | undefined
  const host: ManagedHost = { log() {}, exclusive: visit => visit({
    all: () => saved ? [saved] : [], save: record => { saved = structuredClone(record) },
  }) }
  const writer = await createManaged(request, host)
  assert.ok(typeof writer === 'object' && writer.branch === branch)
  const edit = (text: string) => execFileSync(process.execPath, ['-e', "require('node:fs').writeFileSync('subject', process.argv[1])", text], { cwd: writer.path })
  edit('work')
  run('git', '-C', writer.path, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qam', 'work')
  const head = run('git', 'rev-parse', 'refs/heads/' + branch)
  edit('draft')
  assert.deepEqual(await createManaged(request, host), { ...writer, head })
  assert.equal(readFileSync(join(path, 'subject'), 'utf8'), 'draft')
  assert.equal(run('git', 'show', head + ':subject'), 'work')
  assert.deepEqual(prepare({ mode: 'borrowed', repo, path: repo, revision }), { path: repo, head: revision })
})

test('A borrowed checkout pins the worker revision. A dirty checkout refuses reuse without discarding the edit.', async t => {
  const { repo, run, revision } = fixture(t)
  const checkout = { repo, path: repo, revision, mode: 'borrowed' } as const
  const ready = prepare(checkout)
  assert.ok(ready !== 'mismatch')
  const request = { workspaceRef: JSON.stringify([ready.path, ready.head]), profileHash: 'profile', access: 'read', network: 'none', memoryBytes: '268435456', cpuMillis: 500, deadlineMs: 500 } as const
  const target = { kind: 'local', host: 'fixture', grant: 'slot', boot: 'boot' } as const
  const observed: Observation = {
    target, effective: request, binding: 'one', expiresAtMs: 400,
    enforcement: { access: 'tree', network: 'tree', memoryBytes: 'tree', cpuMillis: 'tree', deadlineMs: 'tree' },
  }
  const prepared = restrict({ ...request, target }, observed, 1)
  assert.ok(prepared.kind === 'bound')
  // Real child and local files. Grant, isolation capabilities and tree
  // membership are simulated. This cannot demonstrate OS containment.
  const args = { request: { ...request, target }, prepared, attempt: 'a' }
  let usedBy: string | undefined, starts = 0
  const host: Host = {
    async admit(_, decide) {
      const current = prepare(checkout)
      const match = current !== 'mismatch' && JSON.stringify([current.path, current.head]) === request.workspaceRef
      const { result, use } = decide({ observed: match ? observed : null, nowMs: 2, attempt: args.attempt, usedBy })
      if (use) usedBy = use.attempt
      return result
    },
    async start(workload) {
      assert.equal(workload.effectiveHash, prepared.effectiveHash)
      assert.deepEqual(prepare(checkout), ready)
      starts++
      const worker = run(process.execPath, '-e', "console.log(require('node:fs').readFileSync('subject','utf8'))")
      assert.equal(worker, 'before')
      return { worker: 'fixture' }
    },
  }
  writeFileSync(join(repo, 'subject'), 'caller edit')
  assert.equal((await bindWorker(args, host)).kind, 'unsupported')
  assert.equal(starts, 0)
  assert.equal(readFileSync(join(repo, 'subject'), 'utf8'), 'caller edit')
  writeFileSync(join(repo, 'subject'), 'before')
  assert.equal((await bindWorker(args, host)).kind, 'started')
  assert.equal((await bindWorker(args, host)).kind, 'used')
  assert.equal(starts, 1)
  const tree = { ...target, binding: prepared.binding }
  let members = 1, saved: Tree | null = null, releases = 0
  const close = () => finish(tree, {
    async stop() {}, async observe() { return { ...tree, members, sealed: true } },
  }, { async released() { return saved }, async release(lease) { releases++; return saved = lease } })
  const pending = await close()
  assert.ok(pending.kind === 'observed' && !pending.released)
  members = 0
  const done = await close()
  assert.ok(done.kind === 'observed' && done.released)
  assert.deepEqual(await close(), done)
  assert.equal(releases, 1)
  writeFileSync(join(repo, 'subject'), 'mine')
  assert.equal(prepare(checkout), 'mismatch')
  assert.equal(readFileSync(join(repo, 'subject'), 'utf8'), 'mine')
})
