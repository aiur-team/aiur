import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { gunzipSync, gzipSync } from 'node:zlib'
import { createManaged, type ManagedRecord } from '../../workspace-manager/worktree.ts'
import { createReadyHost, type ReadyHost } from './ready.mts'

const archive = 'vendor/sample.gz'
const library = 'node_modules/sample/index.js'
const bound = 'build/location'
const source = 'module.exports = 42\n'

function fixture(t: TestContext) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'ready-host-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const root = join(home, 'cache'), repo = join(home, 'project')
  mkdirSync(root, 0o700)
  mkdirSync(join(repo, 'vendor'), { recursive: true })
  const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', timeout: 5000 }).trim()
  git('init', '--quiet', '--template=', '--initial-branch=v1')
  writeFileSync(join(repo, '.gitignore'), 'node_modules/\nbuild/\n')
  writeFileSync(join(repo, archive), gzipSync(source))
  git('add', '.')
  const commit = () => {
    git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qam', 'input')
    return git('rev-parse', 'HEAD')
  }
  const revision = commit()
  writeFileSync(join(repo, '.npmrc'), 'local-only')
  const records = new Map<string, ManagedRecord>()
  const calls = { portable: 0, bound: 0, checks: 0, restored: 0 }
  const host: ReadyHost = {
    project: 'fixture', recipe: 'unpack/1', inputs: [archive], portable: [library], bound: [bound], root,
    current: request => request.ref === 'refs/heads/v1',
    tools: () => ({ native: false, toolchain: process.version, envDigest: 'offline' }),
    managed: {
      exclusive: visit => visit({ all: () => [...records.values()], save: item => records.set(item.ownershipRef, item) }),
      log(_owner, message) { if (message === 'seed restored') calls.restored++ },
    },
    admit: () => ({ current: () => true, drained: () => true, release() {} }),
    setup(folder, step) {
      calls[step]++
      const dest = join(folder, step === 'portable' ? library : bound)
      mkdirSync(dirname(dest), { recursive: true })
      const bytes = step === 'portable' ? gunzipSync(readFileSync(join(folder, archive))) : folder
      writeFileSync(dest, bytes, { flag: 'wx' })
      return !existsSync(join(folder, '.npmrc'))
    },
    verify(folder) {
      calls.checks++
      execFileSync(process.execPath, ['--check', library], { cwd: folder, env, timeout: 5000 })
      return readFileSync(join(folder, library), 'utf8') === source && readFileSync(join(folder, bound), 'utf8') === folder
    },
  }
  const request = (attempt: string) => ({
    mode: 'managed' as const, repo, revision, ref: 'refs/heads/v1', path: join(home, attempt), attempt, deadlineMs: Date.now() + 30_000,
  })
  return { home, root, repo, host, request, calls, commit, records, git }
}

test('two parallel writers share one setup and keep private files and local paths', async t => {
  for (const warm of [false, true]) {
    const { host, request, root, calls } = fixture(t)
    const ready = createReadyHost({ ...host, root: warm ? root : undefined })
    const start = performance.now()
    const pair = await Promise.all([ready(request('first')), ready(request('second'))])
    t.diagnostic(JSON.stringify({ warm, ...calls, elapsedMs: Math.round(performance.now() - start) }))
    for (const result of pair) {
      assert.equal(result.kind, 'ready', JSON.stringify(result))
      assert.equal(result.source, warm ? 'restored' : 'cold')
      assert.equal(result.head, request('first').revision)
    }
    assert.deepEqual(calls, { portable: warm ? 1 : 2, bound: 2, checks: 2, restored: warm ? 2 : 0 })
    const paths = ['first', 'second'].map(name => join(request(name).path, library))
    if (warm) {
      const [key] = readdirSync(root)
      assert.match(key, /^[a-f0-9]{64}$/)
      paths.push(join(root, key, 'files', library))
      assert.equal(existsSync(join(root, key, 'files', bound)), false)
    }
    for (const path of paths) {
      assert.equal(lstatSync(path).nlink, 1)
      assert.equal(realpathSync(path), path)
    }
    writeFileSync(paths[0], 'edit')
    for (const path of paths.slice(1)) assert.equal(readFileSync(path, 'utf8'), source)
  }
})

