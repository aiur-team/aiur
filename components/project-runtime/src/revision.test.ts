import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { captureRunningRevision, readRunningRevision, type RevisionHistory, type RevisionHost } from './revision.ts'

const target = { host: 'factory', project: 'game', instance: 'one', generation: 'g1' }
const ref = 'refs/heads/main'

function repository(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'aiur-revision-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = {
    PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull, GIT_ALLOW_PROTOCOL: '',
    GIT_AUTHOR_NAME: 'Test', GIT_COMMITTER_NAME: 'Test', GIT_AUTHOR_EMAIL: 'a@example.invalid', GIT_COMMITTER_EMAIL: 'a@example.invalid',
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd, env, input: '', encoding: 'utf8', timeout: 3_000 }).trim()
  git('init', '-q', '--initial-branch=main')
  const tree = git('mktree')
  let i = 0
  const make = (...parents: string[]) => git('commit-tree', tree, '-m', 'change ' + i++, ...parents.flatMap(p => ['-p', p]))
  const root = make()
  git('update-ref', ref, root)
  const history = { target: { ...target }, gitDir: join(cwd, '.git'), ref, tip: root, complete: true, observedMs: 20, validUntilMs: 40 }
  const view = { grantRevision: 'r1', projects: ['game'], entries: [{ ...target }] }
  const host: RevisionHost = { registry: () => view, nowMs: () => 30, history: () => history }
  const boot = captureRunningRevision(target, { revision: root, builtAtMs: 5 })
  return { history, view, host, git, root, make, boot, select(tip: string) { git('update-ref', ref, tip); history.tip = tip } }
}

test('running revision keeps the loaded commit when HEAD advances by 18 and when its stamp is replaced', async t => {
  const f = repository(t)
  const stamp = { revision: f.root, builtAtMs: 5 }, source = { ...target }
  const boot = captureRunningRevision(source, stamp)
  let tip = f.root
  for (let i = 0; i < 18; ++i) tip = f.make(tip)
  f.select(tip)
  assert.equal(f.git('rev-parse', 'HEAD'), tip)
  stamp.revision = tip
  stamp.builtAtMs = 29
  source.instance = 'two'
  assert.deepEqual(await readRunningRevision(boot, f.host), {
    target, revision: f.root, ageMs: 25, branch: 'main', tip, status: 'behind', ahead: 0, behind: 18,
  })
})

test('running revision compares both sides of a merge and ignores uncommitted changes', async t => {
  const f = repository(t)
  const left = f.make(f.root), right = f.make(f.root)
  const after = f.make(left), merged = f.make(after, right), tip = f.make(merged)
  const local = f.make(left)
  f.select(merged)
  writeFileSync(join(f.history.gitDir, '..', 'pending.txt'), 'local work')
  for (const [revision, status, ahead, behind] of [
    [merged, 'current', 0, 0],
    [right, 'behind', 0, 3],
    [tip, 'ahead', 1, 0],
    [local, 'diverged', 1, 3],
  ] as const) {
    const boot = captureRunningRevision(target, { revision, builtAtMs: 10 })
    assert.deepEqual(await readRunningRevision(boot, f.host), {
      target, revision, ageMs: 20, branch: 'main', tip: merged, status, ahead, behind,
    })
  }
})

function uncertain(revision: string | null, ageMs: number | null = 25) {
  return { target, revision, ageMs, status: 'unknown', branch: null, tip: null, ahead: null, behind: null }
}

test('running revision holds unknown, stale, incomplete, unreadable and unselected local history', async t => {
  const f = repository(t)
  for (const change of [
    { target: { ...target, instance: 'two' } }, { observedMs: 31 }, { validUntilMs: 30 }, { complete: false },
    { ref: 'HEAD' }, { ref: 'refs/heads/missing' }, { ref: 'refs/heads/main~1' }, { ref: 'refs/heads/main..other' },
    { gitDir: join(f.history.gitDir, 'missing') }, { gitDir: '.' }, { tip: f.make(f.root) }, { tip: 'invalid' },
  ]) {
    const host = { ...f.host, history: () => ({ ...f.history, ...change }) }
    assert.deepEqual(await readRunningRevision(f.boot, host), uncertain(f.root))
  }
  for (const read of [() => null, () => { throw Error('unavailable history') }]) {
    assert.deepEqual(await readRunningRevision(f.boot, { ...f.host, history: read }), uncertain(f.root))
  }
  const missing = captureRunningRevision(target, { revision: 'a'.repeat(40), builtAtMs: 5 })
  assert.deepEqual(await readRunningRevision(missing, f.host), uncertain(missing.revision))
  f.select(f.make(f.root))
  writeFileSync(join(f.history.gitDir, 'shallow'), f.history.tip + '\n')
  assert.deepEqual(await readRunningRevision(f.boot, f.host), uncertain(f.root))
})

