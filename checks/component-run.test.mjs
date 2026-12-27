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
  const parts = ['Hold outside work', 'actions/checkout@', 'Prepare isolated check tools', 'node scripts/ci/run.mts', 'Verify tests left a clean checkout']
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

test('a component spec fails through the runner and only follows its own imports', t => {
  const { cwd, put, run } = fixture(t)
  const path = 'components/chat/test/embed.spec.ts'
  put('delivery/settings.ts', 'export const enabled = false')
  put('chat/test/embed.spec.ts', [
    "import test from 'node:test'",
    "import { enabled } from '../../delivery/settings.ts'",
    "test('embed sees delivery', () => { if (!enabled) throw Error('delivery sentinel') })",
  ].join('\n'))
  put('chat/unrelated.test.ts', good)
  const plan = run('--list', '--for', 'delivery')
  assert.equal(plan.code, 0, plan.output)
  assert.ok(plan.output.includes(path))
  assert.doesNotMatch(plan.output, /unrelated/)
  for (const args of [[], ['--selected', path]]) {
    const broken = run(...args)
    assert.equal(broken.code, 1, broken.output)
    assert.match(broken.output, /delivery sentinel/)
  }
  put('delivery/settings.ts', 'export const enabled = true')
  const selected = run('--selected', path)
  assert.equal(selected.code, 0, selected.output)
  assert.match(selected.output, /"passed":1/)
  symlinkSync(join(cwd, path), join(cwd, 'components/chat/test/linked.spec.ts'))
  assert.equal(run('--list').code, 1)
})

