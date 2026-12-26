import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'

const script = 'scripts/test-components.mts'

// Repository checks may exercise this throwaway tree only. Never import or
// execute a test discovered in the actual components directory here.
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'aiur-selection-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  mkdirSync(join(cwd, 'components'))
  function put(file, source) {
    const path = join(cwd, 'components', file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, source)
    return path
  }
  function run(...args) {
    const result = spawnSync(process.execPath, [resolve(script), ...args], { cwd,
      env: { PATH: process.env.PATH, HOME: cwd }, encoding: 'utf8', timeout: 15_000 })
    assert.ifError(result.error)
    return { code: result.status, output: result.stdout + result.stderr }
  }
  return { cwd, put, run }
}

const good = "import {test} from 'node:test'; test('a case', () => {})"

test('CI holds before checkout and runs component cases separately on the checked-out revision', () => {
  const workflow = readFileSync('.github/workflows/v1.yml', 'utf8')
  const parts = ['Hold outside work', 'actions/checkout@', 'node --test checks/*.test.mjs', script, 'Verify tests left a clean checkout']
  let last = -1
  for (const part of parts) {
    const index = workflow.indexOf(part)
    assert.ok(index > last, 'missing or out of order ' + part)
    last = index
  }
  for (const key of ['GITHUB_SHA', 'GITHUB_RUN_ATTEMPT', 'git rev-parse HEAD', 'env -i', 'BASE_REV', 'HEAD_REV']) {
    assert.ok(workflow.includes(key), key)
  }
  assert.equal(workflow.split('dirty=$(git status --porcelain --ignored)').length, 3)
  assert.doesNotMatch(workflow.slice(workflow.indexOf('actions/checkout@')), /secrets\.|GH_TOKEN|github\.token|cache: true/)
})

test('regular .ts and .mts cases at any depth run once, listing is inert and links are ignored', t => {
  const { cwd, put, run } = fixture(t)
  const marker = join(cwd, 'ran')
  const first = put('a/nested/check.test.mts', good + "; import {writeFileSync} from 'node:fs'; writeFileSync('ran','1',{flag:'wx'})")
  put('b.test.ts', good)
  put('a/helper.mjs', 'process.exit(2)')
  put('a/node_modules/d/test.test.ts', 'process.exit(2)')
  symlinkSync(first, join(cwd, 'components', 'linked.ts'))
  symlinkSync(dirname(first), join(cwd, 'components', 'linked'))
  const list = run('--list')
  assert.equal(list.code, 0, list.output)
  assert.match(list.output, /check.test.mts/)
  assert.match(list.output, /b.test.ts/)
  assert.doesNotMatch(list.output, /helper|linked|node_modules/)
  assert.ok(!existsSync(marker))
  const all = run()
  assert.equal(all.code, 0, all.output)
  assert.match(all.output, /"passed":2/)
  assert.ok(existsSync(marker))
})

test('one new nested failure, absent or empty files, skips and todos cannot turn green', t => {
  const { put, run } = fixture(t)
  const none = run()
  assert.equal(none.code, 1)
  assert.match(none.output, /No component tests/)
  put('existing.test.ts', good)
  put('new/nested/broken.test.ts', "import {test} from 'node:test'; test('broken sentinel',()=>{throw Error('observed')})")
  put('new/zero.test.mts', "console.log('no tests')")
  put('new/no-result.test.ts', good + "; test.skip('skipped check', () => {}); test.todo('later')")
  const result = run()
  assert.equal(result.code, 1)
  for (const term of ['broken sentinel', 'observed', 'zero.test.mts', 'missing', 'skipped check', 'later']) {
    assert.ok(result.output.includes(term), result.output)
  }
})

test('report an unselected test instead of silently accepting it', t => {
  const { cwd, put, run } = fixture(t)
  const target = put('good.test.ts', good)
  put('elsewhere/new.test.mjs', 'process.exit(2)')
  symlinkSync(target, join(cwd, 'components/broken.test.ts'))
  const result = run('--list')
  assert.equal(result.code, 1)
  assert.match(result.output, /new.test.mjs/)
  assert.match(result.output, /broken.test.ts/)
})

test('unavailable secondary managers stay visible and the exception is file-specific', t => {
  const { put, run } = fixture(t)
  const optional = good + "; test('yarn installs the exact pack and loses only what a withheld service provides', t => t.skip('yarn is not usable here and stays unverified'))"
  put('group-testing/test/consumer.test.ts', optional)
  const result = run()
  assert.equal(result.code, 0, result.output)
  assert.match(result.output, /"optionalSkips":1/)
  assert.match(result.output, /unverified/)
  put('other.test.ts', optional)
  assert.equal(run().code, 1)
})
