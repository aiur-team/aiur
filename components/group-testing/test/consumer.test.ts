import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, sep } from 'node:path'
import test, { type TestContext } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { assess, type CaseId, type Observation } from '../src/assess.ts'

// Each run is an ES module that prints one JSON value. An operation that lacks a
// service prints { unavailable: name } instead of throwing.
type Probe = { operation: string, run: string, expect: unknown }
type Manager = 'npm' | 'pnpm' | 'yarn'
type Input = {
  manager: Manager
  source: string
  services?: Record<string, string>
  withhold?: readonly string[]
  probes: readonly Probe[]
  path?: string
}

const targets = 'declared targets'
const managers = {
  npm: { args: ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], lock: 'package-lock.json' },
  pnpm: { args: ['add', '--offline', '--ignore-scripts'], lock: 'pnpm-lock.yaml' },
  yarn: { args: ['add', '--offline', '--ignore-scripts', '--non-interactive'], lock: 'yarn.lock' },
}

function find(name: string, path: string) {
  const file = path.split(delimiter).filter(Boolean).map(dir => join(dir, name)).find(existsSync)
  return file && realpathSync(file)
}

function leaves(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  return value && typeof value === 'object' ? Object.values(value).flatMap(leaves) : []
}

// Pack the source, install only that tarball and the offered services in an empty
// project, then run every probe there. Nothing reaches a registry or this checkout.
export function verifyCleanConsumer({ manager, source, services = {}, withhold = [], probes, path = process.env.PATH ?? '' }: Input) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'aiur-consumer-')))
  try {
    const project = join(root, 'project'), bin = join(root, 'bin')
    for (const dir of [project, bin, join(root, 'home')]) mkdirSync(dir)
    // PATH holds Node and what a manager's shell wrapper needs. Cargo and global tools are absent.
    symlinkSync(process.execPath, join(bin, 'node'))
    for (const name of ['sh', 'bash', 'readlink', 'dirname', 'basename', 'uname', 'sed']) {
      const file = find(name, process.env.PATH ?? '')
      if (file) symlinkSync(file, join(bin, name))
    }
    const env = { PATH: bin, HOME: join(root, 'home'), COREPACK_ENABLE_NETWORK: '0',
      npm_config_cache: join(root, 'cache'), npm_config_update_notifier: 'false' }
    const exec = (file: string, args: string[], cwd: string) =>
      spawnSync(file, args, { cwd, env, encoding: 'utf8', timeout: 60_000 })
    function pack(from: string, name: string) {
      const out = join(root, name)
      mkdirSync(out)
      const npm = find('npm', process.env.PATH ?? '')
      assert.ok(npm, 'npm is needed to build the pack')
      const made = exec(npm, ['pack', '--ignore-scripts', '--pack-destination', out], from)
      assert.equal(made.status, 0, made.stderr)
      cpSync(join(out, readdirSync(out)[0]), join(project, name + '.tgz'))
      return './' + name + '.tgz'
    }

    const tarballs = [pack(source, 'subject')]
    const digest = 'sha512-' + createHash('sha512').update(readFileSync(join(project, 'subject.tgz'))).digest('base64')
    const platform = process.platform + '-' + process.arch
    const id = (operation: string): CaseId => ({ operation, environment: platform + '/' + manager, kind: 'fixture' })
    const required = [targets, ...probes.map(p => p.operation)].map(id)
    const observations: Observation[] = [], unavailable: string[] = []
    function finish(version?: string, lock?: string) {
      const report = assess({ digest, required, observations })
      if (typeof report === 'string') throw Error(report)
      const names = (ids: CaseId[]) => ids.map(x => x.operation)
      return { manager, version, platform, digest, lock, unavailable, observations,
        passed: names(report.passed), failed: names(report.failed), unverified: names(report.unverified) }
    }
    function observe(operation: string, result: Observation['result'], evidence: string) {
      observations.push({ observationId: operation, id: id(operation), digest, producer: 'verifyCleanConsumer', attempt: '1', result, evidence })
    }

    // A missing or unusable manager is absent evidence, never a failure of the pack.
    const tool = find(manager, path)
    const version = tool && exec(tool, ['--version'], project)
    if (!tool || !version || version.status !== 0) return finish()
    const release = version.stdout.trim()
    if (manager === 'yarn' && !release.startsWith('1.')) return finish(release)

    const offered = Object.keys(services).filter(name => !withhold.includes(name))
    offered.forEach((name, i) => tarballs.push(pack(services[name], 'service' + i)))
    writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }))
    const files = manager === 'yarn' ? tarballs.map(file => 'file:' + file) : tarballs
    const installed = exec(tool, [...managers[manager].args, ...files], project)
    if (installed.status !== 0) {
      for (const { operation } of required) observe(operation, 'fail', 'install: ' + (installed.stderr || installed.stdout).trim())
      return finish(release)
    }
    const lock = createHash('sha256').update(readFileSync(join(project, managers[manager].lock))).digest('hex')

    const { name } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
    const home = realpathSync(join(project, 'node_modules', name))
    assert.ok(home.startsWith(project + sep), 'The package resolved outside the clean project.')
    // JavaScript imports succeed even when a declared types target is missing.
    const manifest = JSON.parse(readFileSync(join(home, 'package.json'), 'utf8'))
    const missing = leaves(['exports', 'types', 'typings', 'bin'].map(field => manifest[field]))
      .filter(target => !globSync(target.replace('*', '**'), { cwd: home }).length)
    observe(targets, missing.length ? 'fail' : 'pass', missing.length ? 'missing ' + missing.join(', ') : 'all present')

    for (const { operation, run, expect } of probes) {
      const ran = exec(process.execPath, ['--input-type=module', '--eval', run], project)
      let output: any
      try { output = JSON.parse(ran.stdout) } catch {}
      const evidence = (ran.stdout + ran.stderr).trim() || 'no output'
      // Unavailable counts only for a service this run actually withheld.
      if (ran.status === 0 && withhold.includes(output?.unavailable)) {
        unavailable.push(operation)
        observe(operation, 'skipped', evidence)
      } else observe(operation, ran.status === 0 && isDeepStrictEqual(output, expect) ? 'pass' : 'fail', evidence)
    }
    return finish(release, lock)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const voice = '@fixture/voice', store = '@fixture/store', skill = '# Status\n'
