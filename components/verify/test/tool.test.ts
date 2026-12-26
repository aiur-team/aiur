import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const script = join(import.meta.dirname, '../tools/check.mts')
const run = (...args: string[]) => spawnSync(process.execPath, [script,...args], {
  cwd: tmpdir(), env: {}, encoding: 'utf8',
})

test('feature: find a reviewed model by issue without installing tools or trusting the working directory', () => {
  const offered = run('--list')
  assert.equal(offered.status, 0, offered.stderr)
  assert.match(offered.stdout, /\bBO-77\b/)
  const check = run('9340')
  assert.equal(check.status, 0, check.stderr)
  assert.match(check.stdout, /BO-77.*model/i)
  assert.match(check.stdout, /[a-f0-9]{64}/)
  assert.match(check.stdout, /[1-9][0-9]* passed/)
  assert.match(check.stdout, /Implementation.*unchecked/i)
})

test('a path, extra argument, held device or missing model never invokes an arbitrary checker', () => {
  for (const args of [['../other'], ['BO-70'], ['BO-71'], ['BO-77','--run'], ['--eval'], ['0'], ['catalog']]) {
    const result = run(...args)
    assert.equal(result.status, 2, result.stderr)
    assert.doesNotMatch(result.stdout, /passed/)
  }
})