test('native tools need a live check in each checkout, and cost no builds or restores', async t => {
  const { host, request, root, calls } = fixture(t)
  const version = execFileSync(process.execPath, ['--version'], { encoding: 'utf8', env: {} }).trim()
  host.tools = () => ({ native: true, toolchain: version, envDigest: 'offline' })
  host.bound = []
  host.verify = folder => {
    calls.checks++
    return execFileSync(process.execPath, ['--version'], { cwd: folder, env: {}, encoding: 'utf8' }).trim() === version &&
      !existsSync(join(folder, library)) && !existsSync(join(folder, '.npmrc'))
  }
  const ready = createReadyHost(host)
  const one = await ready(request('native'))
  assert.equal(one.kind, 'ready')
  assert.equal(one.source, 'native')
  host.verify = () => { calls.checks++; return false }
  assert.deepEqual(await ready(request('unusable')), { kind: 'held', reason: 'verify' })
  host.tools = () => undefined
  assert.deepEqual(await ready(request('missing')), { kind: 'held', reason: 'tools' })
  assert.equal(existsSync(request('missing').path), false)
  assert.deepEqual(readdirSync(root), [])
  assert.deepEqual(calls, { portable: 0, bound: 0, checks: 2, restored: 0 })
})

test('two fresh hosts reuse the generation on disk even when lock input order changes', async t => {
  const { host, request, calls, root } = fixture(t)
  host.inputs = [archive, '.gitignore']
  assert.equal((await createReadyHost(host)(request('one'))).kind, 'ready')
  host.inputs = ['.gitignore', archive]
  assert.equal((await createReadyHost(host)(request('two'))).kind, 'ready')
  assert.equal(calls.portable, 1)
  assert.equal(readdirSync(root).length, 1)
  host.recipe = 'unpack/2'
  assert.equal((await createReadyHost(host)(request('three'))).kind, 'ready')
  assert.deepEqual(calls, { portable: 2, bound: 3, checks: 3, restored: 3 })
})

test('an unavailable seed before restore takes the cold path with no partial install', async t => {
  const { host, request, calls, root, home } = fixture(t)
  const ready = createReadyHost(host)
  assert.equal((await ready(request('one'))).kind, 'ready')
  const log = host.managed.log
  host.managed.log = (id, note) => {
    if (note.startsWith('created\n')) renameSync(root, join(home, 'offline'))
    log(id, note)
  }
  const two = await ready(request('two'))
  assert.equal(two.kind, 'ready')
  assert.equal(two.source, 'cold')
  assert.deepEqual(calls, { portable: 2, bound: 2, checks: 2, restored: 1 })
})

test('the ref, setup approval and recipe must still match after the builder returns', async t => {
  for (const change of ['ref', 'recipe', 'approval', 'toolchain']) {
    const { host, request, calls, root, repo, commit } = fixture(t)
    const setup = host.setup!
    host.setup = async (...args) => {
      const done = await setup(...args)
      if (change === 'ref') {
        writeFileSync(join(repo, '.gitignore'), 'other/\n', { flag: 'a' })
        commit()
      }
      if (change === 'recipe') host.recipe = 'changed'
      if (change === 'approval') host.current = () => false
      if (change === 'toolchain') host.tools = () => ({ native: false, toolchain: 'other', envDigest: 'offline' })
      return done
    }
    const original = request('one')
    assert.equal((await createReadyHost(host)(original)).kind, 'held', change)
    assert.equal(existsSync(original.path), false)
    assert.deepEqual(readdirSync(root), [])
    assert.deepEqual(calls, { portable: 1, bound: 0, checks: 0, restored: 0 })
  }
})

test('an unsuccessful setup or unresolved drain holds writers without a blind cold retry', async t => {
  for (const failure of ['failed', 'throw', 'undrained']) {
    const { host, request, calls, root } = fixture(t)
    const setup = host.setup!
    host.admit = () => ({ current: () => true, drained: () => failure !== 'undrained', release() {} })
    host.setup = async (...args) => {
      await setup(...args)
      if (failure === 'throw') throw Error('unresolved')
      return failure === 'undrained'
    }
    const ready = createReadyHost(host)
    const pair = await Promise.all([ready(request('first')), ready(request('second'))])
    assert.deepEqual(pair.map(row => row.kind), ['held', 'held'])
    if (failure === 'undrained') {
      assert.match(readdirSync(root)[0], /^\.[a-f0-9]{64}\.build$/)
      assert.equal((await ready(request('third'))).kind, 'held')
    } else assert.deepEqual(readdirSync(root), [])
    assert.deepEqual(calls, { portable: 1, bound: 0, checks: 0, restored: 0 })
  }
})

/** Hold the shared setup until the test lets it finish. Count its admissions and returned slots. */
function slow(host: ReadyHost) {
  const setup = host.setup!, started = Promise.withResolvers<void>(), end = Promise.withResolvers<boolean>()
  const slots = { admitted: 0, released: 0 }
  host.admit = () => {
    slots.admitted++
    return { current: () => true, drained: () => true, release() { slots.released++ } }
  }
  host.setup = async (folder, step, deadline) => {
    const done = await setup(folder, step, deadline)
    if (step === 'bound') return done
    started.resolve()
    return await end.promise && done
  }
  return { started: started.promise, finish: end.resolve, slots }
}

