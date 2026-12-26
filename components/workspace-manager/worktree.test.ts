import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { createManaged, type Created, type Request, type Seed } from './worktree.ts'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')

// A real temporary Git repository and database. No network, setup command or worker.
function fixture(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'managed fixture ')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Fixture', GIT_COMMITTER_NAME: 'Fixture',
    GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_EMAIL: 'test@example.invalid' }
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const repo = join(dir, 'repo A'), state = join(dir, 'state'), trees = join(dir, 'trees')
  for (const path of [state, trees]) mkdirSync(path)
  git(dir, 'init', '-q', '-b', 'main', repo)
  writeFileSync(join(repo, '.gitignore'), 'deps/\nlinked/\n')
  symlinkSync(trees, join(repo, 'linked'))
  writeFileSync(join(repo, 'input'), 'first')
  git(repo, 'add', '-f', '.')
  git(repo, 'commit', '-qm', 'A')
  const a = git(repo, 'rev-parse', 'HEAD')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'B')
  const file = join(dir, 'host.db'), db = new DatabaseSync(file)
  t.after(() => db.close())
  const setups: string[] = []
  // The caller's rule: setup runs only on a returned path.
  async function create(attempt: string, change: Partial<Request> = {}, seed?: Seed) {
    const result = await createManaged({ mode: 'managed', repo, path: join(trees, attempt), revision: a, attempt, ...change }, { db, state, seed })
    if (typeof result === 'object') setups.push(result.path)
    return result
  }
  const logs = () => existsSync(join(state, 'logs')) ? readdirSync(join(state, 'logs')).map(name => readFileSync(join(state, 'logs', name), 'utf8')) : []
  return { dir, repo, state, trees, a, db, file, git, create, setups, logs }
}
function made(result: Created | string): Created {
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('two attempts at A edit independently and a repeated call finds the same tree', async t => {
  const { repo, trees, a, git, create, dir } = fixture(t)
  mkdirSync(join(repo, '.git/hooks'), { recursive: true })
  writeFileSync(join(repo, '.git/hooks/post-checkout'), '#!/bin/sh\ntouch "' + join(dir, 'hook-ran') + '"\n', { mode: 0o755 })
  const [one, two] = (await Promise.all([create('one'), create('two')])).map(made)
  assert.deepEqual([one.path, one.head, one.seeded], [join(trees, 'one'), a, false])
  assert.notEqual(one.ownershipRef, two.ownershipRef)
  assert.equal(existsSync(join(dir, 'hook-ran')), false)
  writeFileSync(join(one.path, 'input'), 'edited')
  assert.equal(readFileSync(join(two.path, 'input'), 'utf8'), 'first')
  assert.equal(readFileSync(join(repo, 'input'), 'utf8'), 'first')
  // Unsaved work survives a retry.
  assert.deepEqual(await create('one'), one)
  assert.equal(readFileSync(join(one.path, 'input'), 'utf8'), 'edited')
  for (const path of [join(trees, 'elsewhere'), two.path]) assert.equal(await create('one', { path }), 'mismatch')
  assert.equal(await create('one', { revision: git(repo, 'rev-parse', 'HEAD') }), 'mismatch')
  git(one.path, 'commit', '-qam', 'work')
  assert.equal(await create('one'), 'mismatch', 'moved work is returned to the caller')
  assert.equal(git(one.path, 'log', '-1', '--format=%s'), 'work')
  const b = git(repo, 'rev-parse', 'HEAD')
  git(two.path, 'checkout', '-q', '--detach', b)
  assert.equal(await create('two', { revision: b }), 'mismatch', 'the attempt was bound to A')
  git(repo, 'worktree', 'remove', two.path)
  assert.equal(await create('two'), 'mismatch')
  // A clone at the same path and commit is not the registered worktree.
  git(repo, 'clone', '-q', repo, two.path)
  git(two.path, 'checkout', '-q', '--detach', a)
  assert.equal(await create('two'), 'mismatch')
})

test('a missing commit, a moved branch or a bad request creates nothing', async t => {
  const { dir, repo, trees, a, git, create, setups, logs, db } = fixture(t)
  assert.equal(await create('x', { revision: 'f'.repeat(40) }), 'missingCommit')
  assert.equal(await create('x', { revision: git(repo, 'rev-parse', a + '^{tree}') }), 'missingCommit')
  for (const change of [{ ref: 'refs/heads/main' }, { ref: 'refs/heads/gone' }, { revision: a.slice(0, 8) }, { revision: 'main' }, { path: 'relative' },
    { attempt: '' }, { mode: 'borrowed' }, { repo: trees }, { repo: join(dir, 'none') }] as Partial<Request>[]) {
    assert.equal(await create('x', change), 'mismatch', JSON.stringify(change))
  }
  assert.deepEqual([setups, logs(), readdirSync(trees)], [[], [], []])
  git(repo, 'branch', 'pinned', a)
  made(await create('x', { ref: 'refs/heads/pinned' }))
  assert.equal(db.prepare('SELECT count(*) AS n FROM worktrees').get()!.n, 1)
})

test('existing files, other worktrees, the repository and the state directory are occupied', async t => {
  const { dir, repo, state, trees, git, create, setups } = fixture(t)
  mkdirSync(join(trees, 'mine'))
  writeFileSync(join(trees, 'mine', 'notes'), 'keep')
  git(repo, 'worktree', 'add', '-q', '--detach', join(trees, 'manual'))
  for (const path of [join(trees, 'mine'), join(trees, 'manual', 'nested'), join(repo, 'inside'), join(state, 'x'), dir]) {
    assert.equal(await create('x', { path }), 'occupied', path)
  }
  assert.equal(readFileSync(join(trees, 'mine', 'notes'), 'utf8'), 'keep')
  assert.deepEqual(setups, [])
})

test('two processes racing for overlapping paths leave one writer, and siblings both succeed', async t => {
  const { dir, repo, state, trees, a, file, git } = fixture(t)
  symlinkSync(trees, join(dir, 'alias'))
  const program = "import { DatabaseSync } from 'node:sqlite'\nimport { createManaged } from " + JSON.stringify(new URL('./worktree.ts', import.meta.url).href) +
    "\nconst [request, at, file, state] = JSON.parse(process.argv[1])\nconst db = new DatabaseSync(file, { timeout: 5000 })\n" +
    "while (Date.now() < at);\nconsole.log(JSON.stringify(await createManaged(request, { db, state })))\n"
  const race = (paths: string[]) => {
    const at = Date.now() + 400
    return Promise.all(paths.map(path => new Promise<any>((done, fail) => {
      const request = { mode: 'managed', repo, path, revision: a, attempt: path }
      const child = spawn(process.execPath, ['--input-type=module', '--eval', program, JSON.stringify([request, at, file, state])],
        { env: { PATH: process.env.PATH, HOME: dir }, stdio: ['ignore', 'pipe', 'pipe'] })
      let out = '', err = ''
      child.stdout.on('data', data => out += data)
      child.stderr.on('data', data => err += data)
      child.on('close', code => code === 0 ? done(JSON.parse(out)) : fail(Error(err)))
    })))
  }
  for (let round = 0; round < 4; round++) {
    const results = await race([join(trees, 'r' + round), join(dir, 'alias', 'r' + round, 'nested')])
    assert.equal(results.filter(result => result === 'occupied').length, 1, JSON.stringify(results))
    const winner = made(results.find(result => result !== 'occupied'))
    assert.equal(git(winner.path, 'status', '--porcelain'), '')
  }
  for (const result of await race([join(trees, 'left'), join(dir, 'alias', 'left2')])) made(result)
})

test('a good seed is copied privately and a broken one leaves a clean cold tree at A', async t => {
  const { trees, a, git, create, logs, state } = fixture(t)
  const seed = (files: Record<string, string>, manifest = Object.fromEntries(Object.entries(files).map(([name, text]) => [name, sha(text)]))): Seed => ({
    files: manifest,
    async restore(into) {
      for (const [name, text] of Object.entries(files)) {
        mkdirSync(join(into, name, '..'), { recursive: true })
        writeFileSync(join(into, name), text)
      }
    },
  })
  const warm = made(await create('warm', {}, seed({ 'deps/lib/x': 'built' })))
  assert.deepEqual([warm.seeded, readFileSync(join(warm.path, 'deps/lib/x'), 'utf8')], [true, 'built'])
  assert.deepEqual(await create('warm'), warm)
  const good = { 'deps/x': 'built' }, hash = { 'deps/x': sha('built') }
  const broken: Record<string, Seed> = {
    changed: seed(good, { 'deps/x': sha('other') }),
    missing: seed({}, hash),
    extra: seed({ ...good, 'deps/y': 'surprise' }, hash),
    empty: seed({}),
    escape: { files: { '../escaped': sha('built') }, restore: seed(good).restore },
    absolute: { files: { [join(trees, 'escaped')]: sha('built') }, restore: seed(good).restore },
    internal: seed({ '.git/x': 'built' }),
    tracked: seed({ input: 'replaced' }),
    unignored: seed({ 'new-file': 'built' }),
    mixed: seed({ ...good, 'new-file': 'built' }),
    unusual: { files: { 'deps/../deps/x': sha('built') }, restore: seed(good).restore },
    outside: seed({ 'linked/escaped': 'built' }),
    link: { files: hash, async restore(into) { mkdirSync(join(into, 'deps')); symlinkSync(join(warm.path, 'deps/lib/x'), join(into, 'deps/x')) } },
    offline: { files: hash, async restore() { throw new Error('seed store offline') } },
  }
  for (const [name, bad] of Object.entries(broken)) {
    const cold = made(await create(name, {}, bad))
    assert.deepEqual([cold.seeded, cold.head, git(cold.path, 'rev-parse', 'HEAD')], [false, a, a], name)
    assert.equal(git(cold.path, 'status', '--porcelain', '--ignored'), '', name)
    assert.equal(readFileSync(join(cold.path, 'input'), 'utf8'), 'first')
  }
  assert.equal(existsSync(join(trees, 'escaped')), false)
  assert.equal(logs().filter(log => /cold: /.test(log) && /ready/.test(log)).length, Object.keys(broken).length)
  assert.deepEqual(readdirSync(state), ['logs'])
})

test('a tree that loses its registration or changes before handoff is kept but not handed over', async t => {
  const { repo, trees, git, create, setups, logs } = fixture(t)
  const tamper = (act: () => void): Seed => ({ files: { 'deps/x': sha('built') },
    async restore(into) { mkdirSync(join(into, 'deps')); writeFileSync(join(into, 'deps/x'), 'built'); act() } })
  const cases: [string, () => void][] = [
    ['unregistered', () => rmSync(join(repo, '.git/worktrees/unregistered'), { recursive: true })],
    ['moved', () => git(join(trees, 'moved'), 'checkout', '-q', '--detach', 'main')],
    ['attached', () => git(join(trees, 'attached'), 'switch', '-q', '-c', 'surprise')],
    ['edited', () => writeFileSync(join(trees, 'edited', 'input'), 'someone else')],
  ]
  for (const [name, act] of cases) {
    assert.equal(await create(name, {}, tamper(act)), 'interrupted', name)
    assert.ok(existsSync(join(trees, name, 'input')), name)
    // The reservation stays, for this attempt and for any other.
    assert.equal(await create(name), 'interrupted')
    assert.equal(await create('other', { path: join(trees, name) }), 'occupied')
  }
  assert.equal(logs().filter(log => /interrupted: /.test(log)).length, cases.length)
  assert.deepEqual(setups, [])
})
