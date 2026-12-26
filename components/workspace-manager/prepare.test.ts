import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { prepare } from './prepare.ts'

test('borrowed preparation preserves the selected checkout and never grants cleanup', t => {
  const dir = mkdtempSync(join(tmpdir(), 'borrowed fixture '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { HOME, XDG_CONFIG_HOME } = process.env
  t.after(() => {
    for (const [name, value] of Object.entries({ HOME, XDG_CONFIG_HOME })) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })
  process.env.HOME = dir
  delete process.env.XDG_CONFIG_HOME
  const repo = join(dir, 'repo A')
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, {
    cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir,
      GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Fixture', GIT_COMMITTER_NAME: 'Fixture',
      GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_EMAIL: 'test@example.invalid' },
  }).trim()
  git(dir, 'init', '-q', repo)
  const file = join(repo, 'input')
  function commit(value: string) {
    writeFileSync(file, value)
    git(repo, 'add', 'input')
    git(repo, 'commit', '-qm', value)
    return git(repo, 'rev-parse', 'HEAD')
  }
  const a = commit('first')
  const b = commit('second')
  const other = join(dir, 'same commit')
  git(dir, 'clone', '-q', repo, other)
  const borrow = (revision: string, path = repo) => prepare({ mode: 'borrowed', repo, path, revision })
  const index = () => readFileSync(join(repo, '.git', 'index'))
  const initial = index()
  assert.equal(borrow(b, join(dir, 'missing')), 'mismatch')
  assert.deepEqual(borrow(b), { path: realpathSync(repo), head: b })
  assert.equal(borrow(a), 'mismatch')
  assert.equal(borrow(b.slice(0, 8)), 'mismatch')
  assert.equal(borrow(b, other), 'mismatch')
  assert.deepEqual(index(), initial)
  assert.equal(git(other, 'rev-parse', 'HEAD'), b)

  writeFileSync(file, 'local changes')
  git(repo, 'update-index', '--assume-unchanged', 'input')
  assert.equal(borrow(b), 'mismatch')
  git(repo, 'update-index', '--no-assume-unchanged', 'input')
  assert.equal(borrow(b), 'mismatch')
  git(repo, 'add', 'input')
  const staged = index()
  assert.equal(borrow(b), 'mismatch')
  assert.deepEqual(index(), staged)
  assert.equal(readFileSync(file, 'utf8'), 'local changes')
  git(repo, 'restore', '--staged', '--worktree', 'input')
  git(repo, 'switch', '-q', '--detach', a)
  assert.deepEqual(borrow(a), { path: realpathSync(repo), head: a })

  const linked = join(dir, 'linked worktree')
  git(repo, 'worktree', 'add', '-q', '--detach', linked, b)
  assert.deepEqual(borrow(b, linked), { path: realpathSync(linked), head: b })
  assert.equal(borrow(a, linked), 'mismatch')

  // The user's own ignore file and filters apply, as in their own git status.
  git(dir, 'config', '--global', 'core.excludesFile', join(dir, 'ignore'))
  git(dir, 'config', '--global', 'filter.lower.clean', 'tr A-Z a-z')
  writeFileSync(join(dir, 'ignore'), '.DS_Store\n')
  writeFileSync(join(linked, '.DS_Store'), '')
  assert.deepEqual(borrow(b, linked), { path: realpathSync(linked), head: b })
  writeFileSync(join(linked, '.gitattributes'), 'filtered filter=lower\n')
  writeFileSync(join(linked, 'filtered'), 'UPPER')
  git(linked, 'add', '.')
  git(linked, 'commit', '-qm', 'filtered')
  utimesSync(join(linked, 'filtered'), 1, 1)
  const filtered = git(linked, 'rev-parse', 'HEAD')
  assert.deepEqual(borrow(filtered, linked), { path: realpathSync(linked), head: filtered })

  // More than 1 MiB of tracked paths, the default output limit in Node.
  const deep = join(linked, ...['x', 'y', 'z'].map(name => name.repeat(240)))
  mkdirSync(deep, { recursive: true })
  for (let i = 0; i < 1500; i++) writeFileSync(join(deep, `${i}`), '')
  git(linked, 'add', '.')
  git(linked, 'commit', '-qm', 'large')
  const large = git(linked, 'rev-parse', 'HEAD')
  assert.deepEqual(borrow(large, linked), { path: realpathSync(linked), head: large })

  git(dir, 'clone', '-q', other, join(repo, 'nested'))
  assert.equal(borrow(b), 'mismatch')
  assert.equal(git(repo, 'rev-parse', 'HEAD'), a)
  assert.equal(git(join(repo, 'nested'), 'rev-parse', 'HEAD'), b)
  assert.equal(readFileSync(file, 'utf8'), 'first')
})
