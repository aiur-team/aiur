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
      '-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8', stdio: 'pipe', timeout: 5000,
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
  writeFileSync(join(checkout, '.git/hooks/reference-transaction'), '#!/bin/sh\nexit 1\n', { mode: 0o700 })
  writeFileSync(join(checkout, 'notes'), 'unfinished')
  writeFileSync(join(checkout, 'code.js'), 'const n = 1')
  local('add', '--', 'code.js')
  const request: Milestone = { task, checkout, op: 'one', parent: base, tree: local('write-tree'), paths: ['code.js'],
    upstream: base, pull: null, policy: 'reviewed', inputs: 'node24' }
  const journal = join(dir, 'journal')
  writeFileSync(journal, '[]')
  const calls = { tests: 0, commits: 0, pushes: 0 }
  const saved = join(dir, 'commit'), delivered = join(dir, 'push')
  function receipt(path: string): { op: string, commit: string } | undefined {
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
  }
  const facts: Publication = { base, capacity: true, batchReady: true, nowMs: 1, review: null, window: {
    target: 'demo/repo/v1', revision: 'reviewed', observedAtMs: 0, expiresAtMs: 2, complete: true,
    healthy: true, limit: 1, freezeAbove: null, reserved: [task.workKey], pulls: []
  } }
  const id = { operation: 'syntax', environment: 'node24', kind: 'fixture' } as const
  function check(next: Milestone) {
    calls.tests++
    execFileSync(process.execPath, ['--check', '-'], { cwd: dir, input: local('show', next.tree + ':code.js'),
      env: {}, stdio: 'pipe', timeout: 5000 })
    return { required: [id], observations: [{ observationId: next.op, id, digest: checkpointDigest(next),
      producer: 'fixture', attempt: '1', result: 'pass' as const, evidence: next.tree }] }
  }
  const approved = { commit: structuredClone(request), push: structuredClone(request), checks: check(request) }
  function nextChange(pull: number | null = null) {
    writeFileSync(join(checkout, 'code.js'), 'const n = 2')
    local('add', '--', 'code.js')
    const next = { ...request, op: 'two', pull, parent: local('rev-parse', 'HEAD'),
      tree: local('write-tree'), upstream: bare('rev-parse', ref) }
    approved.commit = approved.push = structuredClone(next)
    approved.checks = check(next)
    return next
  }
  function compete() {
    const other = local('commit-tree', request.tree, '-p', base, '-m', 'Competing edit')
    local('push', remote, other + ':' + ref)
    return other
  }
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
      assert.deepEqual(host.records().find(row => row.request.op === next.op), { request: next, state: 'saving' })
      assert.equal(branchRef, ref)
      assert.equal(local('symbolic-ref', 'HEAD'), ref)
      assert.equal(local('write-tree'), next.tree)
      calls.commits++
      const commit = local('commit-tree', next.tree, '-p', next.parent, '-m', 'Checked milestone')
      local('update-ref', '--no-deref', ref, commit, next.parent)
      writeFileSync(saved, JSON.stringify({ op: next.op, commit }))
    },
    committed(op) {
      const local = receipt(saved)
      return local?.op === op ? local.commit : null
    },
    publication: () => facts,
    remote(branchRef) {
      const head = bare('rev-parse', branchRef), push = receipt(delivered)
      return { head, op: push?.commit === head ? push.op : null }
    },
    push(next, branchRef, commit) {
      assert.deepEqual(next, approved.push)
      assert.deepEqual(host.records().find(row => row.request.op === next.op), { request: next, state: 'sending', commit })
      assert.equal(branchRef, ref)
      if (bare('rev-parse', ref) !== next.upstream) throw new Error('upstream moved')
      calls.pushes++
      local('push', '--no-force', '--no-follow-tags', '--recurse-submodules=no', remote, commit + ':' + ref)
      writeFileSync(delivered, JSON.stringify({ op: next.op, commit }))
    }
  }
  return { request, local, bare, ref, host, calls, facts, approved, nextChange, compete }
}

