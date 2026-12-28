import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { planBranch } from '../src/branch.ts'
import { checkpoint, checkpointDigest, type CheckpointHost, type Entry, type Milestone,
  type Publication } from './checkpoint.mts'

function fixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'checkpoint-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const checkout = join(dir, 'writer'), remote = join(dir, 'remote.git')
  function git(cwd: string, ...args: string[]) {
    return execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
      '-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8', stdio: 'pipe',
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file' } }).trimEnd()
  }
  const local = (...args: string[]) => git(checkout, ...args)
  const bare = (...args: string[]) => git(remote, ...args)
  git(dir, 'init', '-b', 'v1', checkout)
  git(dir, 'init', '--bare', '-b', 'v1', remote)
  writeFileSync(join(checkout, 'notes'), 'original')
  local('add', '--', 'notes')
  local('commit', '-m', 'base')
  const base = local('rev-parse', 'HEAD')
  const task = { project: 'demo/repo', repoId: 'R', issue: '42', issueId: 'I', generation: '1',
    workKey: 'task', holder: 'writer', claimGeneration: '1', scope: 'code', role: 'writer',
    target: 'v1', slug: 'example', announce: false, base } as const
  const { branch, ref } = planBranch(task)!
  local('switch', '-c', branch)
  local('push', remote, 'refs/heads/v1', ref)
  writeFileSync(join(checkout, 'notes'), 'unfinished')
  writeFileSync(join(checkout, 'code.js'), 'const n = 1')
  local('add', '--', 'code.js')
  const request: Milestone = { task, checkout, op: 'one', parent: base, tree: local('write-tree'), paths: ['code.js'],
    upstream: base, pull: null, policy: 'reviewed', inputs: 'node24' }
  const journal = join(dir, 'journal')
  writeFileSync(journal, '[]')
  const calls = { tests: 0, commits: 0, pushes: 0 }
  const outcomes = new Map<string, string>()
  let delivered: string | null = null
  const facts: Publication = { base, capacity: true, batchReady: true, nowMs: 1, review: null, window: {
    target: 'demo/repo/v1', revision: 'reviewed', observedAtMs: 0, expiresAtMs: 2, complete: true,
    healthy: true, limit: 1, freezeAbove: null, reserved: [task.workKey], pulls: []
  } }
  const id = { operation: 'syntax', environment: 'node24', kind: 'fixture' } as const
  function check(next: Milestone) {
    calls.tests++
    execFileSync(process.execPath, ['--check', '-'], { cwd: dir, input: local('show', next.tree + ':code.js'),
      env: {}, stdio: 'pipe' })
    return { required: [id], observations: [{ observationId: next.op, id, digest: checkpointDigest(next),
      producer: 'fixture', attempt: '1', result: 'pass' as const, evidence: next.tree }] }
  }
  const approved = { commit: structuredClone(request), push: structuredClone(request), checks: check(request) }
  // One simulated supervisor. Only this fixture can change the disposable destinations.
  const host: CheckpointHost = {
    approved: effect => approved[effect],
    checks: () => approved.checks,
    records: () => JSON.parse(readFileSync(journal, 'utf8')),
    record(entry: Entry) {
      const others = host.records().filter(row => row.request.op !== entry.request.op)
      writeFileSync(journal, JSON.stringify([...others, entry]))
    },
    commit(next, branchRef) {
      assert.deepEqual(next, approved.commit)
      assert.equal(branchRef, ref)
      calls.commits++
      const commit = local('commit-tree', next.tree, '-p', next.parent, '-m', 'Checked milestone')
      local('update-ref', '--no-deref', ref, commit, next.parent)
      outcomes.set(next.op, commit)
    },
    committed: op => outcomes.get(op) ?? null,
    publication: () => facts,
    remote: branchRef => ({ head: bare('rev-parse', branchRef), op: delivered }),
    push(next, branchRef, commit) {
      assert.deepEqual(next, approved.push)
      assert.equal(branchRef, ref)
      assert.equal(bare('rev-parse', ref), next.upstream)
      calls.pushes++
      local('push', '--no-force', '--no-follow-tags', '--recurse-submodules=no', remote, commit + ':' + ref)
      delivered = next.op
    }
  }
  return { request, local, bare, ref, host, calls, facts, approved, check }
}

test('one checked milestone advances only its assigned branch and preserves unfinished edits', t => {
  const { request, host, local, bare, ref, calls } = fixture(t)
  const result = checkpoint(request, host)
  const commit = bare('rev-parse', ref)
  assert.notEqual(commit, request.parent)
  assert.equal(commit, local('rev-parse', 'HEAD'))
  assert.equal(bare('show', '-s', '--format=%P %T', commit), request.parent + ' ' + request.tree)
  assert.equal(bare('rev-parse', 'v1'), request.parent)
  assert.equal(local('status', '--porcelain'), ' M notes')
  assert.deepEqual(result, { status: 'published', commit })
  assert.deepEqual(checkpoint(request, host), result)
  assert.deepEqual(calls, { tests: 1, commits: 1, pushes: 1 })
})

test('a missing reply after a real push reconciles without repeating any work', t => {
  const { request, host, local, bare, ref, calls } = fixture(t)
  const lost: CheckpointHost = { ...host, push(...args) {
    host.push(...args)
    throw new Error('reply lost')
  } }
  const result = checkpoint(request, lost)
  const commit = local('rev-parse', 'HEAD')
  assert.deepEqual(result, { status: 'held', reason: 'unconfirmed push', commit })
  assert.equal(bare('rev-parse', ref), commit)
  assert.deepEqual(checkpoint(request, host), { status: 'published', commit })
  assert.deepEqual(calls, { tests: 1, commits: 1, pushes: 1 })
})
