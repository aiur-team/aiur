import assert from 'node:assert/strict'
import { execFile, execFileSync, type ExecFileSyncOptions } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { inspect, promisify } from 'node:util'
import { createManaged, type ManagedHost, type ManagedRecord } from '../../workspace-manager/worktree.ts'
import { publishSeed } from '../src/publish.ts'
import { restoreSeed } from '../src/restore.ts'
import { prepareSeed } from '../src/seed.ts'

const run = promisify(execFile)
const dependency = 'node_modules/sample/index.js', code = 'module.exports = 42\n'
const files = ['package.json', 'pnpm-lock.yaml', 'sample.tgz']
const flags = ['--offline', '--ignore-scripts', '--package-import-method=copy', '--config.node-linker=hoisted']
const folder = 'warm checkout '
const digest = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')

// Node copies the stderr of a synchronous child to ours unless it is piped.
function child(name: string, args: string[], options: Omit<ExecFileSyncOptions, 'stdio' | 'encoding'> = {}) {
  return execFileSync(name, args, { ...options, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

// An interrupted checkout stays for reconciliation. Only the current user can read this folder.
function privateHome(t: TestContext, remove = (home: string) => rmSync(home, { recursive: true, force: true })) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), folder))), kept: string[] = []
  t.after(() => guard({ stage: 'cleanup' }, () => { if (!kept.length) remove(home) }))
  return { home, kept }
}

function fixture(t: TestContext) {
  const { home, kept } = privateHome(t)
  const repo = join(home, 'repo')
  mkdirSync(join(repo, 'package'), { recursive: true })
  const env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', COREPACK_ENABLE_NETWORK: '0',
    CI: 'true', PNPM_MAX_WORKERS: '1' }
  const command = (name: string, ...args: string[]) =>
    child(name, args, { cwd: repo, env, timeout: 15_000 }).trim()
  const manager = 'pnpm@' + command('pnpm', '--version')
  const manifest = { name: 'fixture', private: true, packageManager: manager, dependencies: { sample: 'file:sample.tgz' } }
  writeFileSync(join(repo, 'package.json'), JSON.stringify(manifest))
  writeFileSync(join(repo, '.gitignore'), 'node_modules/\n')
  writeFileSync(join(repo, 'package/package.json'), '{"name":"sample","version":"1.0.0"}')
  writeFileSync(join(repo, 'package/index.js'), code)
  writeFileSync(join(repo, 'check.cjs'), [
    "const answer = require('sample')",
    "require('node:assert/strict').equal(answer, 42)",
    "require('node:fs').writeFileSync('result', String(answer), {flag:'wx'})",
  ].join('\n'))
  command('tar', '-czf', 'sample.tgz', 'package')
  command('pnpm', 'install', '--lockfile-only', ...flags, '--store-dir', join(home, 'lock-store'))
  command('git', 'init', '-q', '--template=')
  command('git', 'add', '.')
  command('git', '-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'input')
  const revision = command('git', 'rev-parse', 'HEAD')
  t.diagnostic(JSON.stringify({ revision, manager, node: process.version, slots }))
  return { home, repo, revision, manager, env, kept }
}

type Project = ReturnType<typeof fixture>
type Mode = 'cold' | 'native' | 'seeded'
type Variant = 'compatible' | 'different platform' | 'other host' | 'changed manifest'
const compatible = Array<Variant>(16).fill('compatible')

function inputs(p: Project, path: string, platform: string) {
  return {
    project: 'fixture', revision: p.revision, platform, arch: process.arch, deadlineMs: Date.now() + 30_000,
    toolchain: [p.manager, process.version, process.versions.modules].join('/'),
    recipeDigest: digest(JSON.stringify(['install', '--frozen-lockfile', ...flags])), envDigest: digest('CI=true;PNPM_MAX_WORKERS=1'),
    lockDigests: files.map(name => ({ name, digest: digest(readFileSync(join(path, name))) })),
  }
}