test('one checked milestone advances only its assigned branch and preserves unfinished edits', t => {
  const { request, host, local, bare, ref, calls } = fixture(t)
  writeFileSync(join(request.checkout, 'code.js'), 'unfinished(')
  const result = checkpoint(request, host)
  const commit = bare('rev-parse', ref)
  assert.notEqual(commit, request.parent)
  assert.equal(commit, local('rev-parse', 'HEAD'))
  assert.equal(bare('show', '-s', '--format=%P %T', commit), request.parent + ' ' + request.tree)
  assert.equal(bare('rev-parse', 'v1'), request.parent)
  assert.equal(local('status', '--porcelain'), ' M code.js\n M notes')
  assert.equal(readFileSync(join(request.checkout, 'code.js'), 'utf8'), 'unfinished(')
  assert.equal(bare('show', ref + ':code.js'), 'const n = 1')
  assert.deepEqual(result, { status: 'published', commit })
  assert.deepEqual(checkpoint(request, host), result)
  assert.deepEqual(calls, { tests: 1, commits: 1, pushes: 1 })
})

for (const missing of ['saving', 'saved', 'sending', 'published'] as const) {
  test('a lost ' + missing + ' journal write stops at that boundary and replays once', t => {
    const { request, host, local, bare, ref, calls } = fixture(t)
    const asked: string[] = []
    const lossy: CheckpointHost = { ...host,
      record(entry) { if (entry.state !== missing) host.record(entry) },
      commit(...args) {
        asked.push('commit')
        host.commit(...args)
      },
      push(...args) {
        asked.push('push')
        host.push(...args)
      }
    }
    const result = checkpoint(request, lossy)
    const commit = local('rev-parse', 'HEAD')
    assert.deepEqual(asked, missing === 'saving' ? [] : missing === 'published' ? ['commit', 'push'] : ['commit'])
    assert.deepEqual(result, { status: 'held', reason: 'unconfirmed journal',
      ...(missing !== 'saving' && { commit }) })
    assert.equal(bare('rev-parse', ref), missing === 'published' ? commit : request.parent)
    const resumed = checkpoint(request, host)
    assert.deepEqual(resumed, { status: 'published', commit: bare('rev-parse', ref) })
    assert.deepEqual(checkpoint(request, host), resumed)
    assert.deepEqual(calls, { tests: 1, commits: 1, pushes: 1 })
  })
}

test('a changed journal request under the right operation is never an acknowledgement', t => {
  const { request, host, calls } = fixture(t)
  let asked = false
  const changed: CheckpointHost = { ...host,
    record(entry) {
      entry.request = { ...entry.request, paths: ['notes'] }
      host.record(entry)
    },
    commit() { asked = true }
  }
  assert.deepEqual(checkpoint(request, changed), { status: 'held', reason: 'unconfirmed journal' })
  assert.equal(asked, false)
  assert.deepEqual(calls, { tests: 1, commits: 0, pushes: 0 })
})

test('a promise cannot confirm a synchronous journal, commit or push', t => {
  const { request, host, calls, local } = fixture(t)
  // @ts-expect-error An asynchronous journal cannot confirm persistence under the lock.
  const record: CheckpointHost['record'] = async () => { throw new Error('journal offline') }
  // @ts-expect-error An asynchronous commit can escape the lock.
  const commit: CheckpointHost['commit'] = async (...args) => host.commit(...args)
  // @ts-expect-error An asynchronous push can escape the lock.
  const push: CheckpointHost['push'] = async (...args) => host.push(...args)
  assert.deepEqual(checkpoint(request, { ...host, record }), { status: 'held', reason: 'unconfirmed journal' })
  assert.deepEqual(checkpoint(request, { ...host, commit }), { status: 'held', reason: 'unconfirmed commit' })
  const head = local('rev-parse', 'HEAD')
  assert.deepEqual(checkpoint(request, { ...host, push }), { status: 'held', reason: 'unconfirmed push', commit: head })
  assert.deepEqual(checkpoint(request, host), { status: 'published', commit: head })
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
  const missing = { ...host, remote: () => ({ head: commit, op: null }) }
  assert.deepEqual(checkpoint(request, missing), result)
  assert.deepEqual(checkpoint(request, host), { status: 'published', commit })
  assert.deepEqual(calls, { tests: 1, commits: 1, pushes: 1 })
})

test('a lost commit reply needs independent proof, then resumes with the same key only', t => {
  const { request, host, local, bare, ref, calls } = fixture(t)
  const interrupted: CheckpointHost = { ...host, commit(...args) {
    host.commit(...args)
    throw new Error('commit reply lost')
  } }
  const held = { status: 'held', reason: 'unconfirmed commit' }
  assert.deepEqual(checkpoint(request, interrupted), held)
  const commit = local('rev-parse', 'HEAD')
  assert.notEqual(commit, request.parent)
  assert.deepEqual(checkpoint(request, { ...host, committed: () => null }), held)
  for (const change of [{ checkout: request.checkout + '/' }, { paths: ['notes'] },
    { task: { ...request.task, base: commit } }]) {
    assert.deepEqual(checkpoint({ ...request, ...change }, host), { status: 'held', reason: 'operation changed' })
  }
  assert.equal(bare('rev-parse', ref), request.parent)
  assert.deepEqual(checkpoint(request, host), { status: 'published', commit })
  assert.deepEqual(calls, { tests: 1, commits: 1, pushes: 1 })
})