test('running revision loses neither target nor branch comparison to an unknown or future build time', async t => {
  const f = repository(t)
  for (const builtAtMs of [31, -1, 2.5, NaN, null]) {
    const boot = captureRunningRevision(target, { revision: f.root, builtAtMs })
    const read = await readRunningRevision(boot, f.host)
    assert.equal(read?.ageMs, null)
    assert.equal(read?.status, 'current')
  }
  for (const stamp of [null, { revision: 'HEAD', builtAtMs: 1 }, { revision: '0'.repeat(40), builtAtMs: 1 }]) {
    const boot = captureRunningRevision(target, stamp)
    assert.deepEqual(await readRunningRevision(boot, f.host), uncertain(null, null))
  }
})

test('running revision withholds stale results on a replacement, grant change or revoked inspection', async t => {
  const f = repository(t)
  const replace = () => { f.view.entries[0].generation = 'g2' }
  const reads = [replace, () => { f.view.grantRevision = 'r2' }, () => { f.view.projects = [] }]
  for (const switchTarget of reads) {
    let calls = 0
    const host = { ...f.host, history() {
      calls++
      switchTarget()
      return f.history
    } }
    assert.equal(await readRunningRevision(f.boot, host), null)
    assert.equal(calls, 1)
    Object.assign(f.view, { projects: ['game'], entries: [{ ...target }], grantRevision: 'r1' })
  }
  let calls = 0
  const host = { ...f.host, history() { calls++; return f.history } }
  replace()
  assert.equal(await readRunningRevision(f.boot, host), null)
  assert.equal(calls, 0)
  const old = { ...f.host, registry: () => undefined }
  assert.equal(await readRunningRevision(f.boot, old), null)
})

test('running revision checks its observation again after reading a pinned integration branch', async t => {
  const f = repository(t)
  const ref = 'refs/remotes/origin/develop'
  f.git('update-ref', ref, f.root)
  const source: RevisionHistory = { ...f.history, ref }
  const host = { ...f.host, history: () => source }
  assert.equal((await readRunningRevision(f.boot, host))?.branch, 'develop')
  for (const changed of [{ ...source, complete: false }, { ...source, ref: 'refs/heads/main' }, null]) {
    let first = true
    const history = () => {
      if (!first) return changed
      first = false
      return source
    }
    assert.deepEqual(await readRunningRevision(f.boot, { ...host, history }), uncertain(f.root))
  }
  let time = 30
  const expires = { ...host, nowMs() { const now = time; time = 40; return now } }
  assert.deepEqual(await readRunningRevision(f.boot, expires), uncertain(f.root, 35))
})

test('running revision refuses an unscoped observation or evidence replaced during the final read', async t => {
  const f = repository(t)
  const missing = () => Object.assign({ ...f.history }, { target: undefined })
  assert.deepEqual(await readRunningRevision(f.boot, { ...f.host, history: missing }), uncertain(f.root))
  let calls = 0
  const history = () => {
    if (++calls === 2) f.view.grantRevision = 'withdrawn'
    return f.history
  }
  assert.equal(await readRunningRevision(f.boot, { ...f.host, history }), null)
  assert.equal(calls, 2)
})

test('running revision compares every pair in a five-commit diamond against known reachable sets', async t => {
  const f = repository(t)
  const left = f.make(f.root), right = f.make(f.root), joined = f.make(left, right), side = f.make(right)
  const commits = [f.root, left, right, joined, side]
  const reachable = ['A', 'AB', 'AC', 'ABCD', 'ACE']
  const difference = (from: number, to: number) => [...reachable[from]].filter(name => !reachable[to].includes(name)).length
  for (const [i, running] of commits.entries()) {
    const boot = captureRunningRevision(target, { revision: running, builtAtMs: 0 })
    for (const [j, tip] of commits.entries()) {
      f.select(tip)
      const read = await readRunningRevision(boot, f.host)
      assert.deepEqual([read?.ahead, read?.behind], [difference(i, j), difference(j, i)])
    }
  }
})