// Count waited-for children separately. process.cpuUsage alone misses Git, pnpm and the final checks.
function measure() {
  const ticks = process.platform === 'linux' ? Number(child('getconf', ['CLK_TCK'])) : 0
  const children = () => {
    if (!ticks) return 0
    const stat = readFileSync('/proc/self/stat', 'utf8')
    const fields = stat.slice(stat.lastIndexOf(') ') + 2).split(' ')
    return Number(fields[13]) + Number(fields[14])
  }
  const before = children(), cpu = process.cpuUsage(), start = performance.now()
  const elapsed = () => Math.round(performance.now() - start)
  return { elapsed, finish() {
    const { user, system } = process.cpuUsage(cpu)
    return { elapsedMs: elapsed(), selfCpuMs: Math.round((user + system) / 1000),
      childCpuMs: ticks ? (children() - before) * 1000 / ticks : null }
  } }
}

function copyInputs(p: Project, dest: string) {
  for (const name of files) copyFileSync(join(p.repo, name), join(dest, name))
}

const host = { approved: () => true, nowMs: Date.now }

async function publish(p: Project, root: string, install: (work: string) => Promise<void>) {
  const built = await prepareSeed(inputs(p, p.repo, process.platform), {
    ...host, read: () => null,
    build: (key, deadlineMs) => publishSeed({ root, key, deadlineMs }, {
      ...host, admit: () => ({ current: () => true, drained: () => true, release() {} }),
      async setup(work) {
        copyInputs(p, work)
        await install(work)
        return [dependency, 'node_modules/sample/package.json'].map(path => ({
          kind: 'file' as const, path, digest: digest(readFileSync(join(work, path))),
        }))
      },
    }),
  })
  if ('cold' in built) assert.fail('seed failed: ' + built.cold)
  return built
}

async function restore(input: ReturnType<typeof inputs>, checkout: string, root: string, manifestDigest: string) {
  const hit = await prepareSeed(input, {
    ...host,
    read: key => ({ manifest: readFileSync(join(root, key, 'manifest.json'), 'utf8'), manifestDigest }),
    build: () => ({ cold: 'busy' }),
  })
  if ('cold' in hit) return false
  const copy = restoreSeed({ root, key: hit.key, checkout, manifestDigest, deadlineMs: input.deadlineMs }, host)
  if ('cold' in copy) return false
  assert.deepEqual(copy.skipped, [])
  return true
}

// Compare without showing the content.
const holds = (file: string, text: string) => readFileSync(file, 'utf8') === text

function checkPrivate(outputs: string[]) {
  assert.equal(new Set(outputs).size, outputs.length)
  for (const path of outputs) {
    for (const name of [dependency, 'node_modules/sample/package.json', 'result']) {
      const file = join(path, name)
      assert.equal(realpathSync(file), file)
      assert.equal(statSync(file).nlink, 1)
    }
  }
  writeFileSync(join(outputs[0], dependency), 'edited')
  writeFileSync(join(outputs[0], 'result'), 'edited')
  for (const path of outputs.slice(1)) {
    assert.ok(holds(join(path, dependency), code), 'a private package copy changed')
    assert.ok(holds(join(path, 'result'), '42'), 'a private result changed')
  }
}

const slots = 2

// Tasks reject with guarded failures only, so their messages can be joined.
async function parallel<T>(items: T[], task: (item: T, index: number) => Promise<void>) {
  for (let i = 0; i < items.length; i += slots) {
    const batch = await Promise.allSettled(items.slice(i, i + slots).map((item, j) => task(item, i + j)))
    const failed = batch.flatMap(item => item.status === 'rejected' ? [item.reason] : [])
    if (failed.length > 1) assert.fail(failed.map(error => error.message).join('\n'))
    if (failed.length) throw failed[0]
  }
}

type Report = {
  name: string, status?: string, method?: string, requester?: string, code?: string,
  failures?: { prefix: string, error: { code: string } }[],
}

function events(stdout: string): Report[] {
  return stdout.split('\n').filter(Boolean).map(line => JSON.parse(line))
}

