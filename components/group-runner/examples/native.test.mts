import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs, { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, relative } from 'node:path'
import { test, type TestContext } from 'node:test'
import { sessionStore } from '../src/store.ts'
import { approvedClient, connection, guardTurn } from './app-server.mts'
import { fixture, observer, requireSavedTurn, stores } from './fixture-io.mts'
import { reply, model } from './local-responses.mts'
import { startReply } from './native.mts'
import { availableProfile, claimRun, privateProfile, readPlan, TrialHold } from './supervised.mts'

function trialData() {
  const account = { type: 'chatgpt', planType: 'pro' }
  const rateLimits = { limitId: 'codex', normalModelSlug: 'normal', planType: 'pro', spendControlReached: false,
    rateLimitReachedType: null, primary: { usedPercent: 45, windowDurationMins: 300, resetsAt: Math.floor(Date.now()/1000) + 3600 },
    secondary: null as unknown, credits: { hasCredits: false, unlimited: false, balance: '0.00' } }
  const methods: string[] = []
  const answers: Record<string, unknown> = {
    'account/read': { account },
    'model/list': { data: [{ model: 'normal', isDefault: true, hidden: false }], nextCursor: null },
    'mcpServerStatus/list': { data: [], nextCursor: null },
    'account/rateLimits/read': { ordinaryUsageAllowed: true, rateLimits, rateLimitsByLimitId: { codex: rateLimits } },
  }
  return { account, rateLimits, methods, answers, rpc: {
    async call(method: string) {
      methods.push(method)
      assert(Object.hasOwn(answers, method))
      return answers[method]
    },
  } }
}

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
const installed = `
  import * as attempt from '@aiur/group-runner/attempt'
  import * as session from '@aiur/group-runner/session'
  import * as recovery from '@aiur/group-runner/recovery'
  import * as codex from '@aiur/group-runner/codex'
  import * as store from '@aiur/group-runner/store'
  import { client } from './native.mts'
  const runner = { ...attempt, ...session, ...recovery, ...codex, ...store }
`
const entry = installed + `
  const { AIUR_RUNNER_PROFILE: profile, AIUR_CODEX_EXECUTABLE: path, AIUR_CODEX_SHA256: sha256 } = process.env
  await client(runner, { path, sha256 }, ...process.argv.slice(1), profile ? { profile } : undefined)
`

// The operator selects the client. There is no default and no search on PATH.
const selected = { path: process.env.AIUR_CODEX_EXECUTABLE, sha256: process.env.AIUR_CODEX_SHA256 }

function clientVersion() {
  const program = approvedClient(selected)
  const root = mkdtempSync(join(tmpdir(), 'aiur-version-'))
  try {
    const env = { PATH: process.env.PATH, HOME: root, CODEX_HOME: join(root, 'version'), TMPDIR: root }
    const version = spawnSync(program, ['--version'], { cwd: root, env, encoding: 'utf8', timeout: 3000 })
    if (version.status !== 0 || !['codex-cli 0.172.0-alpha.2', 'codex-cli 0.180.0'].includes(version.stdout.trim()))
      throw new TrialHold('untested App Server version')
    return version.stdout.trim()
  } finally { rmSync(root, { recursive: true, force: true }) }
}

