import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { dirname, join, sep } from 'node:path'
import { ts } from '../api-docs/inspect.mts'
import { check, options } from './compile.mts'
import { casePackages, localPeers, requireCase, scenarios } from './index.mts'
import { npm, pack } from './pack.mts'
import { consumerInstalls, consumerPrograms, consumerTypes, type Consumer } from './consumer-types.mts'

type Bundle = ReturnType<typeof pack>[number]

function installedFiles(cwd: string, bundles: Bundle[], reference?: string) {
  const modules = join(cwd, 'node_modules')
  assert.deepEqual(readdirSync(join(modules, '@aiur')).sort(), bundles.map(b => b.owner.slug).sort())
  for (const { owner, contents } of bundles) {
    const dir = realpathSync(join(modules, owner.manifest.name))
    assert(dir.startsWith(modules + sep))
    const files = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter(e => !e.isDirectory()).map(e => {
        assert(e.isFile())
        const file = join(e.parentPath, e.name)
        const name = file.slice(dir.length + 1)
        if (reference) {
          const other = join(reference, 'node_modules', owner.manifest.name, name)
          assert(readFileSync(file).equals(readFileSync(other)), 'Changed bytes ' + name)
        }
        return name
      })
    assert.deepEqual(files.sort(), contents)
  }
}

function install(dir: string, bundles: Bundle[]) {
  const cwd = mkdtempSync(join(dir, 'consumer-'))
  writeFileSync(join(cwd, 'package.json'), '{"private":true,"type":"module"}')
  npm(cwd, cwd, ['install', '--save-exact', ...bundles.map(b => b.file)])
  const lock = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8')).packages
  const wanted = bundles.map(b => 'node_modules/' + b.owner.manifest.name)
  assert.deepEqual(Object.keys(lock).sort(), ['', ...wanted].sort())
  for (const [index, key] of wanted.entries()) assert.equal(lock[key].integrity, bundles[index].integrity)
  installedFiles(cwd, bundles)
  return cwd
}

const exercised = new Set<string>()
function use(cwd: string, cases: readonly string[]) {
  if (!cases.length) return
  const files = cases.map(name => name + '.test.mjs')
  const names = files.map(file => {
    const test = join(import.meta.dirname, 'cases', file)
    const match = readFileSync(test, 'utf8').match(/^test\('([^']+)',/m)
    assert(match, 'Missing named test in ' + file)
    copyFileSync(test, join(cwd, file))
    return match[1]
  })
  const result = execFileSync(process.execPath, ['--test','--test-reporter=tap', ...files], {
    cwd, env: { HOME: cwd, TMPDIR: cwd }, encoding: 'utf8', timeout: 30_000,
  })
  assert(result.split('\n').includes('# pass ' + cases.length), result)
  const passed = result.split('\n').flatMap(line => line.match(/^ok \d+ - (.+)$/)?.slice(1) ?? [])
  assert.deepEqual(passed.sort(), names.sort())
  assert.match(result, /^# skipped 0$/m)
  assert.match(result, /^# todo 0$/m)
  for (const file of files) exercised.add(file)
}

function probe(cwd: string, pkg: Bundle, keys: string[], entryName: string) {
  const files = keys.map(key => pkg.owner.manifest.name + key.slice(1))
  const entry = join(cwd, entryName)
  const sample = files.map((name, i) => 'import * as api' + i + ' from ' + JSON.stringify(name))
  if (files.includes('@aiur/group-runner/session')) sample.push(
    "import { openSession } from '@aiur/group-runner/session'",
    "// @ts-expect-error Only the runner may retire a session.",
    "import { retireSession } from '@aiur/group-runner/session'",
  )
  if (files.includes('@aiur/verify/evidence')) sample.push("import { inspect } from '@aiur/verify/evidence'")
  if (files.includes('@aiur/verify/page')) sample.push("import { readProofs } from '@aiur/verify/page'")
  writeFileSync(entry, sample.join('\n'))
  execFileSync(process.execPath, ['--input-type=module', '-e',
    'for(const id of process.argv.slice(1)) await import(id)', ...files], {
    cwd, env: { HOME: cwd, TMPDIR: cwd }, timeout: 30_000,
  })
  return { entry, packages: readdirSync(join(cwd, 'node_modules', '@aiur')) }
}

function alternate(work: string, manager: 'pnpm' | 'yarn', reference: string, bundles: Bundle[]) {
  const cwd = mkdtempSync(join(work, manager + '-'))
  writeFileSync(join(cwd, 'package.json'), '{"name":"viewer","private":true,"type":"module"}')
  const tarballs = bundles.map(({ file, owner, integrity }) => {
    const target = './' + owner.slug + '.tgz'
    copyFileSync(file, join(cwd, target))
    const bytes = readFileSync(join(cwd, target))
    assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), integrity)
    return 'file:' + target
  })
  const compiler = process.env.AIUR_TYPESCRIPT
  assert(compiler, 'Use the isolated CI tools')
  const yarn = manager === 'yarn'
  const cli = join(dirname(compiler), '../..', yarn ? 'yarn/bin/yarn.js' : 'pnpm/bin/pnpm.mjs')
  const opts = yarn ? ['--non-interactive', '--no-default-rc'] : ['--ignore-pnpmfile', '--ignore-workspace']
  execFileSync(process.execPath, [cli, 'add', '--offline', '--ignore-scripts', ...opts, ...tarballs], {
    cwd, env: { HOME: cwd, TMPDIR: cwd, PATH: dirname(process.execPath), COREPACK_ENABLE_NETWORK: '0',
      YARN_IGNORE_PATH: '1', npm_config_offline: 'true', npm_config_update_notifier: 'false',
      npm_config_userconfig: join(cwd, 'u'), npm_config_globalconfig: join(cwd, 'g') },
    stdio: 'pipe', timeout: 60_000,
  })
  installedFiles(cwd, bundles, reference)
  const lock = readFileSync(join(cwd, yarn ? 'yarn.lock' : 'pnpm-lock.yaml'))
  console.log('consumer', manager, bundles.map(b => b.owner.slug), 'lock', createHash('sha256').update(lock).digest('hex'))
  return cwd
}