// Batch the command only. Every checkout must use its own frozen lock and report its own private package copy.
async function installNative(home: string, store: string, manager: string, env: NodeJS.ProcessEnv) {
  writeFileSync(join(home, 'package.json'), JSON.stringify({ packageManager: manager, private: true }))
  writeFileSync(join(home, 'pnpm-workspace.yaml'), [
    'packages: [worker-*]', 'sharedWorkspaceLockfile: false', 'workspaceConcurrency: ' + slots,
  ].join('\n'))
  const args = ['--filter', './worker-*', 'install', '--frozen-lockfile', '--config.bail=false',
    ...flags, '--store-dir', store, '--reporter=ndjson']
  try {
    const { stdout } = await run('pnpm', args, { cwd: home, env, timeout: 20_000 })
    return { log: events(stdout), rejected: [] }
  } catch (error) {
    const failure = error as { stdout?: string, code?: number }
    if (failure.code !== 1 || !failure.stdout) throw error
    const log = events(failure.stdout)
    const rejected = log.find(line => line.code === 'ERR_PNPM_RECURSIVE_FAIL')?.failures
    if (!rejected?.length) throw error
    return { log, rejected }
  }
}

// The last step that createManaged entered. A repeat of an unfinished start stays at reserve.
type Stage = 'reserve' | 'add' | 'register' | 'restore' | 'restored' | 'confirm'
type Entered = (stage: Stage, path: string) => void

function watch(path: string, records: Map<string, ManagedRecord>, restore: NonNullable<ManagedHost['restore']>, entered?: Entered) {
  let stage: Stage = 'reserve'
  const notes: string[] = []
  const enter = (next: Stage) => {
    stage = next
    entered?.(next, path)
  }
  // One host process. Synchronous visits serialize the fixture's in-memory ownership records.
  const host: ManagedHost = {
    exclusive(visit) {
      if (stage !== 'reserve') enter('confirm')
      return visit({ all: () => [...records.values()], save(item) {
        records.set(item.ownershipRef, item)
        if (stage === 'reserve') enter('add')
      } })
    },
    log(_, note) {
      notes.push(note)
      if (note.startsWith('created\n')) enter('register')
    },
    async restore(checkout, manifestDigest) {
      enter('restore')
      const restored = await restore(checkout, manifestDigest)
      enter('restored')
      return restored
    },
  }
  return { host, notes, stage: () => stage }
}

type Failure = {
  mode?: Mode, worker?: number, stage: Stage | 'fetch' | 'install' | 'check' | 'setup' | 'verify' | 'cleanup', result: string, save?: 'failed',
}

// Hosted logs are public. Print these fields only, never the error, its command or a path.
function stop(failure: Failure): never {
  assert.fail(JSON.stringify(failure))
}

function outcome(error: unknown) {
  const { killed, code, status } = error as { killed?: boolean, code?: unknown, status?: unknown }
  // A synchronous timeout has this code without killed. Too much output sets killed with another code.
  if (code === 'ETIMEDOUT' || (killed && typeof code !== 'string')) return 'timeout'
  const exit = typeof code === 'number' ? code : status
  return typeof exit === 'number' ? 'exit ' + exit : 'failed'
}

// Keep only the details of our own assertions, and only without the private folder.
// Any other error can carry a command, its output or file contents.
async function guard<T>(at: Omit<Failure, 'result'>, work: () => T | Promise<T>) {
  try {
    return await work()
  } catch (error) {
    if (error instanceof assert.AssertionError &&
        !inspect(error, { customInspect: false, depth: null, maxStringLength: null, maxArrayLength: null }).includes(folder)) throw error
    stop({ ...at, result: outcome(error) })
  }
}

// Compare workers without their paths. An unknown folder is 0. A repeated one stays visible.
function numbers(paths: string[], seen: (string | undefined)[]) {
  return seen.map(path => paths.indexOf(path ?? '') + 1).sort((a, b) => a - b)
}

type Options = { removeSeed?: boolean, prewarmed?: Project, entered?: Entered }

function compareStarts(t: TestContext, p: Project, mode: Mode, workers = compatible, options: Options = {}) {
  return guard({ mode, stage: 'verify' }, () => measureStarts(t, p, mode, workers, options))
}