test('report an unselected test instead of silently accepting it', t => {
  const { cwd, put, run } = fixture(t)
  const target = put('good.test.ts', good)
  put('elsewhere/new.test.mjs', 'process.exit(2)')
  put('test/other.spec.cjs', 'process.exit(2)')
  symlinkSync(target, join(cwd, 'components/broken.test.ts'))
  const result = run('--list')
  assert.equal(result.code, 1)
  assert.match(result.output, /new.test.mjs/)
  assert.match(result.output, /other.spec.cjs/)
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

test('each component run records its workload, elapsed time and coverage without copying child output', t => {
  const { put, run } = fixture(t)
  function read(result) {
    const row = key => JSON.parse(result.output.split('\n').find(line => line.startsWith(key + ' ')).slice(key.length + 1))
    const start = row('baseline'), suite = row('components'), file = row('result')
    assert.equal(start.format, 1)
    assert.equal(start.revision, null) // no repository in this temporary fixture
    assert.equal(start.clean, false)
    assert.match(start.workload, /^[a-f0-9]{64}$/)
    assert.equal(start.runtime.node, process.version)
    assert.equal(start.files, 1)
    assert.equal(file.path, 'components/group/sample.test.mts')
    assert.ok(file.durationMs >= 0)
    assert.ok(suite.durationMs >= 0)
    assert.equal(suite.run, start.run)
    assert.doesNotMatch(result.output, /do-not-copy/)
    return { start, file, suite }
  }
  const file = 'group/sample.test.mts'
  put(file, good + "; console.log('do-not-copy')")
  assert.doesNotMatch(run('--list').output, /baseline /)
  const first = read(run()), again = read(run())
  assert.equal(first.start.workload, again.start.workload)
  assert.notEqual(first.start.run, again.start.run)
  assert.equal(first.suite.success, true)
  assert.equal(first.file.passed, 1)
  put(file, good + "; test('new case', () => { throw Error('example') })")
  const broken = read(run())
  assert.notEqual(first.start.workload, broken.start.workload)
  assert.equal(broken.suite.success, false)
  assert.equal(broken.file.failed, 1)
})

test('focus selects the owner and direct feature consumers without importing on discovery', t => {
  const { cwd, put, run } = fixture(t)
  const ran = join(cwd, 'ran')
  put('core/src/job.ts', 'export const id = 7')
  put('core/src/job.test.ts', good)
  put('core/features.test.mts', good)
  put('core-helper/features.test.mts', "throw Error('wrong prefix')")
  put('reader/src/checks.ts', "import { id } from '../../core/src/job.ts'\nexport const getId = () => id")
  put('reader/features.test.mts', "import { getId } from './src/checks.ts'\n" + good + '\ngetId()')
  put('consumer/features.test.mts', [
    'import {id} from "../core/src/job.ts"',
    "import { writeFileSync } from 'node:fs'",
    "import test from 'node:test'",
    "test('observe the handoff',()=>writeFileSync('ran',String(id),{flag:'wx'}))",
  ].join('\n'))
  put('unrelated/unit.test.ts', "throw Error('wrong test')")
  const catalog = run('--catalog')
  assert.equal(catalog.code, 0, catalog.output)
  assert.match(catalog.output, /^core\s+4 files.+consumer\/features\.test\.mts.+core\/features\.test\.mts/m)
  const list = run('--list', '--for', 'core')
  assert.equal(list.code, 0, list.output)
  assert.deepEqual(list.output.trim().split('\n'), [
    'selected "components/consumer/features.test.mts"',
    'selected "components/core/features.test.mts"',
    'selected "components/core/src/job.test.ts"',
    'selected "components/reader/features.test.mts"',
  ])
  assert.equal(existsSync(ran), false)
  const focused = run('--for', 'core')
  assert.equal(focused.code, 0, focused.output)
  assert.equal(readFileSync(ran, 'utf8'), '7')
  assert.match(focused.output, /observe the handoff/)
  assert.match(focused.output, /"passed":4/)
  assert.doesNotMatch(focused.output, /^(?:baseline|components) /m)
})

test('catalog shows a direct example under both components, excluding source-only imports', t => {
  const { put, run } = fixture(t)
  put('speech/src/segment.ts', 'export const id = 7')
  put('other/src/job.ts', 'export const job = 3')
  put('verify/src/check.ts', "import { job } from '../../other/src/job.ts'\nexport const check = () => job")
  put('verify/test/unit.test.ts', good)
  put('verify/test/segment.test.ts', "import { id } from '../../speech/src/segment.ts'\nthrow Error('must not load')")
  const catalog = run('--catalog')
  assert.equal(catalog.code, 0, catalog.output)
  assert.match(catalog.output, /^speech\s+1 file\s+verify\/test\/segment\.test\.ts$/m)
  assert.match(catalog.output, /^verify\s+2 files\s+verify\/test\/segment\.test\.ts$/m)
  assert.match(catalog.output, /^other\s+2 files\s+Unit tests only$/m)
})

test('focus rejects an empty selection, a traversal and mixed timing options', t => {
  const { put, run } = fixture(t)
  put('a/basic.test.ts', good)
  for (const args of [['--for','missing'], ['--for','../a'], ['--for',''], ['--for','a','--against','goal'],
    ['--for','a','extra'], ['--list','--for','a/b']]) assert.notEqual(run(...args).code, 0)
  put('a/feature.test.ts', 'throw Error("broken")')
  assert.notEqual(run('--for', 'a').code, 0)
})

test('Donate focus includes only the already registered offline cases', t => {
  const { cwd, put, run } = fixture(t)
  mkdirSync(join(cwd, 'checks'))
  writeFileSync(join(cwd, 'checks/donate.test.mjs'), "import '../components/donate/offline.test.mjs'\n")
  put('donate/offline.test.mjs', good)
  put('donate/live.mjs', 'throw Error("never run this")')
  put('other/test.test.ts', good)
  const list = run('--list', '--for', 'donate')
  assert.equal(list.code, 0, list.output)
  assert.equal(list.output.trim(), 'selected "components/donate/offline.test.mjs"')
  assert.match(run('--catalog').output, /^donate\s+1 file.+offline.test.mjs/m)
  assert.equal(run('--for', 'donate').code, 0)
  assert.doesNotMatch(run('--list').output, /offline/)
  put('donate/unregistered.test.mjs', good)
  assert.notEqual(run('--for', 'donate').code, 0)
})

test('an explicit selection never executes an unrelated, duplicated or unregistered case', t => {
  const { put, run } = fixture(t)
  const chosen = 'components/consumer/src/path.test.ts'
  put('consumer/src/path.test.ts', good)
  put('other/features.test.mts', "throw Error('wrong owner')")
  const selected = run('--selected', chosen)
  assert.equal(selected.code, 0, selected.output)
  assert.match(selected.output, /^focused .*"files":1/m)
  assert.doesNotMatch(selected.output, /^baseline /m)
  for (const invalid of [[], [chosen, chosen], ['../unknown.test.ts'], [chosen, 'missing.test.ts']]) {
    assert.notEqual(run('--selected', ...invalid).code, 0)
  }
})

test('CI demands each real package-manager probe when the consumer suite is selected', t => {
  const { put, run } = fixture(t)
  const chosen = 'components/group-testing/test/consumer.test.ts'
  put('group-testing/test/consumer.test.ts', good)
  assert.equal(run('--selected', chosen).code, 0)
  const strict = run('--require-managers', '--selected', chosen)
  assert.notEqual(strict.code, 0)
  assert.match(strict.output, /Missing manager probes/)
})

test('CI refuses a skipped or empty repository suite and an unregistered Donate case', t => {
  const { cwd, put, run } = fixture(t)
  mkdirSync(join(cwd, 'checks'))
  const file = 'checks/local.test.mjs'
  const check = body => {
    writeFileSync(join(cwd, file), body)
    return run('--checks', file)
  }
  assert.equal(check(good).code, 0)
  for (const body of ['', good + "; test.skip('missing')", good + "; test.todo('later')"])
    assert.notEqual(check(body).code, 0)
  assert.notEqual(run('--checks','checks/../' + file).code,0)
  writeFileSync(join(cwd, 'checks/donate.test.mjs'), '')
  put('donate/new.test.mjs', good)
  assert.match(check(good).output, /Unselected component tests/)
})

test('a failed browser hook reports a bounded cause without exposing the fixture or absolute location', t => {
  const { cwd, put, run } = fixture(t)
  const categories = ['Browser protocol stalled', 'Browser protocol failed', 'Browser fixture missing', 'Browser fixture failed',
    'Browser fixture timed out', 'Browser startup failed', 'Browser transport closed']
  const messages = [...categories, 'Browser fixture failed with private text', 'local-only note']
  messages.forEach((reason, i) => {
    put('kit/' + i + '.test.ts', [
      "import { before, test } from 'node:test'",
      'before(() => { throw Error(' + JSON.stringify(reason) + ') })',
      "test('drawing', () => {})",
    ].join('\n'))
  })
  const { code, output } = run()
  assert.equal(code, 1)
  const failures = output.split('\n').filter(line => line.startsWith('failed ')).map(line => JSON.parse(line.slice(7)))
  assert.equal(failures.length, messages.length)
  for (const [i] of messages.entries()) {
    const failure = failures.find(entry => entry.file === 'components/kit/' + i + '.test.ts')
    assert.equal(failure?.error, 'failed running before hook', output)
    assert.equal(failure.cause, categories[i])
  }
  assert.ok(!output.includes(cwd))
  assert.doesNotMatch(output, /local-only|private text/)
  assert.match(output, /"failed":9/)
})