function paired(cwd: string) {
  use(cwd, scenarios.evaluator)
  const peer = join(cwd, 'node_modules/@aiur/group-testing/dist/assess.js')
  const backup = join(cwd, 'kept.js')
  renameSync(peer, backup)
  try { use(cwd, scenarios.damaged) } finally { renameSync(backup, peer) }
}

const names = process.argv.slice(2)
const work = mkdtempSync(join(realpathSync(tmpdir()), 'aiur-consumer-'))
try {
  for (let dir = dirname(work); ; dir = dirname(dir)) {
    for (const name of ['node_modules','package.json','.npmrc','.yarnrc','pnpm-workspace.yaml'])
      assert(!existsSync(join(dir, name)), 'Use an isolated temp directory')
    if (dir === dirname(dir)) break
  }
  const folder = join(work, 'packs')
  mkdirSync(folder)
  const packages = pack(folder, names, true)
  function get(name: string) {
    const found = packages.find(p => p.owner.slug === name)
    assert(found, 'Missing fixture package ' + name)
    return found
  }
  function closure(pkg: Bundle, peers: string[] = []) {
    const required = new Set([pkg, ...peers.map(id => get(id.slice(6)))])
    for (const { owner: { manifest } } of required) {
      for (const id of Object.keys(manifest.dependencies ?? {})) required.add(get(id.slice(6)))
    }
    return [...required]
  }
  const node: Consumer[] = [], browser: Consumer[] = [], standard: Consumer[] = []
  function consume(cwd: string, pkg: Bundle, keys: string[]) {
    for (const [platform, entries] of consumerTypes(pkg.owner.manifest, keys)) {
      const sample = probe(cwd, pkg, entries, 'sample-' + platform + '.mts')
      if (platform === 'standard') standard.push(sample)
      if (platform === 'node' || platform === 'web+node') node.push(sample)
      if (platform === 'web' || platform === 'web+node') browser.push(sample)
    }
  }

  for (const pkg of packages) {
    const { slug, manifest } = pkg.owner
    if (!names.includes('--all') && !names.includes(slug)) continue
    const direct = closure(pkg)
    const peers = Object.keys(localPeers(manifest))
    const pairedSet = closure(pkg, peers)
    const hasPeers = peers.length > 0
    const { alone: independent, integrations } = consumerInstalls(manifest)
    const cold = install(work, direct)
    if (hasPeers) {
      consume(cold, pkg, independent)
      for (const { peers: needed, entries } of integrations) {
        if (needed.length < peers.length) consume(install(work, closure(pkg, needed)), pkg, entries)
      }
      if (slug === 'verify') use(cold, scenarios.reader)
      if (slug === 'group-runner') use(cold, scenarios.runner)
    }
    const cwd = hasPeers ? install(work, pairedSet) : cold
    const keys = Object.keys(manifest.exports).filter(key => typeof manifest.exports[key] !== 'string')
    consume(cwd, pkg, keys)
    if (slug === 'verify') {
      paired(cwd)
      for (const manager of ['pnpm','yarn'] as const) {
        const alone = alternate(work, manager, cold, direct)
        use(alone, scenarios.reader)
        consume(alone, pkg, independent)
        const pair = alternate(work, manager, cwd, pairedSet)
        paired(pair)
        consume(pair, pkg, keys)
      }
    }
    console.log('installed', slug, keys.length, 'entries', pkg.size, 'bytes', pkg.integrity)
  }
  const slugs = new Set(packages.map(pkg => pkg.owner.slug))
  const dir = join(import.meta.dirname, 'cases')
  for (const name of scenarios.handoff) {
    const file = name + '.test.mjs'
    const needed = casePackages(file, readFileSync(join(dir, file), 'utf8'))
    if (!needed.every(slug => slugs.has(slug))) continue
    const bundles = new Set(needed.flatMap(slug => closure(get(slug))))
    use(install(work, [...bundles]), [name])
  }
  for (const file of readdirSync(dir)) {
    requireCase(file, readFileSync(join(dir, file), 'utf8'), slugs, exercised, names.includes('--all'))
  }
  for (const files of consumerPrograms(node)) check(ts.createProgram(files, { ...options(), lib: ['lib.es2024.d.ts'], noEmit: true }))
  for (const files of consumerPrograms(standard)) check(ts.createProgram(files, { ...options(false), lib: ['lib.es2024.d.ts'], noEmit: true }))
  for (const files of consumerPrograms(browser)) check(ts.createProgram(files, { ...options(false), noEmit: true }))
  console.log('package checks passed', (names.includes('--all') ? packages.length : names.length), 'packages', node.length + browser.length + standard.length, 'typed consumers')
} finally {
  rmSync(work, { recursive: true, force: true })
}
