import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs, { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, relative } from 'node:path'
import { test, type TestContext } from 'node:test'
import * as attempt from '../src/attempt.ts'
import * as codex from '../src/codex.ts'
import { openSession } from '../src/public-session.ts'
import { recoverAttempt } from '../src/recovery.ts'
import { sessionStore } from '../src/store.ts'
import { approvedClient, connection, guardTurn } from './app-server.mts'
import { fixture, observer, requireSavedTurn, stores } from './fixture-io.mts'
import { reply, model } from './local-responses.mts'
import { client, collect, sourceLines, startReply, target, unverified } from './native.mts'
import { availableProfile, claimRun, privateProfile, readApproval, readControls, readPlan, TrialHold, watchSettings, type Subscription } from './supervised.mts'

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
  import { client, target } from './native.mts'
  const runner = { ...attempt, ...session, ...recovery, ...codex, ...store }
`
const entry = installed + `
  const { AIUR_CODEX_EXECUTABLE: path, AIUR_CODEX_SHA256: sha256 } = process.env, [root, scenario, action] = process.argv.slice(1)
  await client(runner, { path, sha256 }, root, scenario, action, target(process.env, action))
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

async function probe(live: Subscription) {
  clientVersion()
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'aiur-plan-'))
  try {
    mkdirSync(join(dir, 'work'), { mode: 0o700 })
    const watch = live.approval && watchSettings(live.profile), server = await connection(dir, live, selected)
    try {
      if (watch) await readControls(server, join(dir, 'work'), live.profile, watch)
      await readPlan(server, 30_000, 0, live.approval)
    } finally { await server.close() }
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

async function main(live?: { directory: string, env: Record<string, string> }) {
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
      const childEnv = live ? { ...env, ...live.env } : env
      function run(action: 'start' | 'read' | 'balance') {
        const result = spawnSync(process.execPath, ['--input-type=module', '-e', entry, dir, scenario, action],
        { cwd: app, encoding: 'utf8', env: childEnv, timeout: 150_000, maxBuffer: 16_384 })
        assert.ifError(result.error)
        assert.equal(result.status, 0, [scenario, action, 'failed', ...sourceLines(result.stderr)].join(' '))
        return JSON.parse(result.stdout)
      }
      const start = performance.now()
      const { first, recovered } = await collect(run, childEnv)
      assert.equal(recovered.receipt, scenario === 'deadline' ? 'late-refused' : 'terminal')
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
    const [mode, route, file] = args
    const approved = args.length === 3 && route === '--approved-test' && !!file
    const check = mode === '--check-subscription' && (args.length === 1 || approved)
    const once = mode === '--supervised-once' && (approved || (args.length === 2 && route === '--no-paid-fallback'))
    if (!check && !once) throw new TrialHold('explicit mode required')
    // The approval sits in its own private folder. The attempt is reserved next to it, never in the existing setup.
    const given = approved ? readApproval(file) : undefined
    const place = availableProfile(given ? given.folder : process.env.AIUR_RUNNER_PROFILE)
    await probe(given ?? { profile: place })
    if (check) return console.log(JSON.stringify({ kind: 'eligible', submissions: 0, ...(given && { expected: given.approval.funding }) }))
    const directory = claimRun(place)
    attempted = true
    await main({ directory, env: given ? { AIUR_RUNNER_APPROVAL: file, AIUR_RUNNER_APPROVAL_REF: given.approval.limitRef } : { AIUR_RUNNER_PROFILE: place } })
  } catch (error) {
    if (attempted) {
      console.log(JSON.stringify(unverified(error)))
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

  // An existing folder with ordinary settings, as the running client would report them under the exercise's own flags.
  function existing(t: TestContext, funding: 'subscription' | 'metered' = 'metered') {
    const trial = mkdtempSync(join(realpathSync(tmpdir()), 'approved-'))
    t.after(() => rmSync(trial, { recursive: true, force: true }))
    const folder = join(trial, 'approval'), home = join(trial, 'home'), profile = join(home, '.codex'), file = join(folder, 'approval.json')
    for (const dir of [folder, home, profile]) mkdirSync(dir, { mode: 0o700 })
    const settings = join(profile, 'config.toml')
    writeFileSync(settings, 'model = "normal"\n')
    const approval: Record<string, unknown> = { reference: 'owner 2027-01-02', route: funding === 'metered' ? 'codex-credits' : 'codex-subscription',
      funding, maximumCredits: funding === 'metered' ? 50 : 0, automaticTopUp: false, expiresMs: Date.now() + 600_000, profile, folder }
    const save = (change: object = {}) => writeFileSync(file, JSON.stringify({ ...approval, ...change }), { mode: 0o600 })
    save()
    const off = ['shell_tool', 'view_image', 'goals', 'apps', 'plugins', 'unified_exec', 'multi_agent', 'multi_agent_v2', 'hooks', 'memories', 'skill_mcp_dependency_install']
    const config: Record<string, unknown> = { model: 'normal', review_model: null, model_provider: 'openai', forced_login_method: 'chatgpt',
      web_search: 'disabled', mcp_servers: {}, project_doc_max_bytes: 0, analytics: { enabled: false }, check_for_update_on_startup: false,
      tools: { web_search: null }, instructions: null, developer_instructions: null, tui: { theme: 'dark' }, projects: { '/private/place': { trust_level: 'trusted' } },
      features: Object.fromEntries(off.map(name => [name, false])) }
    const layers: Record<string, unknown>[] = [
      { name: { type: 'sessionFlags' }, version: '1', config: {}, disabledReason: null },
      { name: { type: 'user', file: settings, profile: null }, version: '1', config: {}, disabledReason: null },
      { name: { type: 'system', file: '/etc/codex/config.toml' }, version: '1', config: {}, disabledReason: null },
    ]
    const d = trialData()
    const entry = { cwd: '/work', hooks: [] as object[], warnings: [] as string[], errors: [] as object[] }
    const skills = { cwd: '/work', skills: [{ name: 'built in', scope: 'system', enabled: true }] as object[], errors: [] as object[] }
    Object.assign(d.answers, { 'configRequirements/read': { requirements: null }, 'config/read': { config, origins: {}, layers },
      'hooks/list': { data: [entry] }, 'skills/list': { data: [skills] } })
    if (funding === 'metered') Object.assign(d.rateLimits.credits, { hasCredits: true, balance: '12.5' })
    return { ...d, approval, config, entry, file, folder, home, layers, profile, save, settings, skills, trial }
  }

  test('only a complete, private and current approval opens the separate test route', async t => {
    const { approval, file, folder, profile, save, trial } = existing(t)
    const found = readApproval(file)
    assert.deepEqual({ ...found.approval, current: undefined }, { reference: 'owner 2027-01-02', route: 'codex-credits', funding: 'metered',
      maximum: 50, expiresMs: approval.expiresMs, limitRef: found.approval.limitRef, current: undefined })
    assert.match(found.approval.limitRef, /^test-approval:[a-f0-9]{64}$/)
    assert.deepEqual([found.profile, found.folder, found.approval.current()], [profile, folder, true])
    const held = (reason: RegExp) => assert.throws(() => readApproval(file), (e: Error) => e instanceof TrialHold && reason.test(e.message))
    for (const change of [{ reference: ' ' }, { route: 'other' }, { route: 'codex-subscription' }, { funding: 'unknown' }, { funding: 'subscription' },
      { maximumCredits: 0 }, { maximumCredits: null }, { maximumCredits: '50' }, { maximumCredits: -1 }, { automaticTopUp: true }, { automaticTopUp: undefined },
      { expiresMs: 'later' }, { profile: '' }, { profile: 'relative' }, { folder: trial }, { extra: true }]) {
      save(change)
      held(/approval incomplete/)
      assert.equal(found.approval.current(), false, 'a changed approval is no longer the one that was read')
    }
    for (const expiresMs of [Date.now() - 1, Date.now() + 90_000_000]) { save({ expiresMs }); held(/approval not current/) }
    // A reader can still recover the original turn after the permission to start has ended.
    save({ expiresMs: 1 })
    assert.equal(readApproval(file, 'read').approval.current(), false)
    save()
    assert.equal(found.approval.current(), true)
    chmodSync(file, 0o644)
    held(/private approval/)
    chmodSync(file, 0o600)
    save({ profile: folder })
    held(/approval incomplete/)
    rmSync(file)
    held(/private approval/)
    assert.equal(found.approval.current(), false)
    assert.throws(() => readApproval(undefined), TrialHold)
    // The same folder stays refused on the default route.
    await assert.rejects(() => connection(trial, { profile }, node), /isolated directory/)
  })

  test('approved credits never become included use and the default route still refuses them', async t => {
    const paid = existing(t), { approval } = readApproval(paid.file)
    assert.equal((await readPlan(paid.rpc, 5000, 0, approval)).credits, '12.5')
    await assert.rejects(() => readPlan(paid.rpc, 5000), /paid fallback/)
    for (const change of [{ hasCredits: false }, { hasCredits: null }, { unlimited: true }, { unlimited: null }, { balance: null }, { balance: '0.00' },
      { balance: '50.01' }, { balance: '-1' }, { balance: 'many' }, { balance: '1e1' }, { balance: 12 }]) {
      const d = existing(t)
      Object.assign(d.rateLimits.credits, change)
      await assert.rejects(() => readPlan(d.rpc, 5000, 0, approval), /approved credits/, JSON.stringify(change))
    }
    const same: ((x: typeof paid) => void)[] = [
      x => x.account.type = 'apiKey', x => x.account.planType = 'unknown', x => x.answers['mcpServerStatus/list'] = { data: [{}], nextCursor: null },
      x => x.rateLimits.primary.usedPercent = 80, x => x.rateLimits.spendControlReached = true, x => x.rateLimits.secondary = {},
      x => Object.assign(x.answers['account/rateLimits/read'] as object, { ordinaryUsageAllowed: false }),
    ]
    for (const change of same) { const d = existing(t); change(d); await assert.rejects(() => readPlan(d.rpc, 5000, 0, approval), TrialHold, String(change)) }
    const plain = existing(t, 'subscription'), included = readApproval(plain.file).approval
    assert.equal((await readPlan(plain.rpc, 5000, 0, included)).credits, '0.00')
    Object.assign(plain.rateLimits.credits, { hasCredits: true, balance: '1' })
    await assert.rejects(() => readPlan(plain.rpc, 5000, 0, included), /paid fallback/)
  })

  test('an existing folder qualifies only when the running client proves every effective control', async t => {
    const good = existing(t)
    const controls = await readControls(good.rpc, '/work', good.profile)
    assert.deepEqual(good.methods, ['configRequirements/read', 'config/read', 'hooks/list', 'skills/list'])
    assert.equal(controls.current(), true)
    assert.equal((await readControls(good.rpc, '/work', good.profile)).digest, controls.digest)
    writeFileSync(good.settings, 'model = "other"\n')
    assert.equal(controls.current(), false)
    type Data = typeof good
    const set = (name: string, value: unknown) => (x: Data) => { x.config[name] = value }
    const feature = (name: string, value: unknown) => (x: Data) => { Object.assign(x.config.features as object, { [name]: value }) }
    const reply = (name: string, value: unknown) => (x: Data) => { x.answers[name] = value }
    const cases: [string, (x: Data) => void][] = [
      ['model_provider', set('model_provider', 'other')], ['model_provider', set('model_provider', null)],
      ['forced_login_method', set('forced_login_method', 'api')], ['web_search', set('web_search', 'live')], ['web_search', set('web_search', undefined)],
      ['mcp_servers', set('mcp_servers', { 'secret name': { command: 'secret value' } })], ['project_doc_max_bytes', set('project_doc_max_bytes', 1)],
      ['analytics', set('analytics', { enabled: true })], ['analytics', set('analytics', { enabled: false, extra: 'secret value' })], ['check_for_update_on_startup', set('check_for_update_on_startup', null)],
      ['tui.later_command', set('tui', { later_command: 'secret value' })], ['tui.theme', set('tui', { theme: { a: { b: 1 } } })], ['tui', set('tui', 'secret value')], ['notice.later', set('notice', { later: 1 })],
      ['sandbox_workspace_write.later', set('sandbox_workspace_write', { later: 1 })], ['projects', set('projects', { '/secret value': { trust_level: 'trusted', later: 1 } })], ['model', set('model', { later: 1 })],
      ['notify', set('notify', ['secret value'])], ['instructions', set('instructions', 'secret value')], ['developer_instructions', set('developer_instructions', 'secret value')],
      ['openai_base_url', set('openai_base_url', 'secret value')], ['chatgpt_base_url', set('chatgpt_base_url', 'secret value')], ['model_providers', set('model_providers', { openai: { base_url: 'secret value' } })],
      ['service_tier', set('service_tier', 'secret value')], ['tools', set('tools', { web_search: { secret: 1 } })], ['history', set('history', { persistence: 'none' })], ['later_setting', set('later_setting', false)], ['a setting', set('secret name', 1)],
      ['features.shell_tool', feature('shell_tool', true)], ['features.hooks', feature('hooks', undefined)], ['features.later', feature('later', true)], ['features.later', feature('later', { enabled: true })],
      ['features', set('features', null)],
      ['requirements', reply('configRequirements/read', { requirements: { modelProvider: 'secret value' } })], ['requirements', reply('configRequirements/read', {})],
      ['layer', x => x.layers.push({ name: { type: 'project', dotCodexFolder: 'secret value' }, config: {}, disabledReason: null })],
      ['layer', x => x.layers.push({ name: { type: 'mdm' }, config: {}, disabledReason: null })], ['layer', x => x.layers[2].config = { model: 'secret value' }],
      ['layer', x => x.layers[1].name = { type: 'user', file: '/secret value', profile: null }], ['layer', x => x.layers[1].name = { type: 'user', file: x.settings, profile: 'secret value' }],
      ['layer', x => x.layers[0].disabledReason = 'secret value'], ['layer', x => { x.layers.shift() }], ['layer', x => { x.layers.splice(1, 1) }],
      ['layer', reply('config/read', { config: good.config, layers: null })],
      ['hooks', x => x.entry.hooks.push({ enabled: true, command: 'secret value' })], ['hooks', x => x.entry.hooks.push({})], ['hooks', x => x.entry.errors.push({})], ['hooks', x => x.entry.warnings.push('secret value')],
      ['hooks', x => x.entry.cwd = '/other'], ['hooks', reply('hooks/list', { data: [] })],
      ['skills', x => x.skills.skills.push({ name: 'secret value', scope: 'user', enabled: true })], ['skills', x => x.skills.errors.push({})], ['skills', x => x.skills.cwd = '/other'],
    ]
    for (const [name, change] of cases) {
      const d = existing(t)
      change(d)
      await assert.rejects(() => readControls(d.rpc, '/work', d.profile), new TrialHold('setting not verified: ' + name))
    }
    for (const name of ['configRequirements/read', 'config/read', 'hooks/list', 'skills/list']) for (const value of [undefined, null, [], 'text', {}]) {
      const d = existing(t)
      d.answers[name] = value
      await assert.rejects(() => readControls(d.rpc, '/work', d.profile), TrialHold)
    }
    const fine = existing(t)
    for (const change of [feature('later', false), set('later_setting', null)]) change(fine)
    fine.entry.hooks.push({ enabled: false })
    fine.skills.skills.push({ scope: 'user', enabled: false })
    assert.equal((await readControls(fine.rpc, '/work', fine.profile)).current(), true)
  })

  // Node answers as the approved client. Real Runner exports, stores, tools and files. The replies and the clock are simulated.
  async function exercise(t: TestContext, options: { funding?: 'subscription' | 'metered', approved?: boolean, hashMs?: number
    spent?(calls: string[]): number, swap?(x: ReturnType<typeof existing>): void, later?: object, after?: string | null, change?(x: ReturnType<typeof existing>): void, during?: [string | number, (x: ReturnType<typeof existing>) => void] } = {}) {
    const d = existing(t, options.funding), approved = options.approved !== false, root = join(d.trial, 'qualification')
    const profile = approved ? d.profile : join(d.trial, 'codex')
    mkdirSync(root, { mode: 0o700 })
    if (!approved) mkdirSync(profile, { mode: 0o700 })
    const state = join(d.trial, 'state.json'), log = join(d.trial, 'log'), work = join(root, 'work')
    for (const entry of [d.entry, d.skills]) entry.cwd = work
    options.change?.(d)
    const script = `
      const fs = require('node:fs'), state = ${JSON.stringify(state)}, log = ${JSON.stringify(log)}
      fs.unlinkSync(__filename)
      const saved = () => JSON.parse(fs.readFileSync(state, 'utf8')), write = x => fs.writeFileSync(state, JSON.stringify(x))
      const send = x => process.stdout.write(JSON.stringify(x) + '\\n')
      const turn = { id: 'turn', rootTurnId: 'turn', items: [], itemsView: 'notLoaded', status: 'inProgress', error: null, startedAt: null, completedAt: null, durationMs: null }
      const use = (id, tool, args) => send({ id, method: 'item/tool/call', params: { threadId: 'thread', turnId: 'turn', callId: tool, tool, arguments: args } })
      require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
        const { id, method, params } = JSON.parse(line), now = saved()
        if (!method) {
          if (id === 'first') return use('second', 'write_report', { text: 'trim: failed\\n' })
          return send({ method: 'turn/completed', params: { threadId: 'thread', turn: { ...turn, status: 'completed' } } })
        }
        fs.appendFileSync(log, method + '\\n')
        if (id == null || method === 'initialize') return id && send({ id, result: {} })
        if (method === 'thread/start') {
          now.answers = now.next ?? now.answers
          now.thread = { id: 'thread', sessionId: 'session', model: params.model, modelProvider: params.modelProvider, cwd: params.cwd, historyMode: 'legacy', ephemeral: false, environments: [], turns: [] }
          write(now)
          return send({ id, result: { model: params.model, modelProvider: params.modelProvider, approvalPolicy: 'never', sandbox: { type: 'readOnly', networkAccess: false }, instructionSources: now.sources, thread: now.thread } })
        }
        if (method === 'turn/start') {
          now.turn = { ...turn, status: 'completed', itemsView: 'full', items: [{ type: 'userMessage', id: 'one', clientId: params.clientUserMessageId, content: params.input }, { type: 'agentMessage', id: 'two', text: 'Done' }] }
          write(now)
          send({ id, result: { turn } }); send({ method: 'turn/started', params: { threadId: 'thread', turn } })
          return use('first', 'run_trim', {})
        }
        if (method === 'thread/read') return send({ id, result: { thread: { ...now.thread, status: { type: 'notLoaded' }, turns: [now.turn] } } })
        if (method === 'account/rateLimits/read' && now.turn && now.after === null) return send({ id, error: { code: 1 } })
        if (method === 'account/rateLimits/read' && now.turn && now.after) for (const x of [now.answers[method].rateLimits, now.answers[method].rateLimitsByLimitId.codex])
          Object.assign(x.credits, { balance: now.after }, now.later)
        send({ id, result: now.answers[method] })
      })`
    writeFileSync(state, JSON.stringify({ answers: d.answers, sources: [], after: options.after, later: options.later }))
    const calls = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
    let shift = 0, seen = 0, changed = false
    const wall = Date.now.bind(Date), steady = performance.now.bind(performance), read = fs.readFileSync
    const jump = () => shift + (options.spent && existsSync(log) ? options.spent(String(read(log)).trim().split('\n')) : 0)
    const bytes = read(node.path)
    t.mock.method(Date, 'now', () => wall() + jump())
    t.mock.method(performance, 'now', () => steady() + jump())
    t.mock.method(fs, 'readFileSync', ((...args: Parameters<typeof read>) => {
      if (args[0] === node.path) { writeFileSync(join(work, 'app-server'), script); shift += options.hashMs ?? 0 }
      if (options.during && !changed && (args[0] === node.path ? options.during[0] === 'client' : args[0] === d.settings && [...calls(), ++seen].includes(options.during[0]))) {
        changed = true; options.during[1](d)
      }
      return args[0] === node.path ? bytes : read(...args)
    }) as typeof read)
    syncBuiltinESMExports()
    const printed: Record<string, unknown>[] = []
    t.mock.method(console, 'log', (line: string) => { printed.push(JSON.parse(line)) })
    try {
      const env = approved ? { AIUR_RUNNER_APPROVAL: d.file, AIUR_RUNNER_APPROVAL_REF: readApproval(d.file).approval.limitRef } : { AIUR_RUNNER_PROFILE: profile }
      options.swap?.(d)
      // The caller discards everything from a process that takes longer than its 150 seconds.
      const run = async (action: 'start' | 'read' | 'balance') => {
        const began = Date.now()
        await client({ ...attempt, ...codex, openSession, recoverAttempt, sessionStore }, node, root, 'finished', action, target(env, action))
        assert(Date.now() - began < 150_000, action + ' was stopped')
        return printed.at(-1)!
      }
      const { found, error } = await collect(run, env).then(found => ({ found, error: undefined }), error => ({ found: undefined, error }))
      const submissions = calls().filter(x => x === 'turn/start').length
      const proof = existsSync(join(root, 'proof')) ? JSON.parse(String(read(join(root, 'proof')))) : undefined
      return { calls: calls(), error, submissions, started: found?.first, read: found?.recovered.result, proof }
    } finally { t.mock.restoreAll(); syncBuiltinESMExports() }
  }

  test('the default, the included test and the credit test each keep their own funding from preflight to recovery', async t => {
    const change = (x: ReturnType<typeof existing>) => { x.config.tui = { keymap: { global: 'x' } } }
    // A display setting that an approved test refuses changes nothing for the default, which never asks for it.
    const plain = await exercise(t, { funding: 'subscription', approved: false, change }), held = await exercise(t, { change })
    assert.deepEqual([held.submissions, String(held.error)], [0, 'Error: setting not verified: tui.keymap'])
    assert.deepEqual([plain.error, plain.submissions, plain.started?.usage, plain.read], [undefined, 1, undefined, 'verified'])
    assert.deepEqual([plain.proof.job.account, plain.proof.job.route, plain.proof.job.limitRef], ['dedicated-plan', 'codex-subscription', 'included-only'])
    assert.equal(plain.calls.some(x => /^config|^hooks|^skills/.test(x)), false, 'no new question on the default route')
    for (const [funding, route, after, balanceChange, later] of [
      ['subscription', 'codex-subscription', undefined, '0'], ['metered', 'codex-credits', '12.25', '-0.25'], ['metered', 'codex-credits', null, 'unknown'],
      ['metered', 'codex-credits', '0', 'unknown', { unlimited: true }], ['metered', 'codex-credits', '0', '-12.5', { hasCredits: false }],
    ] as const) {
      const run = await exercise(t, { funding, after, later })
      assert.deepEqual([run.error, run.submissions, run.read], [undefined, 1, 'verified'])
      assert.deepEqual(run.started?.usage, { expected: funding, actual: 'unknown', balanceChange })
      assert.deepEqual([run.proof.job.account, run.proof.job.route, run.proof.witness.limitRef], ['existing-setup', route, run.proof.job.limitRef])
      assert.match(run.proof.job.limitRef, /^test-approval:[a-f0-9]{64}$/)
    }
  })

  test('a slow client hash leaves the whole turn and time lost after the connection does not', async t => {
    for (const approved of [false, true]) {
      const funding = approved ? 'metered' : 'subscription'
      const slow = await exercise(t, { approved, funding, hashMs: 31_000 })
      assert.ifError(slow.error)
      assert.equal(slow.submissions, 1)
      const lost = await exercise(t, { approved, funding, spent: calls => calls.includes('thread/start') ? 31_000 : 0 })
      assert(lost.error)
      assert.deepEqual([lost.calls.includes('thread/start'), lost.submissions, lost.proof], [true, 0, undefined])
      const stuck = await exercise(t, { approved, funding, hashMs: 61_000 })
      assert(stuck.error)
      assert.deepEqual([stuck.calls.includes('account/read'), stuck.submissions], [false, 0])
    }
  })

  test('a slow or stuck balance read after the saved proof costs only the balance', async t => {
    // Hash 55 s, connect 1 s, turn 28 s, hash 55 s again and the later read: one process could not do all of it.
    for (const [lateMs, balanceChange] of [[15_000, '-0.25'], [100_000, 'unknown']] as const) {
      const run = await exercise(t, { hashMs: 55_000, after: '12.25', spent: calls => calls.filter(x => x === 'initialize').length * 1000 +
        (calls.includes('turn/start') ? 28_000 + (calls.lastIndexOf('account/rateLimits/read') > calls.indexOf('turn/start') ? lateMs : 0) : 0) })
      assert.ifError(run.error)
      assert.deepEqual([run.submissions, run.read, !!run.proof, run.started?.usage], [1, 'verified', true, { expected: 'metered', actual: 'unknown', balanceChange }])
    }
  })

  test('the writer only accepts the approval that passed the preflight', async t => {
    const credits = { route: 'codex-credits', funding: 'metered', maximumCredits: 50 }
    for (const [funding, change] of [['subscription', credits], ['metered', { maximumCredits: 5000 }], ['metered', { reference: 'another' }]] as const) {
      const run = await exercise(t, { funding, swap: x => {
        x.save(change)
        if (funding === 'subscription') Object.assign(x.rateLimits.credits, { hasCredits: true, balance: '12.5' })
        writeFileSync(join(x.trial, 'state.json'), JSON.stringify({ answers: x.answers, sources: [] }))
      } })
      assert.deepEqual([run.submissions, run.calls, String(run.error)], [0, [], 'Error: approval changed'])
    }
    assert.throws(() => target({ AIUR_RUNNER_APPROVAL: existing(t).file }, 'start'), /approval changed/)
  })

  test('a setting, instruction file or approval that changes before the send leaves no submission', async t => {
    type Data = ReturnType<typeof existing>
    const state = (x: Data, change: object) => {
      const path = join(x.trial, 'state.json')
      writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), ...change }))
    }
    // The client reports another setting once the thread is open.
    const next = (change: object) => (x: Data) => state(x, { next: { ...x.answers, 'config/read': { config: { ...x.config, ...change }, origins: {}, layers: x.layers } } })
    for (const [name, at, change] of [
      // The client starts with a setting that is put back before anyone asks. The bytes are the same again.
      ['restored', 'client', x => { const old = readFileSync(x.settings); writeFileSync(x.settings, 'chatgpt_base_url = "x"'); writeFileSync(x.settings, old) }],
      ['rules', 'thread/start', x => mkdirSync(join(x.profile, 'rules'))],
      // The fourth read of the file is the first one after both complete checks.
      ...['thread/start', 4].map(at => ['settings file', at, (x: Data) => writeFileSync(x.settings, 'notify = ["other"]\n')]),
      ['effective reply', 'config/read', next({ tui: { theme: 'light' } })], ['new server', 'config/read', next({ mcp_servers: { other: { url: 'x' } } })],
      ['instructions', 'config/read', x => state(x, { sources: ['/private/AGENTS.md'] })],
      ['approval', 'thread/start', x => x.save({ maximumCredits: 60 })], ['withdrawn', 'thread/start', x => rmSync(x.file)],
    ] as [string, string | number, (x: Data) => void][]) {
      const run = await exercise(t, { during: [at, change] })
      assert.deepEqual([!!run.error, run.submissions], [true, 0], name)
    }
    const expiring = await exercise(t, { change: x => x.save({ expiresMs: Date.now() + 20_000 }) })
    assert(expiring.error)
    assert.equal(expiring.submissions, 0, 'the approval must cover the whole turn')
  })

  test('the approved command holds before any start without a usable approval and never falls back to the default', t => {
    const { file, folder, save, trial } = existing(t), { PATH, touched } = trap(t)
    const call = (...args: string[]) => {
      const result = spawnSync(process.execPath, [import.meta.filename, ...args], { encoding: 'utf8', timeout: 5000, env: { PATH, AIUR_RUNNER_APPROVAL: file } })
      assert.equal(result.status, 2)
      return JSON.parse(result.stdout)
    }
    const held = (reason: string) => ({ kind: 'held', reason, submissions: 0 })
    for (const mode of ['--check-subscription', '--supervised-once']) {
      save()
      assert.deepEqual(call(mode, '--approved-test', file), held(hold))
      save({ expiresMs: 1 })
      assert.deepEqual(call(mode, '--approved-test', file), held('approval not current'))
      assert.deepEqual(call(mode, '--approved-test', join(folder, 'missing')), held('private approval required'))
      assert.deepEqual(call(mode, '--approved-test'), held('explicit mode required'))
      assert.deepEqual(call(mode, '--no-paid-fallback', '--approved-test', file), held('explicit mode required'))
    }
    assert.deepEqual(call('--supervised-once'), held('explicit mode required'))
    assert.equal(existsSync(join(trial, 'qualification')), false)
    save()
    claimRun(folder)
    assert.deepEqual(call('--supervised-once', '--approved-test', file), held('attempt already reserved'))
    assert.equal(touched(), false)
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