async function probe(profile: string) {
  clientVersion()
  const dir = mkdtempSync(join(tmpdir(), 'aiur-plan-'))
  try {
    mkdirSync(join(dir, 'work'), { mode: 0o700 })
    const server = await connection(dir, { profile }, selected)
    try { await readPlan(server, 30_000) } finally { await server.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

async function installFixture(root: string) {
  const { pack } = await import('../../../scripts/packages/pack.mts')
  const { install } = await import('../../../scripts/packages/isolated.mts')
  const packages = pack(mkdtempSync(join(root, 'pack-')), ['group-runner'])
  assert.deepEqual(packages.map(b => b.owner.manifest.name), ['@aiur/group-runner'])
  const app = install(root, packages)
  const files = [
    new URL('./native.mts', import.meta.url), new URL('./delegate.mts', import.meta.url),
    new URL('./app-server.mts', import.meta.url), new URL('./local-responses.mts', import.meta.url),
    new URL('./fixture-io.mts', import.meta.url), new URL('./supervised.mts', import.meta.url),
  ]
  for (const source of files) copyFileSync(source, join(app, basename(source.pathname)))
  return app
}

async function main(live?: { profile: string, directory: string }) {
  const version = clientVersion()
  const { consumerRoot } = await import('../../../scripts/packages/isolated.mts')
  const root = consumerRoot()
  try {
    const env = { PATH: process.env.PATH, HOME: root, TMPDIR: root, AIUR_CODEX_EXECUTABLE: selected.path, AIUR_CODEX_SHA256: selected.sha256 }
    const app = await installFixture(root)
    for (const scenario of live ? ['finished'] : ['finished', 'cancelled', 'deadline', 'delivered']) {
      const dir = live?.directory ?? join(root, scenario)
      if (!live) {
        mkdirSync(dir, { mode: 0o700 })
        mkdirSync(join(dir, 'profile'), { mode: 0o700 })
      }
      const childEnv = live ? { ...env, AIUR_RUNNER_PROFILE: live.profile } : env
      function run(action: 'start' | 'read') {
        const result = spawnSync(process.execPath, ['--input-type=module', '-e', entry, dir, scenario, action],
        { cwd: app, encoding: 'utf8', env: childEnv, timeout: 55_000, maxBuffer: 16_384 })
        assert.ifError(result.error)
        const where = result.stderr.match(/(?:native|app-server|local-responses|fixture-io)\.mts:\d+(:\d+)?/g)
        assert.equal(result.status, 0, [scenario, action, 'failed', ...(where ?? [])].join(' '))
        return JSON.parse(result.stdout)
      }
      const start = performance.now()
      const first = run('start'), recovered = run('read')
      assert.equal(recovered.receipt, scenario === 'deadline' ? 'late-refused' : 'terminal')
      assert.deepEqual(run('read'), recovered)
      console.log(JSON.stringify({ mode: live ? 'supervised' : 'offline', version, scenario,
        ...first, freshReads: 2, ...recovered, wallMs: Math.round(performance.now() - start) }))
    }
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 2 })
  }
}

async function supervised(args: string[]) {
  let attempted = false
  try {
    const check = args.length === 1 && args[0] === '--check-subscription'
    const once = args.length === 2 && args[0] === '--supervised-once' && args[1] === '--no-paid-fallback'
    if (!check && !once) throw new TrialHold('explicit mode required')
    const profile = availableProfile(process.env.AIUR_RUNNER_PROFILE)
    await probe(profile)
    if (check) return console.log(JSON.stringify({ kind: 'eligible', submissions: 0 }))
    const directory = claimRun(profile)
    attempted = true
    await main({ profile, directory })
  } catch (error) {
    if (attempted) {
      console.log(JSON.stringify({ kind: 'unverified', submissions: 'unknown', retry: false }))
      process.exitCode = 1
    } else {
      const reason = error instanceof TrialHold ? error.message : 'preflight unavailable'
      console.log(JSON.stringify({ kind: 'held', reason, submissions: 0 }))
      process.exitCode = 2
    }
  }
}

if (import.meta.main && process.argv.length > 2 && process.argv[2] !== '--offline') {
  await supervised(process.argv.slice(2))
} else if (import.meta.main && process.argv[2] === '--offline') {
  assert.deepEqual(process.argv.slice(2), ['--offline'])
  await main()
} else {
  test('the isolated native client imports Runner and reads a saved decision without a provider', async t => {
    const { consumerRoot } = await import('../../../scripts/packages/isolated.mts')
    const root = consumerRoot()
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const app = await installFixture(root)
    const program = installed + `
      import assert from 'node:assert/strict'
      import { stores } from './fixture-io.mts'
      assert.equal(typeof client, 'function')
      const binding = { attempt: 'one', account: 'local', route: 'trial', role: 'test', model: 'demo' }
      const save = { binding, delivered: [], turns: 0, turnOpen: false }
      const writer = stores('.', false, runner.sessionStore)
      writer.sessions.transact('one', () => ({ result: true, save }))
      writer.reservations.close()
      const reader = stores('.', true, runner.sessionStore)
      assert.deepEqual(reader.sessions.transact('one', state => ({ result: state })), save)
      reader.reservations.close()
    `
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', program], {
      cwd: app, env: {}, encoding: 'utf8', timeout: 10_000, maxBuffer: 8192,
    })
    assert.ifError(result.error)
    assert.equal(result.status, 0, result.stderr)
  })

  test('the native host serializes a session decision and a fresh observer sees only committed state', t => {
    const { dir } = fresh(t)
    const writer = stores(dir, false, sessionStore)
    const observer = stores(dir, true, sessionStore)
    t.after(() => { observer.reservations.close(); writer.reservations.close() })
    const key = 'first'
    const binding = { attempt: key, account: 'local', route: 'trial', role: 'test', model: 'demo' }
    const saved = { binding, delivered: [], turns: 0, turnOpen: false }
    const observe = () => observer.sessions.transact(key, state => ({ result: state }))
    let nested = 0
    writer.sessions.transact(key, () => {
      assert.throws(() => writer.sessions.transact(key, () => ({ result: ++nested, save: saved })))
      assert.equal(observe(), undefined)
      return { result: true, save: saved }
    })
    assert.equal(nested, 0)
    assert.deepEqual(observe(), saved)
    assert.throws(() => observer.sessions.transact(key, () => ({ result: false, save: { ...saved, turns: 1 } })))
    assert.deepEqual(observe(), saved)
  })

  test('a delivered start needs a committed turn for the exact attempt and thread before exit', t => {
    const { dir } = fresh(t)
    const { reservations: db } = stores(dir, false, sessionStore)
    t.after(() => db.close())
    db.exec('CREATE TABLE codex_turns (attempt TEXT, thread TEXT, turn TEXT) STRICT')
    const check = () => requireSavedTurn(dir, 'first', 'thread', 'turn')
    const refuse = () => assert.throws(check, /saved turn/)
    refuse()
    const set = db.prepare('INSERT INTO codex_turns VALUES (?, ?, ?)')
    for (const row of [['other', 'thread', 'turn'], ['first', 'other', 'turn'],
      ['first', 'thread', null], ['first', 'thread', ''], ['first', 'thread', 'different']]) {
      set.run(...row)
      refuse()
      db.exec('DELETE FROM codex_turns')
    }
    db.exec('BEGIN')
    set.run('first', 'thread', 'turn')
    refuse()
    db.exec('COMMIT')
    check()
  })

  for (const mode of ['withheld', 'delivered'] as const) test(`only a matching ${mode} start reply can save proof in either arrival order`, async t => {
    const first = { id: 'turn', rootTurnId: 'turn', items: [], itemsView: 'notLoaded',
      status: 'inProgress', error: null, startedAt: null, completedAt: null, durationMs: null }
    for (const start of [first, { ...first, clientTurnId: null }]) for (const before of [true, false]) {
      const { dir, job } = fresh(t)
      const { account, model, role, route, revision, deadlineMs, limitRef } = job
      const witness = { binding: { attempt: 'first', account, model, role, route }, inputHash: revision,
        revision, deadlineMs, limitRef, threadId: 'thread', turnId: before ? 'turn' : '',
        exclusive: true, fromStart: true, nextCursor: null, exit: 0, finishedMs: Date.now() }
      const proof = join(dir, 'proof')
      const reply = startReply(mode)
      const reject = (other: ReturnType<typeof startReply>) => {
        assert.throws(() => other.save(dir, { job, witness }), /start reply/)
        assert(!existsSync(proof))
      }
      assert.equal(reply.received, false)
      reject(reply)
      const result = { turn: { ...start } }
      const response = Promise.resolve(result).then(reply.receive)
      if (mode === 'delivered') {
        assert.equal(await response, result)
        result.turn.id = 'later' // A consumer cannot change the exercise's independent expectation.
      } else await assert.rejects(response, /^Error: Drop the start reply/)
      assert.equal(reply.received, true)
      if (!before) reject(reply)
      witness.turnId = 'turn'
      const invalid = (raw: unknown) => {
        const other = startReply(mode)
        if (mode === 'delivered') assert.equal(other.receive(raw), raw)
        else assert.throws(() => other.receive(raw), /^Error: Drop the start reply/)
        reject(other)
      }
      const { error, ...withoutError } = start
      for (const wrong of [null, {}, { turn: null }, { turn: {} }, { turn: withoutError },
        { turn: start, clientTurnId: null }, { turn: { ...start, extra: null } },
        { turn: { ...start, id: null } }, { turn: { ...start, rootTurnId: null } },
        ...['turn', '', false, 0, {}, undefined].map(clientTurnId => ({ turn: { ...start, clientTurnId } })),
        { turn: { ...start, items: [{}] } }, { turn: { ...start, itemsView: 'full' } }, { turn: { ...start, durationMs: 0 } },
        { turn: { ...start, id: 'another' } }, { turn: { ...start, id: 'another', rootTurnId: 'another' } },
        { turn: { ...start, rootTurnId: 'another' } }, { turn: { ...start, status: 'failed' } },
        { turn: { ...start, error: 'rejected' } }]) invalid(wrong)
      for (const id of ['', ' ', 'bad\0id', '\ud800']) {
        witness.turnId = id
        invalid({ turn: { ...start, id, rootTurnId: id } })
      }
      witness.turnId = 'turn'
      reply.save(dir, { job, witness })
      assert.deepEqual(JSON.parse(readFileSync(proof, 'utf8')), { job, witness })
    }
  })

  test('an explicit subscription probe without a profile refuses instead of running tests', () => {
    const call = spawnSync(process.execPath, [import.meta.filename, '--check-subscription'], {
      encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH },
    })
    assert.equal(call.status, 2)
    assert.deepEqual(JSON.parse(call.stdout), { kind: 'held', reason: 'private profile required', submissions: 0 })
  })
  const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')
  // Node is the harmless native stand-in for an approved client. The other names on PATH only record that somebody ran them.
  const node = { path: realpathSync(process.execPath), sha256: sha256(process.execPath) }
  const hold = 'approved native Codex executable required'
  function trap(t: TestContext, mode = 0o755) {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), 'client-test-')), bin = join(dir, 'bin'), touched = join(dir, 'touched')
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    mkdirSync(bin)
    // Only this folder is searched. If a stand-in cannot run, for example on a noexec mount, no real program may take its place.
    for (const name of ['codex', 'npx', 'npm', 'mise']) {
      writeFileSync(join(bin, name), '#!/bin/sh\necho ran >> "' + touched + '"\n', { mode })
      const control = spawnSync(name, ['--version'], { env: { PATH: bin }, timeout: 3000 })
      assert(control.status === 0 && existsSync(touched), 'stand-in cannot run')
      rmSync(touched)
    }
    return { dir, bin, PATH: bin, touched: () => existsSync(touched) }
  }
  function unusable(dir: string, bin: string) {
    const file = (name: string, text: string, mode = 0o755) => { const path = join(dir, name); writeFileSync(path, text, { mode }); return { path, sha256: sha256(path) } }
    const native = file('native', '\x7fELF one'), link = join(dir, 'link')
    symlinkSync(native.path, link)
    return {
      native,
      cases: {
        'nothing selected': {}, 'no digest': { path: native.path }, 'no path': { sha256: native.sha256 }, 'only a name': { path: 'codex', sha256: sha256(join(bin, 'codex')) },
        'relative path': { path: relative(process.cwd(), native.path), sha256: native.sha256 }, 'not normalized': { path: dir + '/bin/../native', sha256: native.sha256 },
        'a link': { path: link, sha256: native.sha256 }, 'a missing file': { ...native, path: join(dir, 'missing') }, 'a directory': { ...native, path: dir },
        'a launcher script': { path: join(bin, 'codex'), sha256: sha256(join(bin, 'codex')) }, 'a script without a first line': file('plain', 'echo ran\n'),
        'not executable': file('data', '\x7fELF data', 0o644), 'other bytes': { ...native, sha256: '0'.repeat(64) },
        'part of a digest': { ...native, sha256: native.sha256.slice(0, 12) }, 'two digests': { ...native, sha256: native.sha256 + ' ' + node.sha256 },
      } as Record<string, { path?: string, sha256?: string }>,
    }
  }
  const settings = ({ path, sha256 }: { path?: string, sha256?: string }) => ({ ...(path !== undefined && { AIUR_CODEX_EXECUTABLE: path }), ...(sha256 !== undefined && { AIUR_CODEX_SHA256: sha256 }) })

  test('a stand-in that cannot run stops the test and never starts a program from the inherited PATH', t => {
    const { bin, touched } = trap(t), before = process.env.PATH
    t.after(() => { process.env.PATH = before })
    process.env.PATH = bin
    assert.throws(() => trap(t, 0o644), /stand-in cannot run/)
    assert.equal(touched(), false)
  })

  test('a malformed digest or a path that is not a regular file is refused without reading any content', t => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'client-test-')))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const path = join(dir, 'native')
    writeFileSync(path, '\x7fELF one', { mode: 0o755 })
    const digest = sha256(path), read = t.mock.method(fs, 'readFileSync')
    syncBuiltinESMExports()
    t.after(() => { read.mock.restore(); syncBuiltinESMExports() })
    for (const client of [{ path: dir, sha256: digest }, ...[undefined, '', digest.slice(1), digest + '0', digest.toUpperCase(), digest + '\n', 'g'.repeat(64)]
      .map(sha256 => ({ path, sha256 }))]) assert.throws(() => approvedClient(client), TrialHold)
    assert.equal(read.mock.callCount(), 0)
    assert.equal(approvedClient({ path, sha256: digest }), path)
    assert.equal(read.mock.callCount(), 1)
  })

  test('a missing, ambiguous or unapproved client holds before anything starts', async t => {
    const { dir, bin, PATH, touched } = trap(t), { native, cases } = unusable(dir, bin)
    mkdirSync(join(dir, 'work'))
    assert.equal(approvedClient(native), native.path)
    for (const [name, chosen] of Object.entries(cases)) {
      assert.throws(() => approvedClient(chosen), new TrialHold(hold), name)
      await assert.rejects(() => connection(dir, 'http://127.0.0.1:1/a/v1', chosen), new TrialHold(hold), name)
      const call = spawnSync(process.execPath, [import.meta.filename, '--offline'], { encoding: 'utf8', timeout: 5000, env: { PATH, ...settings(chosen) } })
      assert.notEqual(call.status, 0, name)
      assert.match(call.stderr, new RegExp(hold), name)
      assert.equal(call.stdout, '', name)
    }
    // The approved file changes after the writer. A reader must not start it.
    writeFileSync(native.path, '\x7fELF two')
    assert.throws(() => approvedClient(native), TrialHold)
    assert.equal(touched(), false)
  })

  test('the subscription check holds without an approved client and reserves no attempt', t => {
    const { dir, PATH, touched } = trap(t), trial = join(dir, 'trial'), profile = join(trial, 'codex')
    mkdirSync(trial, { mode: 0o700 })
    mkdirSync(profile, { mode: 0o700 })
    for (const args of [['--check-subscription'], ['--supervised-once', '--no-paid-fallback']]) {
      const call = spawnSync(process.execPath, [import.meta.filename, ...args], { encoding: 'utf8', timeout: 5000, env: { PATH, AIUR_RUNNER_PROFILE: profile } })
      assert.equal(call.status, 2)
      assert.deepEqual(JSON.parse(call.stdout), { kind: 'held', reason: hold, submissions: 0 })
    }
    assert.deepEqual([touched(), existsSync(join(trial, 'qualification'))], [false, false])
  })

  test('the version step runs the approved file and still refuses an untested version without a compiler', t => {
    const { PATH, touched } = trap(t)
    // No AIUR_TYPESCRIPT here. The version step must refuse before the package tools ask for a compiler.
    const call = spawnSync(process.execPath, [import.meta.filename, '--offline'], { encoding: 'utf8', timeout: 20_000, env: { PATH, ...settings(node) } })
    assert.notEqual(call.status, 0)
    assert.match(call.stderr, /untested App Server version/)
    assert.equal(touched(), false)
  })

  test('a writer and two readers start the approved file from another folder and never a name on PATH', async t => {
    const { dir, PATH, touched } = trap(t), log = join(dir, 'starts'), before = process.env.PATH
    mkdirSync(join(dir, 'work'))
    // Node opens this file for the argument "app-server", so the stand-in answers like a server.
    writeFileSync(join(dir, 'work', 'app-server'), `require('node:fs').appendFileSync(${JSON.stringify(log)}, process.execPath + '\\n')
      require('node:readline').createInterface({ input: process.stdin }).on('line', line => { const { id } = JSON.parse(line); if (id) console.log(JSON.stringify({ id, result: {} })) })`)
    process.env.PATH = PATH
    t.after(() => { process.env.PATH = before })
    const unused = () => { throw Error('unexpected') }
    for (const handler of [{ started: unused, completed: unused, use: unused }, undefined, undefined])
      assert.equal((await (await connection(dir, 'http://127.0.0.1:1/a/v1', node, handler)).close()).exit, 0)
    assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), Array(3).fill(node.path))
    assert.equal(touched(), false)
  })

  test('one isolated profile cannot start twice or inherit a repository', t => {
    const dir = mkdtempSync(join(tmpdir(), 'operator-check-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const profile = join(dir, 'codex')
    mkdirSync(profile, { mode: 0o700 })
    assert.equal(availableProfile(profile), profile)
    const state = claimRun(profile)
    assert.equal(state, join(dir, 'qualification'))
    assert.throws(() => claimRun(profile), TrialHold)
    assert.throws(() => availableProfile(profile), /attempt already reserved/)
    assert.equal(privateProfile(profile), profile)
    writeFileSync(join(dir, '.git'), 'gitdir: somewhere')
    assert.throws(() => privateProfile(profile), TrialHold)
  })

  test('a flag is required for an explicit start and never inferred from an environment variable', () => {
    for (const args of [['--supervised-once'], ['--check-subscription', '--supervised-once'], ['--other']]) {
      const call = spawnSync(process.execPath, [import.meta.filename, ...args], {
        encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH, AIUR_RUNNER_PROFILE: 'ignored' },
      })
      assert.equal(call.status, 2)
      assert.deepEqual(JSON.parse(call.stdout), { kind: 'held', reason: 'explicit mode required', submissions: 0 })
    }
  })

  test('a preflight that takes ten seconds cannot authorize work', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    let elapsed = 0
    t.mock.method(performance, 'now', () => elapsed)
    for (const clock of ['wall', 'elapsed']) {
      const { rpc } = trialData()
      const advance = (ms: number) => clock === 'wall' ? t.mock.timers.tick(ms) : elapsed += ms
      const slow = (delay: number) => ({ async call(method: string) {
        if (method === 'account/rateLimits/read') advance(delay)
        return rpc.call(method)
      } })
      await assert.rejects(() => readPlan(slow(10_000), 5_000), /stale allowance/)
      const grant = await readPlan(slow(9_999), 5_000)
      assert.equal(grant.current(), true)
      advance(1)
      assert.equal(grant.current(), false)
    }
  })

  test('an ordinary subscription with one current allowance window can be checked without a turn', async () => {
    const { rpc, methods } = trialData()
    const grant = await readPlan(rpc, 5000)
    assert.equal(grant.model, 'normal')
    assert.deepEqual(methods, ['account/read', 'mcpServerStatus/list', 'model/list', 'account/rateLimits/read'])
  })

  test('refuse ambiguous or spendable routes before submission', async () => {
    type Data = ReturnType<typeof trialData>
    const invalid: ((x: Data) => void)[] = [
      x => x.account.type = 'apiKey',
      x => x.account.planType = 'unknown',
      x => x.answers['mcpServerStatus/list'] = { data: [{}], nextCursor: null },
      x => x.answers['model/list'] = { data: [], nextCursor: 'more' },
      x => x.rateLimits.credits.hasCredits = true,
      x => x.rateLimits.credits.balance = '1',
      x => x.rateLimits.credits.unlimited = true,
      x => x.rateLimits.primary.usedPercent = 100,
      x => x.rateLimits.primary.resetsAt = Math.floor(Date.now()/1000),
      x => x.rateLimits.secondary = {},
      x => x.rateLimits.normalModelSlug = 'other',
      x => x.rateLimits.spendControlReached = true,
      x => Object.assign(x.answers['account/rateLimits/read'] as object, { ordinaryUsageAllowed: null }),
      x => Object.assign(x.answers['account/rateLimits/read'] as object, { rateLimitsByLimitId: { other: x.rateLimits } }),
    ]
    for (const change of invalid) {
      const d = trialData()
      change(d)
      await assert.rejects(() => readPlan(d.rpc, 5000), TrialHold)
      assert.equal(d.methods.some(method => method.startsWith('turn/') || method.startsWith('thread/')), false)
    }
  })

  test('a missing credit balance does not establish a zero balance', async () => {
    const d = trialData()
    Object.assign(d.rateLimits.credits, { balance: null })
    await assert.rejects(() => readPlan(d.rpc, 5_000), /paid fallback/)
  })

  test('a backward wall clock cannot extend permission before or after an account check', async t => {
    const start = Date.now()
    let elapsed = 0
    t.mock.method(Date, 'now', () => start + Math.floor(elapsed / 3))
    t.mock.method(performance, 'now', () => elapsed)
    const { rpc } = trialData()
    const late = { async call(method: string) {
      if (method === 'account/rateLimits/read') elapsed = 15_000
      return rpc.call(method)
    } }
    await assert.rejects(() => readPlan(late, 5000), /stale allowance/)
    const plan = await readPlan(rpc, 5_000)
    assert.equal(plan.current(), true)
    elapsed += 10_000
    assert.equal(plan.current(), false)
  })

  test('allowance must outlast the original writer even when the wall clock moved during setup', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
    const deadline = Date.now() + 30_000
    t.mock.timers.setTime(980_000)
    const { rateLimits, rpc } = trialData()
    rateLimits.primary.resetsAt = 1015
    await assert.rejects(() => readPlan(rpc, 30_000, deadline), /allowance/)
    rateLimits.primary.resetsAt = 1031
    rateLimits.secondary = { ...rateLimits.primary, resetsAt: 1030 }
    await assert.rejects(() => readPlan(rpc, 30_000, deadline), /allowance/)
    rateLimits.secondary = { ...rateLimits.primary }
    assert.equal((await readPlan(rpc, 30_000, deadline)).current(), true)
  })

  test('a slow wall clock cannot rearm an elapsed turn deadline', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    t.mock.method(Date, 'now', () => 100)
    let count = 0
    const guard = guardTurn(200, async () => { count++ }, () => {})
    t.mock.timers.tick(100)
    guard.disarm()
    assert.equal(count, 1)
  })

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
    assert.equal(seen!.digest, '98553e1e56b822a87bc10b4536a75dd67879560097143e1edfba38ead9266b51')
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

  const fn = (name: string) => ({ type: 'function', name, description: 'Fixture only', strict: false, parameters: { type: 'object' } })
  const trim = fn('run_trim'), report = fn('write_report'), question = fn('request_user_input')
  const group = { type: 'namespace', name: 'message_user', description: 'Ask a question', tools: [question] }

  for (const [version, tools] of [
    ['two functions only', [trim, report]],
    ['0.172.0-alpha.2', [question, trim, report]],
    ['0.180.0', [report, group, trim]],
  ] as const) {
    test('the offline responder keeps the same fixed actions for ' + version, () => {
      const body = { model, tools: [...tools] }
      const first = reply(body, 1), second = reply(body, 2), final = reply(body, 3)
      assert.match(first, /"name":"run_trim","arguments":"\{\}"/)
      assert.match(second, /"name":"write_report"/)
      assert.match(final, /Report written\./)
      assert.match(final, /response.completed/)
      assert.doesNotMatch(first + second + final, /message_user|request_user_input|Fixture only|Ask a question/)
    })
  }

  test('the offline responder refuses another model, another action or a fourth request', () => {
    const body = { model, tools: [trim, report] }
    assert.throws(() => reply(body, 4))
    assert.throws(() => reply({ ...body, model: 'other' }, 1))
    assert.throws(() => reply({ model, tools: [...body.tools, fn('shell')] }, 1))
  })

  test('the offline responder rejects missing, duplicate and disguised declarations', () => {
    const invalid: [string, unknown][] = [
      ['invalid tool list', { trim, report }],
      ['duplicate question', [trim, report, question, question]],
      ['duplicate namespace', [trim, report, group, group]],
      ['both question forms', [trim, report, question, group]],
      ['missing action', [trim, question]],
      ['duplicate action', [trim, trim, report]],
      ['missing type', [{ name: trim.name }, report]],
      ['missing name', [trim, { type: 'function' }]],
      ['wrong action type', [{ ...trim, type: 'namespace' }, report]],
      ['invalid strict flag', [{ ...trim, strict: 'false' }, report]],
      ['invalid parameters', [trim, { ...report, parameters: [] }]],
      ['extra members on a function', [trim, { ...report, tools: [question] }]],
      ['wrong question type', [trim, report, { ...question, type: 'custom' }]],
      ['unknown namespace', [trim, report, { ...group, name: 'other' }]],
      ['invalid description', [trim, report, { ...group, description: null }]],
      ['function as namespace', [trim, report, { ...group, type: 'function' }]],
      ['missing member list', [trim, report, { type: 'namespace', name: group.name }]],
      ['invalid declaration', [trim, report, null]],
    ]
    for (const [reason, tools] of invalid) assert.throws(() => reply({ model, tools }, 1), reason)
  })

  test('the offline responder allows only the one question function inside message_user', () => {
    for (const tools of [[], [null], [report], [fn('shell')], [question, question], [question, trim],
      [group], [{ name: question.name }], [{ ...question, type: 'custom' }], [{ ...question, tools: [] }]]) {
      assert.throws(() => reply({ model, tools: [trim, report, { ...group, tools }] }, 1))
    }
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