test('no evidence of delivery means no second submission or fresh operation', t => {
  const { request, host, local, bare, ref, calls } = fixture(t)
  let attempts = 0
  const disconnected: CheckpointHost = { ...host, push() { attempts++ } }
  const result = checkpoint(request, disconnected)
  const commit = local('rev-parse', 'HEAD')
  assert.deepEqual(result, { status: 'held', reason: 'unconfirmed push', commit })
  assert.deepEqual(checkpoint(request, disconnected), result)
  assert.deepEqual(checkpoint({ ...request, op: 'other' }, host),
    { status: 'held', reason: 'reconcile previous operation' })
  assert.equal(attempts, 1)
  assert.equal(bare('rev-parse', ref), request.parent)
  assert.deepEqual(calls, { tests: 1, commits: 1, pushes: 0 })
})

test('a different repository, checkout, parent, role or branch cannot use the assignment', t => {
  const { request, host, local, calls, approved } = fixture(t)
  const other = { ...request, task: { ...request.task, repoId: 'other' } }
  assert.deepEqual(checkpoint(other, host), { status: 'held', reason: 'commit approval' })
  for (const change of [{ checkout: request.checkout + '/' }, { parent: request.tree }]) {
    approved.commit = { ...request, ...change }
    assert.deepEqual(checkpoint(approved.commit, host), { status: 'held', reason: 'checkout changed' })
  }
  approved.commit = { ...request, task: { ...request.task, role: 'reader' } }
  assert.deepEqual(checkpoint(approved.commit, host), { status: 'held', reason: 'invalid milestone' })
  approved.commit = request
  local('switch', 'v1')
  assert.deepEqual(checkpoint(request, host), { status: 'held', reason: 'checkout changed' })
  local('switch', '--detach')
  assert.deepEqual(checkpoint(request, host), { status: 'held', reason: 'checkout changed' })
  assert.equal(local('rev-parse', 'HEAD'), request.parent)
  assert.equal(calls.commits, 0)
})

test('a partial Git operation and a missing journal both stop before a commit', t => {
  const { request, host, calls, local } = fixture(t)
  const unavailable = { ...host, records() { throw new Error('unavailable') } }
  assert.deepEqual(checkpoint(request, unavailable), { status: 'held', reason: 'Git or host unavailable' })
  const entry = { request, state: 'saving' } as const
  const ambiguous = { ...host, records: () => [entry, entry] }
  assert.deepEqual(checkpoint(request, ambiguous), { status: 'held', reason: 'ambiguous journal' })
  writeFileSync(join(request.checkout, '.git', 'CHERRY_PICK_HEAD'), request.parent + '\n')
  assert.deepEqual(checkpoint(request, host), { status: 'held', reason: 'unfinished Git operation' })
  assert.equal(local('rev-parse', 'HEAD'), request.parent)
  assert.equal(calls.commits, 0)
})

test('only a tree object with exactly the approved staged paths can reach the writer', t => {
  const { request, host, local, calls, approved } = fixture(t)
  const commit = local('commit-tree', request.tree, '-p', request.parent, '-m', 'Looks like the right tree')
  approved.commit = { ...request, tree: commit }
  assert.deepEqual(checkpoint(approved.commit, host), { status: 'held', reason: 'invalid tree' })
  approved.commit = request
  local('add', '--', 'notes')
  const before = local('write-tree')
  assert.deepEqual(checkpoint(request, host), { status: 'held', reason: 'staged tree changed' })
  approved.commit = { ...request, tree: before }
  assert.deepEqual(checkpoint(approved.commit, host), { status: 'held', reason: 'outside approved paths' })
  assert.equal(local('write-tree'), before)
  assert.equal(local('show', ':notes'), 'unfinished')
  assert.equal(calls.commits, 0)
})