const index = `
import { findPackageJSON } from 'node:module'
async function load(name) {
  // Check installation first. A missing legacy main file also fails resolution.
  try { findPackageJSON(name, import.meta.url) } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND') return
    throw error
  }
  // Resolve and evaluate an installed peer outside the missing-package handler.
  return import(name)
}
export async function status() {
  return { status: 'ready' }
}
export async function speak() {
  return (await load('${voice}'))?.default ?? { unavailable: '${voice}' }
}
export async function publish() {
  return (await load('${store}'))?.default ?? { unavailable: '${store}' }
}
`
const call = (name: string, peer?: string) => `
  import assert from 'node:assert/strict'
  import { ${name} } from '@fixture/tool'
  const result = await ${name}()
  assert.deepEqual(globalThis.loaded ?? [], result.unavailable ? [] : ${JSON.stringify(peer ? [peer] : [])}, 'peer evaluation')
  console.log(JSON.stringify(result))`
const probes: Probe[] = [
  { operation: 'status', run: call('status'), expect: { status: 'ready' } },
  { operation: 'speak', run: call('speak', voice), expect: { spoken: true } },
  { operation: 'publish', run: call('publish', store), expect: { receipt: 'R' } },
  { operation: 'skill', expect: skill, run: `import { readFileSync } from 'node:fs'
    console.log(JSON.stringify(readFileSync(new URL(import.meta.resolve('@fixture/tool/skills/status/SKILL.md')), 'utf8')))` },
]
const all = [targets, 'status', 'speak', 'publish', 'skill']

