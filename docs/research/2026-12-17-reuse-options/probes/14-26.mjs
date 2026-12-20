// Offline checks for BO-15 and BO-26. Run this file with Node 24 and Git on Linux.
// No project checkout is used. All paths belong to a new temporary directory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

// Exercises writer contention and uniqueness only. It cannot establish who is
// authorized to issue a Command or whether a second machine has current data.
function requests(file) {
  const first = new DatabaseSync(file)
  const second = new DatabaseSync(file)
  try {
    first.exec('CREATE TABLE receipts (request INTEGER NOT NULL, revision INTEGER NOT NULL, choice TEXT NOT NULL, UNIQUE(request, revision))')
    const insert = 'INSERT INTO receipts VALUES (?, 1, ?)'
    const writes = [first, second].map(db => db.prepare(insert))
    for (let i = 0; i < 20; i++) {
      const writer = i % 2
      const db = writer ? second : first
      const other = writer ? first : second
      db.exec('BEGIN IMMEDIATE')
      writes[writer].run(i, 'chosen')
      assert.throws(() => other.exec('BEGIN IMMEDIATE'), { errcode: 5 }) // SQLITE_BUSY
      db.exec('COMMIT')
      assert.throws(() => writes[1 - writer].run(i, 'conflict'), { errcode: 2067 }) // SQLITE_CONSTRAINT_UNIQUE
    }
    assert.equal(first.prepare("SELECT count(*) AS n FROM receipts WHERE choice='chosen'").get().n, 20)
    console.log('BO-15', process.version, '20 busy, 20 conflicts, 20 original choices retained')
  } finally {
    second.close()
    first.close()
  }
}

// A clean status can conceal unsaved outputs. Check the two moves only.
// The real policy still has to prove ownership, quiescence and saved output.
function worktrees(root) {
  const repo = join(root, 'source')
  const checkout = join(root, 'checkout')
  const staged = join(root, 'staged')
  const template = join(root, 'empty')
  mkdirSync(repo)
  mkdirSync(template)
  const env = {
    PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TEMPLATE_DIR: template, GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0'
  }
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', env }).trim()
  git(repo, 'init', '--quiet')
  writeFileSync(join(repo, '.gitignore'), 'render.bin\n')
  git(repo, 'add', '.gitignore')
  git(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'fixture')
  const sha = git(repo, 'rev-parse', 'HEAD')
  git(repo, 'worktree', 'add', '--quiet', '--detach', checkout, sha)
  const registration = git(checkout, 'rev-parse', '--absolute-git-dir')
  writeFileSync(join(checkout, 'render.bin'), 'unsaved')
  function verify(path) {
    assert.equal(git(path, 'status', '--porcelain'), '')
    assert.equal(git(path, 'rev-parse', 'HEAD'), sha)
    assert.equal(git(path, 'rev-parse', '--absolute-git-dir'), registration)
    assert(git(repo, 'worktree', 'list', '--porcelain', '-z').split('\0').includes('worktree ' + path))
    assert.equal(readFileSync(join(path, 'render.bin'), 'utf8'), 'unsaved')
  }
  verify(checkout)
  git(repo, 'worktree', 'move', checkout, staged)
  verify(staged)
  git(repo, 'worktree', 'move', staged, checkout)
  verify(checkout)
  console.log('BO-26', git(repo, '--version'), 'clean status, ignored file, HEAD and registration retained across two moves')
}

const root = realpathSync(mkdtempSync(join(tmpdir(), 'aiur-reuse-')))
try {
  requests(join(root, 'receipts.db'))
  worktrees(root)
} finally {
  rmSync(root, { recursive: true })
}