test('an empty index change and an unmerged entry cannot become checkpoints', t => {
  const { request, host, local, calls, approved } = fixture(t)
  local('rm', '--cached', '--', 'code.js')
  approved.commit = { ...request, tree: local('write-tree'), paths: [] }
  assert.deepEqual(checkpoint(approved.commit, host), { status: 'held', reason: 'empty change' })
  local('add', '--', 'notes')
  const theirs = local('write-tree')
  writeFileSync(join(request.checkout, 'notes'), 'ours')
  local('add', '--', 'notes')
  local('read-tree', '-i', '-m', request.parent, local('write-tree'), theirs)
  assert.ok(local('ls-files', '--unmerged'))
  assert.deepEqual(checkpoint(approved.commit, host), { status: 'held', reason: 'unmerged index' })
  assert.equal(calls.commits, 0)
})

test('local evidence binds the parent, tree, policy and approved inputs', t => {
  const { request, host, approved, calls } = fixture(t)
  for (const changed of [{ inputs: 'other' }, { policy: 'old' }, { tree: request.parent }, { parent: request.tree }]) {
    approved.checks.observations[0].digest = checkpointDigest({ ...request, ...changed })
    assert.deepEqual(checkpoint(request, host), { status: 'held', reason: 'local checks' })
  }
  assert.deepEqual(calls, { tests: 1, commits: 0, pushes: 0 })
})

test('readiness lost during commit keeps the local milestone until every condition returns', t => {
  const { request, host, local, bare, ref, facts, calls } = fixture(t)
  const interrupted: CheckpointHost = { ...host, commit(...args) {
    host.commit(...args)
    facts.capacity = false
  } }
  const result = checkpoint(request, interrupted)
  const commit = local('rev-parse', 'HEAD')
  assert.deepEqual(result, { status: 'held', reason: 'CI capacity', commit })
  facts.capacity = true
  function held(reason: string, overrides: Partial<CheckpointHost>) {
    assert.deepEqual(checkpoint(request, { ...host, ...overrides }), { status: 'held', reason, commit })
  }
  held('push approval', { approved: () => null })
  held('push approval', { approved: () => ({ ...request, task: { ...request.task, claimGeneration: '2' } }) })
  held('local checks', { checks: () => ({ ...host.checks(), observations: [] }) })
  held('expected remote head', { remote: () => null })
  held('base moved', { publication: () => ({ ...facts, base: commit }) })
  held('incomplete batch', { publication: () => ({ ...facts, batchReady: false }) })
  held('publication unknown', { publication: () => ({ ...facts, nowMs: facts.window.expiresAtMs }) })
  held('review changed', { publication: () => ({ ...facts, review: 'unknown' }) })
  for (const change of [{ reserved: [] }, { limit: 0 }])
    held('publication hold', { publication: () => ({ ...facts, window: { ...facts.window, ...change } }) })
  assert.equal(bare('rev-parse', ref), request.parent)
  assert.deepEqual(calls, { tests: 1, commits: 1, pushes: 0 })
  assert.deepEqual(checkpoint(request, host), { status: 'published', commit })
  assert.deepEqual(calls, { tests: 1, commits: 1, pushes: 1 })
})

test('two local fixes become one fast-forward, preserving the first commit', t => {
  const { request, host, local, bare, ref, facts, calls, nextChange } = fixture(t)
  facts.batchReady = false
  const first = checkpoint(request, host)
  const parent = local('rev-parse', 'HEAD')
  assert.deepEqual(first, { status: 'held', reason: 'incomplete batch', commit: parent })
  facts.batchReady = true
  const next = nextChange()
  const result = checkpoint(next, host)
  const commit = bare('rev-parse', ref)
  assert.deepEqual(result, { status: 'published', commit })
  assert.equal(bare('rev-parse', commit + '^'), parent)
  assert.deepEqual(calls, { tests: 2, commits: 2, pushes: 1 })
})

test('a prior private local commit cannot ride along with a verified fix', t => {
  const { request, host, local, bare, ref, calls, nextChange } = fixture(t)
  local('commit', '-m', 'private work')
  const next = nextChange()
  const result = checkpoint(next, host)
  assert.deepEqual(result, { status: 'held', reason: 'unverified local history', commit: local('rev-parse', 'HEAD') })
  assert.equal(bare('rev-parse', ref), request.parent)
  assert.equal(calls.pushes, 0)
})

test('a competing upstream edit remains untouched', t => {
  const { request, host, local, bare, ref, compete, calls } = fixture(t)
  const other = compete()
  const result = checkpoint(request, host)
  assert.deepEqual(result, { status: 'held', reason: 'expected remote head', commit: local('rev-parse', 'HEAD') })
  assert.equal(bare('rev-parse', ref), other)
  assert.equal(calls.pushes, 0)
})

