import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

const tools = realpathSync(join(import.meta.dirname, '../tools'))
const header = "import test from 'node:test'\n"
const pass = "test('same', () => {})"
const split = "import './0/tests.mts'"
type Options = { flags?: string[], options?: string, write?: string, helpers?: Record<string, string | null> }

// One fresh runner per selection. Only drift fixtures may change their own temporary data.
function fixture(t: TestContext, sources: string[], options: Options = {}) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'verify-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const paths = sources.map((body, i) => {
    const file = join(dir, i + '.mts')
    writeFileSync(file, header + body)
    return file
  })
  if (options.helpers) {
    mkdirSync(join(dir, '0'))
    for (const [name, body] of Object.entries(options.helpers)) {
      const file = join(dir, '0', name)
      if (body === null) symlinkSync(paths[0], file)
      else writeFileSync(file, header + body)
    }
  }
  const result = spawnSync(process.execPath, [
    '--permission', '--allow-fs-read=' + tools, '--allow-fs-read=' + dir,
    ...(options.write ? ['--allow-fs-write=' + join(dir, options.write)] : []),
    ...(options.flags ?? []), '--input-type=module', '--eval', `
      import { checkModels } from ${JSON.stringify(new URL('../tools/models.mts', import.meta.url).href)}
      const result = await checkModels(process.argv.slice(1))
      console.log(JSON.stringify(result))
      process.exitCode = result.status
    `, ...paths,
  ], { cwd: dir, env: { NODE_OPTIONS: options.options }, timeout: 10_000, encoding: 'utf8' })
  assert.ok(result.stdout, result.error?.message ?? result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(result.status, report.status, result.stderr)
  return report
}

test('ambient Node test filters cannot hide a failing check', t => {
  const other = "test('other', () => { throw Error('bad rule') })"
  const sources = [pass + '\n' + other]
  const actual = fixture(t, sources)
  assert.equal(actual.status, 1)
  assert.equal(actual.results[0].failed, 1)
  for (const flag of ['--test-name-pattern=same', '--test-skip-pattern=other', '--test-only']) {
    for (const args of [{ flags: [flag] }, { options: flag }]) {
      const report = fixture(t, sources, args)
      assert.equal(report.status, 2, flag)
      assert.deepEqual(report.results, [])
      assert.match(report.errors.join(' '), /filter/)
    }
  }
})

test('each file supplies its own checks even when test names match', t => {
  const report = fixture(t, [pass, pass + '\n' + pass])
  assert.equal(report.status, 0)
  assert.deepEqual(report.results.map((row: { passed: number }) => row.passed), [1, 2])
  assert.equal(report.results[0].sha256, createHash('sha256').update(header + pass).digest('hex'))
})

test('a passing neighbor cannot cover a missing, incomplete or failed check', t => {
  for (const body of ['', "test.skip('skip', () => {})", "test.todo('later')",
    "test('parent', t => { t.test('child', () => new Promise(() => {})) })",
    pass + "\nthrow Error('incomplete import')"]) {
    assert.equal(fixture(t, [pass, body]).status, 2, body)
  }
  assert.equal(fixture(t, [pass, "test('broken', () => { throw Error('counterexample') })"]).status, 1)
})

test('a passing root cannot hide a disconnected test helper', t => {
  const link = "import './0/decision.test.mts'\n"
  const helpers = { 'decision.test.mts': pass }
  const good = fixture(t, [link + pass], { helpers })
  assert.equal(good.status, 0)
  assert.equal(good.results[0].passed, 2)
  for (const root of [pass, link + pass]) {
    const missing = fixture(t, [root, pass], { helpers: root === pass ? helpers : { 'decision.test.mts': '' } })
    assert.equal(missing.status, 2)
    assert.match(missing.errors.join(' '), /No checks in .*decision\.test\.mts/)
  }
  const failed = fixture(t, [link + pass], { helpers: { 'decision.test.mts': "test('broken', () => { throw Error('bad') })" } })
  assert.equal(failed.status, 1)
  assert.equal(failed.results[0].failed, 1)
})

test('a passing root must also load every declared helper regardless of its name', t => {
  const fault = "test('hidden counterexample', () => { throw Error('bad') })"
  const helpers = { 'controls.mts': fault }
  const orphan = fixture(t, [pass], { helpers })
  assert.equal(orphan.status, 2)
  assert.match(orphan.errors.join(' '), /Not loaded: .*controls\.mts/)
  const imported = fixture(t, ["import './0/controls.mts'\n" + pass], { helpers })
  assert.equal(imported.status, 1)
  assert.equal(imported.results[0].failed, 1)
})

test('a root includes checks and content from its own sibling directory', t => {
  const run = (helper: string) => fixture(t, [split, pass], { helpers: {
    'tests.mts': "import './helper.mts'\n" + pass, 'helper.mts': helper,
  } })
  const a = run('export const n = 1'), b = run('export const n = 2')
  assert.equal(a.status, 0, a.errors.join(' '))
  assert.equal(b.status, 0)
  assert.deepEqual(a.results.map((row: { passed: number }) => row.passed), [1, 1])
  assert.notEqual(a.results[0].sha256, b.results[0].sha256)
  assert.equal(a.results[1].sha256, b.results[1].sha256)
})

test('missing, linked or foreign modules cannot substitute for local evidence', t => {
  assert.equal(fixture(t, [split + '\n' + pass]).status, 2)
  assert.equal(fixture(t, [pass], { helpers: { 'link.mts': null } }).status, 2)
  assert.equal(fixture(t, [pass + "\nimport './1.mts'", pass]).status, 2)
})

test('a passing check on changed root or helper bytes stays unverified', t => {
  const change = "import { appendFileSync } from 'node:fs'\ntest('change', () => appendFileSync(new URL(import.meta.url), ' '))"
  const root = fixture(t, [change], { write: '0.mts' })
  const helper = fixture(t, [split], { helpers: { 'tests.mts': change }, write: '0/tests.mts' })
  for (const report of [root, helper]) {
    assert.equal(report.status, 2)
    assert.match(report.errors.join(' '), /changed/)
  }
})