/** Let everything that can go on without the clock or the setup do so. */
const turn = () => new Promise<void>(resolve => setImmediate(resolve))
const now = async <T,>(result: Promise<T>) => {
  await turn()
  return Promise.race([result, turn().then(() => 'waiting' as const)])
}
const timeout = { kind: 'held', reason: 'timeout' }

test('each waiter ends at its own deadline while the shared setup goes on for the others', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const { host, request, calls, root, records } = fixture(t)
  const { started, finish, slots } = slow(host), ready = createReadyHost(host)
  const within = (attempt: string, ms: number) => ready({ ...request(attempt), deadlineMs: Date.now() + ms })
  const first = within('first', 30_000)
  await started
  const short = within('short', 200), longer = within('longer', 500)
  assert.equal(await now(short), 'waiting')
  t.mock.timers.tick(199)
  assert.equal(await now(short), 'waiting')
  t.mock.timers.tick(1)
  assert.deepEqual(await now(short), timeout)
  assert.equal(await now(longer), 'waiting')
  // The expired wait did not drop the shared setup. A new caller still joins it.
  const joined = within('joined', 20_000)
  t.mock.timers.tick(300)
  assert.deepEqual(await now(longer), timeout)
  assert.deepEqual([await now(first), await now(joined)], ['waiting', 'waiting'])
  assert.deepEqual(slots, { admitted: 1, released: 0 })
  assert.deepEqual(calls, { portable: 1, bound: 0, checks: 0, restored: 0 })
  assert.equal(records.size, 0)

  finish(true)
  for (const result of [await first, await joined, await within('later', 1000)]) {
    assert.equal(result.kind, 'ready', JSON.stringify(result))
    assert.equal(result.source, 'restored')
  }
  assert.equal(readdirSync(root).length, 1)
  assert.deepEqual(slots, { admitted: 1, released: 1 })
  assert.deepEqual(calls, { portable: 1, bound: 3, checks: 3, restored: 3 })
  for (const name of ['short', 'longer']) assert.equal(existsSync(request(name).path), false)
})

test('a setup that ends before the waiter’s deadline is used, and one that ends at the deadline is not', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  for (const late of [false, true]) {
    const { host, request, calls } = fixture(t)
    const { started, finish } = slow(host), ready = createReadyHost(host)
    const first = ready(request('first'))
    await started
    const job = { ...request('second'), deadlineMs: Date.now() + 20_000 }, second = ready(job)
    assert.equal(await now(second), 'waiting')
    // Move only the clock. The timer of a busy host can be later than the result. Real Git needs the five seconds left.
    t.mock.timers.setTime(job.deadlineMs - (late ? 0 : 5000))
    finish(true)
    const result = await second
    if (late) assert.deepEqual(result, timeout)
    else assert.equal(result.kind, 'ready', JSON.stringify(result))
    assert.equal((await first).kind, 'ready')
    assert.equal(existsSync(job.path), !late)
    assert.equal(calls.portable, 1)
  }
})

test('a waiter never replaces a failed or expired builder, and a later call can build', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  for (const cause of ['failed', 'expired']) {
    const { host, request, calls, root, records } = fixture(t)
    const setup = host.setup, { started, finish, slots } = slow(host), ready = createReadyHost(host)
    const first = ready({ ...request('first'), deadlineMs: Date.now() + 200 })
    await started
    const second = ready(request('second'))
    assert.equal(await now(second), 'waiting')
    if (cause === 'expired') t.mock.timers.tick(200)
    // The setup still runs, so the key stays busy and the waiter keeps its own time.
    assert.deepEqual([await now(first), await now(second)], ['waiting', 'waiting'])
    finish(cause === 'expired')
    assert.deepEqual([await now(first), await now(second)], Array(2).fill({ kind: 'held', reason: 'invalid' }), cause)
    assert.deepEqual(slots, { admitted: 1, released: 1 })
    assert.deepEqual(calls, { portable: 1, bound: 0, checks: 0, restored: 0 })
    assert.deepEqual([records.size, readdirSync(root)], [0, []])
    host.setup = setup
    const later = await ready(request('later'))
    assert.equal(later.kind, 'ready', JSON.stringify(later))
    assert.deepEqual([calls.portable, slots.admitted], [2, 2])
  }
})

test('a deadline beyond the longest timer does not end the wait at once', async t => {
  const { host, request, calls } = fixture(t)
  const { started, finish } = slow(host), ready = createReadyHost(host)
  const first = ready(request('first'))
  await started
  const second = ready({ ...request('second'), deadlineMs: Date.now() + 2 ** 32 })
  assert.equal(await Promise.race([second, delay(50, 'waiting')]), 'waiting')
  finish(true)
  assert.deepEqual([(await first).kind, (await second).kind, calls.portable], ['ready', 'ready', 1])
})