test('the host fences an edit that lands between observation and push', t => {
  const { request, host, local, bare, ref, compete, calls } = fixture(t)
  let competing = ''
  const racing: CheckpointHost = { ...host, push(...args) {
    competing = compete()
    host.push(...args)
  } }
  const result = checkpoint(request, racing)
  assert.deepEqual(result, { status: 'held', reason: 'unconfirmed push', commit: local('rev-parse', 'HEAD') })
  assert.deepEqual(checkpoint(request, host), result)
  assert.equal(bare('rev-parse', ref), competing)
  assert.equal(calls.pushes, 0)
})

test('a missing upstream expectation never creates a ref or publishes a commit', t => {
  const { request, host, local, bare, ref, approved, calls } = fixture(t)
  approved.commit = approved.push = { ...request, upstream: null }
  const result = checkpoint(approved.commit, host)
  assert.deepEqual(result, { status: 'held', reason: 'expected remote head', commit: local('rev-parse', 'HEAD') })
  assert.equal(bare('rev-parse', ref), request.parent)
  assert.equal(calls.pushes, 0)
})

test('two advances preserve a queued, running or green PR until its current head fails', t => {
  const { request, host, local, bare, ref, facts, calls, nextChange } = fixture(t)
  assert.equal(checkpoint(request, host).status, 'published')
  const next = nextChange(7)
  const row = { key: request.task.workKey, id: '7', head: next.upstream, draft: false,
    held: false, conflict: false, overlap: true }
  facts.window = { ...facts.window, reserved: [], pulls: [row] }
  const rule = { context: 'fast', producer: 'CI', pr: 7 }
  const run = { ...rule, repo: request.task.project, sha: next.upstream, attempt: 'a', order: 1, result: 'queued' }
  const review = { pull: 7, idle: true, required: [rule], pages: [{ runs: [run] }] }
  facts.review = review
  const result = checkpoint(next, host)
  const commit = local('rev-parse', 'HEAD')
  assert.deepEqual(result, { status: 'held', reason: 'active CI', commit })
  function held(reason: string, state: Publication['review']) {
    facts.review = state
    assert.deepEqual(checkpoint(next, host), { status: 'held', reason, commit })
  }
  held('green PR', { ...review, pages: [{ runs: [{ ...run, result: 'success' }] }] })
  held('review changed', null)
  const failed = { ...run, result: 'failure', order: 2, attempt: 'b' }
  held('active CI', { ...review, idle: false, pages: [{ runs: [failed] }] })
  held('wrong PR', { ...review, required: [{ ...rule, pr: 8 }] })
  held('unknown checks', { ...review, pages: [{ runs: [{ ...failed, sha: request.parent }] }] })
  held('unknown checks', { ...review, pages: [{ runs: [failed], next: 'missing' }] })
  held('unknown checks', { ...review, pages: [{ runs: [failed, { ...run, order: 2 }] }] })
  for (const result of ['queued', 'pending', 'in_progress', 'running', 'waiting', 'requested']) {
    const active = { ...run, result, descriptionRev: 'ongoing' }
    held('active CI', { ...review, pages: [{ runs: [failed, active] }] })
    assert.equal(bare('rev-parse', ref), next.upstream)
    held('active CI', { ...review, pages: [{ runs: [{ ...run, result }] }] })
  }
  held('unknown checks', { ...review, pages: [{ runs: [{ ...run, result: 'new_status' }] }] })
  facts.window.pulls = [{ ...row, held: true }]
  held('publication hold', { ...review, pages: [{ runs: [failed] }] })
  facts.window.pulls = [row]
  const elsewhere = { ...run, result: 'waiting', descriptionRev: 'ongoing' }
  facts.review = { ...review, pages: [{ runs: [failed, run,
    { ...elsewhere, pr: 8, attempt: 'foreign' }, { ...elsewhere, attempt: 'prior', sha: request.parent },
    { ...elsewhere, producer: 'other', attempt: 'other' }] }] }
  assert.equal(bare('rev-parse', ref), next.upstream)
  assert.deepEqual(checkpoint(next, host), { status: 'published', commit })
  assert.equal(bare('rev-parse', ref), commit)
  assert.deepEqual(calls, { tests: 2, commits: 2, pushes: 2 })
})