async function measureStarts(t: TestContext, p: Project, mode: Mode, workers: Variant[],
  { removeSeed = false, prewarmed = p, entered }: Options) {
  const home = mkdtempSync(join(p.home, mode)), root = join(home, 'cache'), store = join(home, 'store')
  mkdirSync(root)
  // Start each mode with the same worktree registry. No preceding mode's registrations or package store.
  const repo = join(home, 'repo')
  child('git', ['clone', '-q', '--local', '--no-hardlinks', '--template=', p.repo, repo], { env: p.env, timeout: 10_000 })
  const counts = { fetches: 0, fetchedLocalPackages: 0, installs: 0, installProcesses: 0, builds: 0, restores: 0, passed: 0 }
  const failures: { worker: number, error: string }[] = []
  const clock = measure()
  const env = { ...p.env, NODE_COMPILE_CACHE: join(home, 'compile') }
  let firstPassMs: number | undefined
  const paths: string[] = []
  const worker = (path: string) => paths.indexOf(path) + 1 || undefined
  async function pnpm(cwd: string, cache: string, action: 'install' | 'fetch') {
    if (action === 'fetch') counts.fetches++
    else {
      counts.installProcesses++
      counts.installs++
    }
    const args = action === 'fetch' ? ['fetch'] : ['install', '--frozen-lockfile']
    const { stdout } = await run('pnpm', [...args, ...flags, '--store-dir', cache, '--reporter=ndjson'],
      { cwd, env, timeout: 20_000 }).catch(error => stop({ mode, worker: worker(cwd), stage: action, result: outcome(error) }))
    counts.fetchedLocalPackages += events(stdout).filter(line => line.status === 'fetched').length
  }
  if (mode === 'native') {
    const fetch = join(home, 'fetch')
    mkdirSync(fetch)
    copyInputs(p, fetch)
    await pnpm(fetch, store, 'fetch')
  }

  // The publisher turns every setup error into a cold result. Report the original failed command instead.
  let failedInstall: unknown
  const seed = mode === 'seeded' ? await publish(prewarmed, root, async work => {
    counts.builds++
    await pnpm(work, store, 'install').catch(error => {
      failedInstall = error
      throw error
    })
  }).catch(error => { throw failedInstall ?? error }) : undefined
  if (seed && removeSeed) rmSync(join(root, seed.key), { recursive: true })

  const records = new Map<string, ManagedRecord>()
  const outputs: string[] = []
  async function check(path: string) {
    await run(process.execPath, ['check.cjs'], { cwd: path, env: p.env, timeout: 5000 })
      .catch(error => stop({ mode, worker: worker(path), stage: 'check', result: outcome(error) }))
    assert.ok(holds(join(path, 'result'), '42'), 'the check gave another result')
    firstPassMs ??= clock.elapsed()
    counts.passed++
    outputs.push(path)
  }

  await parallel(workers, (variant, index) => guard({ mode, worker: index + 1, stage: 'verify' }, async () => {
    const attempt = 'worker-' + String(index + 1).padStart(2, '0'), path = join(home, attempt)
    paths[index] = path
    let restored = false
    const request = {
      mode: 'managed' as const, repo, revision: p.revision, path, attempt, seedDigest: seed?.manifestDigest,
    }
    const { host, notes, stage } = watch(path, records, async (checkout, manifestDigest) => {
      assert.ok(seed)
      assert.equal(manifestDigest, seed.manifestDigest)
      const local = variant === 'other host' ? join(home, 'other') : root
      if (local !== root) mkdirSync(local)
      const input = inputs(p, checkout, variant === 'different platform' ? 'other' : process.platform)
      restored = await restore(input, checkout, local, manifestDigest)
      if (restored) counts.restores++
      return restored
    }, entered)
    const result = await createManaged(request, host)
    if (typeof result === 'string') {
      const failure: Failure = { mode, worker: index + 1, stage: stage(), result }
      if (result === 'interrupted') {
        const file = join(home, attempt + '.json')
        p.kept.push(file)
        try {
          writeFileSync(file, JSON.stringify({ stage: failure.stage, request, records: [...records.values()], notes }), { flag: 'wx', mode: 0o600 })
        } catch { failure.save = 'failed' }
      }
      stop(failure)
    }
    assert.equal(result.head, p.revision)
    assert.equal(records.get(result.ownershipRef)?.path, path)
    assert.equal(restored, mode === 'seeded' && variant === 'compatible' && !removeSeed && prewarmed.revision === p.revision)
    if (!restored) {
      assert.equal(existsSync(join(path, 'node_modules')), false)
      if (variant === 'changed manifest') {
        const file = join(path, 'package.json')
        writeFileSync(file, readFileSync(file, 'utf8').replace('sample.tgz', 'changed.tgz'))
      }
      if (mode === 'native') return
      await pnpm(path, join(home, 'store-' + index), 'install')
    }
    await check(path)
  }))

  if (mode === 'native') {
    counts.installProcesses++
    const { log, rejected } = await installNative(home, store, p.manager, env)
      .catch(error => stop({ mode, stage: 'install', result: outcome(error) }))
    counts.fetchedLocalPackages += log.filter(line => line.status === 'fetched').length
    const copied = log.filter(line => line.status === 'imported' && line.method === 'copy').map(line => line.requester)
    const attempted = [...copied, ...rejected.map(row => row.prefix)]
    assert.deepEqual(numbers(paths, attempted), numbers(paths, paths))
    counts.installs = attempted.length
    for (const row of rejected) {
      assert.equal(existsSync(join(row.prefix, dependency)), false)
      const known = row.error.code === 'ERR_PNPM_OUTDATED_LOCKFILE'
      failures.push({ worker: paths.indexOf(row.prefix) + 1, error: known ? row.error.code : 'failed' })
    }
    await parallel(paths.filter(path => copied.includes(path)),
      path => guard({ mode, worker: worker(path), stage: 'verify' }, () => check(path)))
  }
  const unusedBuilds = counts.restores === 0 ? counts.builds : 0
  const report = { mode, revision: p.revision, workers: workers.length, ...counts, unusedBuilds, failures, complete: counts.passed === workers.length,
    firstPassMs, ...clock.finish() }
  checkPrivate(outputs)
  if (seed && !removeSeed) {
    assert.ok(holds(join(root, seed.key, 'files', dependency), code), 'the published seed changed')
    const changed = join(home, 'changed')
    mkdirSync(changed)
    copyInputs(p, changed)
    writeFileSync(join(changed, 'pnpm-lock.yaml'), '\n# lock changed\n', { flag: 'a' })
    assert.equal(await restore(inputs(p, changed, process.platform), changed, root, seed.manifestDigest), false)
    assert.equal(existsSync(join(changed, 'node_modules')), false)
  }
  t.diagnostic(JSON.stringify(report))
  return report
}