test('a clean Git status alone cannot stand in for the original ownership receipt', async t => {
  const { host, request, git, calls } = fixture(t)
  const check = host.verify
  host.verify = async (...args) => {
    const done = await check(...args)
    const metadata = git('-C', args[0], 'rev-parse', '--absolute-git-dir')
    renameSync(join(metadata, 'aiur-owner'), join(metadata, 'lost'))
    return done
  }
  const ready = createReadyHost(host)
  assert.equal((await ready(request('first'))).kind, 'held')
  assert.equal((await ready(request('first'))).kind, 'held')
  assert.equal(calls.checks, 1)
})

test('a concurrent receipt between preflight and reservation cannot start a second setup', async t => {
  const { host, request, home, calls, records } = fixture(t)
  const job = request('worker')
  delete host.root
  const other = await createManaged(job, host.managed)
  assert.notEqual(typeof other, 'string')
  const original = [...records.values()][0]
  assert.ok(original.made)
  const editing = join(job.path, 'build', 'location')
  mkdirSync(dirname(editing))
  writeFileSync(editing, 'unfinished')
  const hidden = join(home, 'before')
  renameSync(job.path, hidden)
  records.clear()
  const service = host.managed
  let visits = 0
  host.managed = { ...service, exclusive(visit) {
    if (++visits === 2) {
      renameSync(hidden, job.path)
      records.set(original.ownershipRef, original)
    }
    return service.exclusive(visit)
  } }
  assert.deepEqual(await createReadyHost(host)(job), { kind: 'held', reason: 'occupied' })
  assert.equal(visits, 2)
  assert.deepEqual(calls, { portable: 0, bound: 0, checks: 0, restored: 0 })
  assert.equal(readFileSync(editing, 'utf8'), 'unfinished')
  assert.equal(existsSync(join(job.path, library)), false)
  assert.deepEqual([...records.values()], [original])
})

test('cache aliases are refused before setup even with native tools or a missing root', async t => {
  for (const mode of ['portable', 'native', 'absent']) {
    const { host, request, home, root, calls, records } = fixture(t)
    const jobs = join(home, 'jobs')
    symlinkSync(root, jobs, 'dir')
    if (mode === 'native') host.tools = () => ({ native: true, toolchain: 'git', envDigest: 'offline' })
    if (mode === 'absent') host.root = join(root, 'future')
    const path = join(jobs, 'future', 'nested', 'worker')
    const result = await createReadyHost(host)({ ...request(mode), path })
    assert.equal(result.kind, 'held')
    assert.deepEqual(calls, { portable: 0, bound: 0, checks: 0, restored: 0 })
    assert.equal(records.size, 0)
    assert.deepEqual(readdirSync(root), [])
  }
})

test('a private seed cannot be staged in the original project', async t => {
  const { host, request, repo, calls } = fixture(t)
  host.root = repo
  const before = readdirSync(repo)
  assert.equal((await createReadyHost(host)(request('one'))).kind, 'held')
  assert.deepEqual(readdirSync(repo), before)
  assert.equal(calls.portable, 0)
})

test('an expired job, changed ref or private configuration cannot start a build', async t => {
  const { host, request, calls, root } = fixture(t)
  const ready = createReadyHost(host)
  for (const input of [
    { ...request('expired'), deadlineMs: Date.now() - 1 },
    { ...request('wrong'), revision: '0'.repeat(40) },
    { ...request('branch'), ref: 'refs/heads/other' },
  ]) assert.equal((await ready(input)).kind, 'held')
  for (const name of ['.npmrc', '../local', '.git/config', '.env']) {
    host.inputs = [name]
    assert.equal((await ready(request('private'))).kind, 'held')
  }
  assert.deepEqual(readdirSync(root), [])
  assert.deepEqual(calls, { portable: 0, bound: 0, checks: 0, restored: 0 })
})

test('failed local setup, a dirty worker or stale approval cannot be handed off on a good seed', async t => {
  const { host, request, calls } = fixture(t)
  const ready = createReadyHost(host), setup = host.setup!, verify = host.verify
  host.setup = (path, step, deadline) => step !== 'bound' && setup(path, step, deadline)
  assert.equal((await ready(request('failed'))).kind, 'held')
  host.setup = setup
  host.verify = async (path, deadline) => {
    const ok = await verify(path, deadline)
    writeFileSync(join(path, 'unexpected'), 'edit')
    return ok
  }
  const dirty = request('dirty')
  assert.equal((await ready(dirty)).kind, 'held')
  assert.equal((await ready(dirty)).kind, 'held')
  assert.equal(readFileSync(join(dirty.path, 'unexpected'), 'utf8'), 'edit')
  host.verify = async (...args) => {
    const ok = await verify(...args)
    host.current = () => false
    return ok
  }
  assert.equal((await ready(request('withdrawn'))).kind, 'held')
  assert.deepEqual(calls, { portable: 1, bound: 2, checks: 2, restored: 3 })
})
