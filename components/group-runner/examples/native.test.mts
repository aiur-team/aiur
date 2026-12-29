import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { guardTurn } from './app-server.mts'
import { fixture, observer } from './fixture-io.mts'
import { reply, model } from './local-responses.mts'

function fresh(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'native-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const job = fixture(dir)
  const work = join(dir, 'work')
  const call = (tool: string, args: object = {}) => ({ threadId: 'a', turnId: 'b', tool, arguments: args })
  const run = observer(work, job, 'a', 'b')
  return { dir, work, job, run, call }
}

// This entry point resolves the public exports in the isolated npm installation.
const entry = `
  import * as attempt from '@aiur/group-runner/attempt'
  import * as session from '@aiur/group-runner/session'
  import * as recovery from '@aiur/group-runner/recovery'
  import * as codex from '@aiur/group-runner/codex'
  import { client } from './native.mts'
  await client({ ...attempt, ...session, ...recovery, ...codex }, ...process.argv.slice(1))
`

async function main() {
  const { pack } = await import('../../../scripts/packages/pack.mts')
  const { consumerRoot, install } = await import('../../../scripts/packages/isolated.mts')
  const root = consumerRoot()
  try {
    const env = { PATH: process.env.PATH, HOME: root, CODEX_HOME: join(root, 'version'), TMPDIR: root }
    const version = spawnSync('codex', ['--version'], { cwd: root, env, encoding: 'utf8', timeout: 3000 })
    assert(version.status === 0 && version.stdout.trim() === 'codex-cli 0.172.0-alpha.2', 'Requires codex-cli 0.172.0-alpha.2')
    const packages = pack(mkdtempSync(join(root, 'pack-')), ['group-runner'])
    assert.deepEqual(packages.map(b => b.owner.manifest.name), ['@aiur/group-runner'])
    const app = install(root, packages)
    const files = [
      new URL('./native.mts', import.meta.url), new URL('./delegate.mts', import.meta.url),
      new URL('./app-server.mts', import.meta.url), new URL('./local-responses.mts', import.meta.url),
      new URL('./fixture-io.mts', import.meta.url),
    ]
    for (const source of files) copyFileSync(source, join(app, basename(source.pathname)))
    for (const scenario of ['finished', 'cancelled', 'deadline']) {
      const dir = join(root, scenario)
      mkdirSync(dir, { mode: 0o700 })
      mkdirSync(join(dir, 'profile'), { mode: 0o700 })
      function run(action: 'start' | 'read') {
        const result = spawnSync(process.execPath, ['--input-type=module', '-e', entry, dir, scenario, action],
        { cwd: app, encoding: 'utf8', env, timeout: 55_000, maxBuffer: 16_384 })
        assert.ifError(result.error)
        const where = result.stderr.match(/(?:native|app-server|local-responses|fixture-io)\.mts:\d+(:\d+)?/g)
        assert.equal(result.status, 0, [scenario, action, 'failed', ...(where ?? [])].join(' '))
        return JSON.parse(result.stdout)
      }
      const first = run('start'), recovered = run('read')
      assert.equal(recovered.receipt, scenario === 'deadline' ? 'late-refused' : 'terminal')
      assert.deepEqual(run('read'), recovered)
      console.log(JSON.stringify({ scenario, ...first, freshReads: 2, ...recovered }))
    }
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 2 })
  }
}

if (import.meta.main && process.argv[2] === '--offline') {
  assert.deepEqual(process.argv.slice(2), ['--offline'])
  await main()
} else {
  test('the turn deadline fires before a stalled reply and bounds interruption', t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 200 })
    const events: string[] = []
    const timed = guardTurn(230, async () => { events.push('interrupt') }, () => events.push('stop'))
    t.mock.timers.tick(29)
    assert.equal(events.length, 0)
    t.mock.timers.tick(1)
    assert.deepEqual(events, ['interrupt'])
    t.mock.timers.tick(3_000)
    assert.deepEqual(events, ['interrupt', 'stop'])
    timed.disarm()
    const quiet = guardTurn(Date.now() + 1, async () => { events.push('late') }, () => events.push('extra'))
    quiet.disarm()
    t.mock.timers.tick(5_000)
    assert.deepEqual(events, ['interrupt', 'stop'])
  })

  test('an unknown native turn at expiry stops the disposable writer', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 200 })
    let stopped = 0
    guardTurn(210, async () => { throw Error('No confirmed turn') }, () => stopped++)
    t.mock.timers.tick(10)
    await Promise.resolve()
    t.mock.timers.tick(3_000)
    assert.equal(stopped, 1)
  })

  test('only the fixed failing test followed by the observed report can produce a publication', t => {
    const { dir, work, run, call } = fresh(t)
    assert.equal(statSync(dir).mode & 0o077, 0)
    assert.equal(run.publication(), undefined)
    assert.equal(run.use(call('run_trim')), 'trim: failed')
    assert.equal(run.publication(), undefined)
    assert.equal(run.use(call('write_report', { text: 'trim: failed\n' })), 'published')
    assert.equal(readFileSync(join(work, 'report.txt'), 'utf8'), 'trim: failed\n')
    const seen = run.publication()
    assert.equal(seen?.subjectExit, 1)
    assert.equal(seen?.test, 'trim')
    assert.match(seen!.digest, /^[0-9a-f]{64}$/)
    assert.equal(run.count(), 2)
    assert.throws(() => run.use(call('run_trim')))
  })

  test('another turn, arbitrary options, an expired grant, a changed test and premature publication fail closed', t => {
    const { work, job, call } = fresh(t)
    for (const bad of [call('shell'), call('run_trim', { path: 'other' }), call('write_report', { text: 'trim: failed\n' }),
      { ...call('run_trim'), turnId: 'other' }, { ...call('run_trim'), threadId: 'other' }]) {
      const run = observer(work, job, 'a', 'b')
      assert.throws(() => run.use(bad))
      assert.equal(run.count(), 0)
    }
    const late = observer(work, { ...job, deadlineMs: 0 }, 'a', 'b')
    assert.throws(() => late.use(call('run_trim')))
    writeFileSync(join(work, 'trim.test.mjs'), 'process.exitCode = 1')
    const changed = observer(work, job, 'a', 'b')
    assert.throws(() => changed.use(call('run_trim')))
    assert.equal(changed.count(), 0)
  })

  test('a plausible answer cannot replace the observed test result', t => {
    const { run, call } = fresh(t)
    run.use(call('run_trim'))
    assert.throws(() => run.use(call('write_report', { text: 'trim: passed\n' })))
    assert.equal(run.publication(), undefined)
  })

  test('the offline responder refuses another model, another action or a fourth request', () => {
    const body = { model, tools: [{ name: 'run_trim' }, { name: 'write_report' }] }
    assert.match(reply(body, 1), /run_trim/)
    assert.match(reply(body, 2), /write_report/)
    assert.match(reply(body, 3), /response.completed/)
    assert.throws(() => reply(body, 4))
    assert.throws(() => reply({ ...body, model: 'other' }, 1))
    assert.throws(() => reply({ model, tools: [...body.tools, { name: 'shell' }] }, 1))
  })

  test('one interrupted turn receives at most one request across cancellation and expiry', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 200 })
    const stalled = Promise.withResolvers<void>()
    let requests = 0, stops = 0
    const guard = guardTurn(210, () => { requests++; return stalled.promise }, () => stops++)
    const request = guard.cancel()
    t.mock.timers.tick(10)
    assert.equal(requests, 1)
    t.mock.timers.tick(3_000)
    assert.equal(stops, 1)
    stalled.resolve()
    await request
    guard.disarm()
  })
}