// A disposable package with one optional and one required service. Both are
// optional peers, so a manager never fetches them for a caller that needs neither.
function fixture(t: TestContext, { types = './index.d.ts', code = index, extra = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'aiur-source-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function put(file: string, text: string | object) {
    mkdirSync(join(root, file, '..'), { recursive: true })
    writeFileSync(join(root, file), typeof text === 'string' ? text : JSON.stringify(text))
  }
  const peers = { [voice]: '1.0.0', [store]: '1.0.0' }
  put('tool/package.json', { name: '@fixture/tool', version: '1.0.0', type: 'module', files: ['index.js', 'index.d.ts', 'skills'],
    exports: { '.': { types, default: './index.js' }, './skills/*': './skills/*' },
    peerDependencies: peers, peerDependenciesMeta: { [voice]: { optional: true }, [store]: { optional: true } }, ...extra })
  put('tool/index.js', code)
  put('tool/index.d.ts', 'export function status(): Promise<{ status: string }>\n')
  put('tool/skills/status/SKILL.md', skill)
  put('shared/flag.js', 'export default true\n')
  for (const [name, result] of [[voice, { spoken: true }], [store, { receipt: 'R' }]] as const) {
    put(name + '/package.json', { name, version: '1.0.0', type: 'module', exports: './index.js' })
    put(name + '/index.js', `(globalThis.loaded ??= []).push('${name}'); export default ${JSON.stringify(result)}`)
  }
  return { source: join(root, 'tool'), services: { [voice]: join(root, voice), [store]: join(root, store) }, probes }
}

for (const manager of ['npm', 'pnpm', 'yarn'] as const) {
  test(manager + ' installs the exact pack and loses only what a withheld service provides', t => {
    const input = { ...fixture(t), manager }
    const full = verifyCleanConsumer(input)
    if (!full.lock && !full.failed.length) {
      assert.deepEqual(full.unverified, all)
      return t.skip(manager + ' is not usable here and stays unverified')
    }
    t.diagnostic([full.platform, manager, full.version, full.digest, 'lock ' + full.lock].join(' '))
    assert.deepEqual(full.passed, all, JSON.stringify(full.observations))

    const quiet = verifyCleanConsumer({ ...input, withhold: [voice] })
    assert.equal(quiet.digest, full.digest)
    assert.deepEqual(quiet.unavailable, ['speak'])
    assert.deepEqual(quiet.passed, all.filter(name => name !== 'speak'))

    const offline = verifyCleanConsumer({ ...input, withhold: [store] })
    assert.deepEqual(offline.unavailable, ['publish'])
    assert.deepEqual(offline.unverified, ['publish'])
    assert.deepEqual(offline.failed, [])
  })
}

test('a bare npm install checks actual files separately from the lock and status', t => {
  const input = fixture(t)
  const pkg = 'node_modules/@fixture/tool'
  const files: Probe = {
    operation: 'installed files',
    run: `import { readdirSync, readFileSync } from 'node:fs'
      import { join, relative, sep } from 'node:path'
      const locked = Object.keys(JSON.parse(readFileSync('package-lock.json', 'utf8')).packages).filter(Boolean).sort()
      const installed = readdirSync('node_modules', {recursive: true, withFileTypes: true})
        .filter(file => !file.isDirectory())
        .map(file => relative('.', join(file.parentPath, file.name)).split(sep).join('/'))
        .filter(file => file !== 'node_modules/.package-lock.json').sort()
      console.log(JSON.stringify({ locked, installed }))`,
    expect: { locked: [pkg], installed: ['index.d.ts', 'index.js', 'package.json', 'skills/status/SKILL.md'].map(f => pkg + '/' + f) },
  }
  const bare = () => verifyCleanConsumer({ ...input, manager: 'npm', withhold: [voice, store], probes: [...probes, files] })
  const clean = bare()
  assert.deepEqual(clean.passed, [targets, 'status', 'skill', files.operation])
  assert.deepEqual(clean.unavailable, ['speak', 'publish'])
  writeFileSync(join(input.source, 'skills', 'unused.raw'), 'unselected')
  const extra = bare()
  assert.deepEqual(extra.failed, [files.operation])
  assert.ok(extra.passed.includes('status'))
})

