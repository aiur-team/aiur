import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const probe = join(import.meta.dirname, '../tools/native.bash')

test('feature: a real shell fixture receives literal arguments and a clean directory on every run', t => {
  const dir = mkdtempSync(join(tmpdir(), 'verify shell '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'test case.bash')
  writeFileSync(file, 'test ! -e mark || exit 8\ntouch mark\nprintf "%s" "$1"\nexit "$2"\n')
  const run = (status: string) => spawnSync('bash', [probe, 'bash', file, 'a b; $(false)', status],
    { cwd: dir, env: { PATH: process.env.PATH, TMPDIR: dir }, encoding: 'utf8' })
  for (const status of [0, 23, 0]) {
    const result = run(String(status))
    assert.equal(result.status, status, result.stderr)
    assert.equal(result.stdout, 'a b; $(false)')
    assert.deepEqual(readdirSync(dir), ['test case.bash'])
  }
  writeFileSync(file, 'echo should-never-run\nif\n')
  const invalid = run('0')
  assert.notEqual(invalid.status, 0)
  assert.equal(invalid.stdout, '')
})

test('a missing solver and an invalid harness cannot produce evidence', t => {
  const dir = mkdtempSync(join(tmpdir(), 'verify rust '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'example.rs')
  writeFileSync(file, 'fn main() {}')
  const run = (name: string) => spawnSync('bash', [probe, 'rust', file, name], {
    env: { PATH: '/usr/bin:/bin', TMPDIR: dir, KANI: join(dir, 'missing') }, encoding: 'utf8',
  })
  assert.equal(run('proof').status, 127)
  assert.equal(run('--help').status, 64)
  assert.equal(readFileSync(file, 'utf8'), 'fn main() {}')
  assert.deepEqual(readdirSync(dir), ['example.rs'])
})
