// BO-26. The harness supplies assertions. Git performs every checkout and removal.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = mkdtempSync(join(tmpdir(), 'aiur-worktree-'))
const repo = join(root, 'source')
const clean = join(root, 'job one')
const dirty = join(root, 'job two')
const missing = join(root, 'absent')
const log = join(root, 'command.log')
const env = {
  PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file', LC_ALL: 'C'
}

function run(program: string, args: string[], expected: 'ok' | 'refusal' | 'interruption' = 'ok') {
  const fd = openSync(log, 'w')
  try {
    const result = spawnSync(program, args, { cwd: repo, env, stdio: ['ignore', fd, fd], timeout: 10_000 })
    if (result.error) throw result.error
    const output = readFileSync(log, 'utf8').trim()
    if (expected === 'interruption') assert.equal(result.signal, 'SIGKILL', output)
    else {
      assert.equal(result.signal, null, output)
      assert.equal(result.status === 0, expected === 'ok', output)
    }
    return output
  } finally {
    closeSync(fd)
  }
}

const git = (...args: string[]) => run('git', args)
const head = (cwd: string) => git('-C', cwd, 'rev-parse', 'HEAD')
const count = () => git('worktree', 'list', '--porcelain').split('\n').filter(s => s.startsWith('worktree ')).length

try {
  mkdirSync(repo)
  git('init', '--quiet', '--initial-branch=main')
  git('config', 'user.name', 'Fixture')
  git('config', 'user.email', 'fixture@example.invalid')
  for (const value of ['requested', 'later']) {
    writeFileSync(join(repo, 'tracked'), value)
    git('add', 'tracked')
    git('commit', '--quiet', '-m', value)
  }
  const revision = git('rev-parse', 'HEAD~1')
  assert.notEqual(revision, head(repo))
  git('worktree', 'add', '--quiet', '--detach', clean, revision)

  // Kill only this disposable caller after materialization and before its return.
  run('sh', ['-ec', `
    git worktree add --quiet --detach "$1" "$2"
    printf unfinished > "$1/tracked"
    printf event > "$1/attempt.log"
    kill -KILL "$$"
  `, 'fixture', dirty, revision], 'interruption')

  assert.equal(count(), 3) // main plus two linked checkouts
  assert.equal(head(clean), revision)
  assert.equal(head(dirty), revision)
  assert.equal(readFileSync(join(clean, 'tracked'), 'utf8'), 'requested')
  console.log('Two worktrees resolved the requested earlier revision after caller death.')

  run('git', ['worktree', 'add', '--detach', missing, 'f'.repeat(revision.length)], 'refusal')
  assert(!existsSync(missing))
  run('git', ['worktree', 'add', '--detach', dirty, revision], 'refusal')
  run('git', ['worktree', 'remove', dirty], 'refusal')
  assert.equal(count(), 3)
  git('worktree', 'remove', clean)
  assert(!existsSync(clean))
  assert.equal(count(), 2)
  assert.equal(head(dirty), revision)
  assert.equal(readFileSync(join(dirty, 'tracked'), 'utf8'), 'unfinished')
  assert.equal(readFileSync(join(dirty, 'attempt.log'), 'utf8'), 'event')
  console.log('Missing commit, duplicate checkout and dirty removal refused. Edits and log survived sibling cleanup.')
} finally {
  rmSync(root, { recursive: true, force: true })
}