test('loading an unselected peer fails even when status returns the right value', t => {
  const code = index.replace('return { status:', "await load('" + voice + "'); return { status:")
  const result = verifyCleanConsumer({ ...fixture(t, { code }), manager: 'npm' })
  assert.deepEqual(result.failed, ['status'])
  assert.match(result.observations.find(row => row.id.operation === 'status')!.evidence, /peer evaluation/)
})

test('a broken import inside a selected peer stays a load failure', t => {
  const input = fixture(t)
  writeFileSync(join(input.services[voice], 'index.js'), "import './broken.js'")
  const result = verifyCleanConsumer({ ...input, manager: 'npm' })
  assert.deepEqual(result.failed, ['speak'])
  assert.match(result.observations.find(row => row.id.operation === 'speak')!.evidence, /broken\.js/)
  assert.ok(result.passed.includes('status'))
})

test('an installed peer with a broken legacy main entry is not missing', t => {
  const input = fixture(t)
  writeFileSync(join(input.services[voice], 'package.json'),
    JSON.stringify({ name: voice, version: '1.0.0', main: './gone.js', files: ['package.json'] }))
  const result = verifyCleanConsumer({ ...input, manager: 'npm' })
  assert.deepEqual(result.failed, ['speak'])
  const failure = result.observations.find(row => row.id.operation === 'speak')!.evidence
  assert.match(failure, /ERR_MODULE_NOT_FOUND/)
  assert.ok(result.passed.includes('status'))
})

test('a missing manager leaves every case unverified', t => {
  const result = verifyCleanConsumer({ ...fixture(t), manager: 'pnpm', path: '' })
  assert.deepEqual([result.passed, result.failed, result.unverified], [[], [], all])
  assert.equal(result.version, undefined)
})

test('a workspace import works in the checkout and fails after installation', t => {
  const input = fixture(t, { code: "import '../shared/flag.js'\n" + index })
  const local = spawnSync(process.execPath, ['--input-type=module', '--eval', call('status')], { cwd: input.source, encoding: 'utf8' })
  assert.deepEqual(JSON.parse(local.stdout), { status: 'ready' })
  const result = verifyCleanConsumer({ ...input, manager: 'npm' })
  assert.deepEqual(result.failed, ['status', 'speak', 'publish'])
  assert.deepEqual(result.passed, [targets, 'skill'])
})

test('an operation cannot excuse itself with a service that is installed', t => {
  const input = fixture(t, { code: index.replaceAll("load('" + store, "load('@fixture/typo") })
  const result = verifyCleanConsumer({ ...input, manager: 'npm', withhold: [voice] })
  assert.deepEqual(result.failed, ['publish'])
  assert.deepEqual(result.unavailable, ['speak'])
})

test('a missing declaration target fails its own pack while the JavaScript import passes', t => {
  const good = verifyCleanConsumer({ ...fixture(t), manager: 'npm' })
  const bad = verifyCleanConsumer({ ...fixture(t, { types: './dist/missing.d.ts' }), manager: 'npm' })
  assert.deepEqual(good.passed, all)
  assert.deepEqual(bad.failed, [targets])
  assert.equal(bad.observations[0].evidence, 'missing ./dist/missing.d.ts')
  assert.notEqual(bad.digest, good.digest)
  assert.ok(bad.observations.every(row => row.digest === bad.digest))
  // Top-level types and commands are declared targets too.
  const outside = verifyCleanConsumer({ ...fixture(t, { extra: { types: './old.d.ts', bin: { tool: './cli.js' } } }), manager: 'npm' })
  assert.deepEqual(outside.failed, [targets])
  assert.equal(outside.observations[0].evidence, 'missing ./old.d.ts, ./cli.js')
})