test('parallel workspace starts on one pinned checkout', async t => {
  const p = await guard({ stage: 'setup' }, () => fixture(t))
  const scenario = (name: string, work: (t: TestContext) => Promise<void>) =>
    t.test(name, t => guard({ stage: 'verify' }, () => work(t)))
  await scenario('compare sixteen private starts including all preparation and checks', async t => {
    const cold = await compareStarts(t, p, 'cold')
    const native = await compareStarts(t, p, 'native')
    const seeded = await compareStarts(t, p, 'seeded')
    for (const result of [cold, native, seeded]) {
      assert.equal(result.complete, true)
      assert.equal(result.passed, 16)
      assert.deepEqual(result.failures, [])
    }
    assert.deepEqual([cold.fetchedLocalPackages, cold.installs, cold.installProcesses], [16, 16, 16])
    assert.deepEqual([native.fetches, native.fetchedLocalPackages, native.installs, native.installProcesses], [1, 1, 16, 1])
    assert.deepEqual([seeded.builds, seeded.installs, seeded.restores], [1, 1, 16])
  })

  await scenario('a missing local generation or a different platform takes the measured cold path', async t => {
    const mixed = await compareStarts(t, p, 'seeded', ['compatible', 'other host', 'different platform'])
    assert.deepEqual([mixed.restores, mixed.installs, mixed.passed], [1, 3, 3])
    const miss = await compareStarts(t, p, 'seeded', ['compatible'], { removeSeed: true })
    assert.deepEqual([miss.builds, miss.restores, miss.installs, miss.passed], [1, 0, 2, 1])
  })

  await scenario('charge a superseded seed even when neither worker can reuse it', async t => {
    const repo = join(p.home, 'updated')
    child('git', ['clone', '-q', '--local', '--no-hardlinks', '--template=', p.repo, repo], { env: p.env })
    const git = (...args: string[]) => child('git', args, { cwd: repo, env: p.env }).trim()
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '\n# revised lock input\n', { flag: 'a' })
    git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qam', 'new lock')
    const current = { ...p, repo, revision: git('rev-parse', 'HEAD') }
    assert.notEqual(current.revision, p.revision)
    const pair = compatible.slice(0, 2)
    const native = await compareStarts(t, current, 'native', pair)
    const churn = await compareStarts(t, current, 'seeded', pair, { prewarmed: p })
    assert.deepEqual([native.passed, native.installs, native.unusedBuilds], [2, 2, 0])
    assert.deepEqual([churn.passed, churn.installs, churn.restores, churn.unusedBuilds], [2, 3, 0, 1])
    for (const sample of [native, churn]) assert.ok(sample.complete && sample.firstPassMs !== undefined)
  })

  await scenario('a stale manifest withholds the sixteen-worker comparison despite fifteen passes', async t => {
    const result = await compareStarts(t, p, 'native', [...compatible.slice(0, 15), 'changed manifest'])
    assert.deepEqual([result.fetches, result.fetchedLocalPackages, result.installs, result.installProcesses], [1, 1, 16, 1])
    assert.deepEqual([result.passed, result.complete], [15, false])
    assert.deepEqual(result.failures, [{ worker: 16, error: 'ERR_PNPM_OUTDATED_LOCKFILE' }])
  })

  const cause = Error('private detail')
  await scenario('a failed command reports its step and exit without the command or a path', async t => {
    const edit: Entered = (stage, path) => {
      if (stage === 'restored') writeFileSync(join(path, dependency), 'module.exports = 41')
    }
    await assert.rejects(compareStarts(t, p, 'seeded', ['compatible'], { entered: edit }),
      { message: '{"mode":"seeded","worker":1,"stage":"check","result":"exit 1"}' })
    await assert.rejects(compareStarts(t, p, 'cold', ['compatible', 'changed manifest']),
      { message: '{"mode":"cold","worker":2,"stage":"install","result":"exit 1"}' })
    const stale = join(p.home, 'stale')
    mkdirSync(stale)
    copyInputs(p, stale)
    const file = join(stale, 'package.json')
    writeFileSync(file, readFileSync(file, 'utf8').replace('sample.tgz', 'changed.tgz'))
    await assert.rejects(compareStarts(t, p, 'seeded', ['compatible'], { prewarmed: { ...p, repo: stale } }),
      { message: '{"mode":"seeded","stage":"install","result":"exit 1"}' })
    const slow = await run(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { timeout: 50 }).catch(outcome)
    assert.equal(slow, 'timeout')
    await assert.rejects(guard({ stage: 'setup' }, () => child(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { timeout: 50 })),
      { message: '{"stage":"setup","result":"timeout"}' })
    assert.equal(outcome(Object.assign(Error('spawn /private/path'), { code: 'ENOENT' })), 'failed')
  })

  await scenario('a failure that would show the private folder is reduced to safe fields', async () => {
    const path = join(p.home, 'worker-01'), at = { mode: 'native' as const, worker: 1, stage: 'verify' as const }
    const reduced = { message: '{"mode":"native","worker":1,"stage":"verify","result":"failed"}' }
    await assert.rejects(guard(at, () => readFileSync(path)), reduced)
    await assert.rejects(guard(at, () => assert.deepEqual([{ list: [path] }], [])), reduced)
    const nested = Object.assign(new assert.AssertionError({ message: 'refused' }), { a: { b: { c: { d: [path] } } } })
    await assert.rejects(guard(at, () => { throw nested }), reduced)
    await assert.rejects(guard(at, () => JSON.parse('private contents')), reduced)
    await assert.rejects(guard(at, () => child(process.execPath, ['-e', 'console.error("private output"); process.exit(3)'])),
      { message: reduced.message.replace('failed', 'exit 3') })
    const plain = new assert.AssertionError({ message: 'counts differ' })
    await assert.rejects(guard(at, () => { throw plain }), error => error === plain)
    assert.deepEqual(numbers(['a', 'b', 'c'], ['c', 'b', 'b', 'x', undefined]), [0, 0, 2, 2, 3])
  })

  await scenario('cleanup removes a finished comparison and keeps an interrupted one', async t => {
    const homes: string[] = []
    for (const interrupted of [false, true]) await t.test('interrupted ' + interrupted, t => {
      const { home, kept } = privateHome(t)
      assert.equal(statSync(home).mode & 0o777, 0o700)
      homes.push(home)
      if (interrupted) kept.push(home)
    })
    assert.deepEqual(homes.map(home => existsSync(home)), [false, true])
    const hooks: (() => Promise<void>)[] = []
    const context = { after: (hook: () => Promise<void>) => { hooks.push(hook) } } as unknown as TestContext
    const { home } = privateHome(context, home => { throw Error('refused ' + home) })
    await assert.rejects(hooks[0](), { message: '{"stage":"cleanup","result":"failed"}' })
    rmSync(home, { recursive: true })
    rmSync(homes[1], { recursive: true })
  })

  await scenario('a refused save still names the interruption and keeps the folder', async t => {
    const kept: string[] = []
    const refuse: Entered = (stage, path) => {
      if (stage !== 'register') return
      writeFileSync(path + '.json', 'occupied')
      throw cause
    }
    await assert.rejects(compareStarts(t, { ...p, kept }, 'seeded', ['compatible'], { entered: refuse }),
      { message: '{"mode":"seeded","worker":1,"stage":"register","result":"interrupted","save":"failed"}' })
    assert.equal(kept.length, 1)
    assert.ok(holds(kept[0], 'occupied'), 'the refused save changed the file')
  })

  await scenario('two interruptions in one batch both reach the report and their own records', async t => {
    const kept: string[] = [], stages = ['register', 'restore'] as const
    const both: Entered = (stage, path) => { if (stage === stages[Number(path.endsWith('worker-02'))]) throw cause }
    await assert.rejects(compareStarts(t, { ...p, kept }, 'seeded', compatible.slice(0, 2), { entered: both }), {
      message: stages.map((stage, i) => JSON.stringify({ mode: 'seeded', worker: i + 1, stage, result: 'interrupted' })).join('\n'),
    })
    assert.deepEqual(kept.sort().map(file => JSON.parse(readFileSync(file, 'utf8')).stage), stages)
  })

  const interruptions: { stage: Stage, worker?: Variant, fault: Entered }[] = [
    // Git itself refuses a folder that appears after the reservation.
    { stage: 'add', fault(stage, path) {
      if (stage !== 'add') return
      mkdirSync(path)
      writeFileSync(join(path, 'other'), '')
    } },
    { stage: 'register', fault(stage) { if (stage === 'register') throw cause } },
    { stage: 'restore', fault(stage) { if (stage === 'restore') throw cause } },
    { stage: 'restored', worker: 'different platform', fault(stage, path) {
      if (stage === 'restored') writeFileSync(join(path, 'left over'), '')
    } },
    { stage: 'confirm', fault(stage, path) {
      if (stage === 'restore') writeFileSync(join(path, 'check.cjs'), 'changed')
    } },
  ]
  for (const { stage, worker = 'compatible', fault } of interruptions) {
    await scenario('name an interruption at ' + stage + ' and keep its checkout without a second start', async t => {
      const kept: string[] = []
      await assert.rejects(compareStarts(t, { ...p, kept }, 'seeded', [worker], { entered: fault }),
        { name: 'AssertionError', message: JSON.stringify({ mode: 'seeded', worker: 1, stage, result: 'interrupted' }) })
      const [file, ...others] = kept
      assert.deepEqual(others, [])
      assert.equal(statSync(file).mode & 0o777, 0o600)
      const { stage: last, request, records, notes } = JSON.parse(readFileSync(file, 'utf8'))
      assert.equal(last, stage)
      assert.equal(records.length, 1)
      assert.equal(records[0].path, request.path)
      assert.equal(records[0].made, undefined)
      assert.ok(notes.at(-1).startsWith('interrupted\n'))
      const list = () => child('git', ['worktree', 'list', '--porcelain'], { cwd: request.repo, env: p.env })
      const before = list(), { ino } = statSync(request.path)
      const saved = new Map<string, ManagedRecord>([[records[0].ownershipRef, records[0]]])
      const repeat = watch(request.path, saved, async () => assert.fail('no second start'))
      assert.equal(await createManaged(request, repeat.host), 'interrupted')
      assert.equal(repeat.stage(), 'reserve')
      assert.deepEqual([...saved.values()], records)
      assert.equal(list(), before)
      assert.equal(statSync(request.path).ino, ino)
    })
  }
})
