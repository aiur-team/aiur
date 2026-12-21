// Offline evidence only. Every repository, identity and commit is synthetic.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const root = mkdtempSync(join(tmpdir(), 'aiur-published-'))
const remote = join(root, 'remote.git')
const branch = 'refs/heads/ticket-42'
const env = {
  PATH: process.env.PATH, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_ALLOW_PROTOCOL: 'file',
  GIT_AUTHOR_NAME: 'Fixture', GIT_COMMITTER_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_EMAIL: 'fixture@example.invalid'
}

function run(repo: string, args: string[], status = 0) {
  const p = spawnSync('git', args, { cwd: join(root, repo), env, encoding: 'utf8', timeout: 5000 })
  if (p.error) throw p.error
  assert.equal(p.status, status, p.stderr)
  return p.stdout.trim()
}

function commit(repo: string, value: string) {
  writeFileSync(join(root, repo, 'result'), value)
  run(repo, ['add', 'result'])
  run(repo, ['commit', '-qm', value])
  return run(repo, ['rev-parse', 'HEAD'])
}

try {
  console.log(run('.', ['--version']), process.version)
  run('.', ['init', '--template=', '--bare', remote])
  for (const writer of ['B','C']) {
    mkdirSync(join(root, writer))
    run(writer, ['init', '--template='])
  }
  const first = commit('B', 'published')
  run('B', ['push', remote, 'HEAD:' + branch, 'HEAD:refs/heads/control'])
  const local = commit('B', 'local only')
  writeFileSync(join(root, 'B', 'draft'), 'unfinished')

  // C has separate authorization in this scenario. Git cannot decide a takeover.
  const tip = () => run('C', ['ls-remote', '--exit-code', remote, branch]).split('\t')[0]
  assert.equal(tip(), first)
  run('C', ['fetch', '--no-tags', remote, branch])
  assert.equal(run('C', ['rev-parse', 'FETCH_HEAD']), first)
  run('C', ['checkout', '--detach', first])
  assert.equal(run('C', ['rev-parse', 'HEAD']), first)
  assert.equal(readFileSync(join(root, 'C', 'result'), 'utf8'), 'published')
  assert.equal(run('C', ['status', '--porcelain']), '')
  run('C', ['cat-file', '-e', local], 1)
  run('C', ['ls-remote', '--exit-code', remote, 'refs/heads/missing'], 2)
  console.log('Clean reader recovered exactly the pushed commit. Local commit and missing ref unavailable.')

  const second = commit('C', 'continued')
  run('C', ['push', remote, 'HEAD:' + branch])
  assert.equal(tip(), second)
  run('B', ['push', remote, 'HEAD:' + branch], 1)
  assert.equal(tip(), second)
  assert.equal(run('B', ['rev-parse', 'HEAD']), local)
  assert.equal(readFileSync(join(root, 'B', 'draft'), 'utf8'), 'unfinished')
  console.log('Divergent old writer refused. Both workspaces preserved.')

  // The expected head is still correct on a separate ref. Git alone
  // cannot tell that a former writer no longer has authority.
  run('B', ['push', remote, 'HEAD:refs/heads/control'])
  assert.equal(run('C', ['ls-remote', '--exit-code', remote, 'refs/heads/control']).split('\t')[0], local)
  assert.equal(tip(), second)
  console.log('Unsafe control reproduced. Git accepted a former writer’s fast-forward on an unchanged ref.')
} finally {
  rmSync(root, { recursive: true, force: true })
}
