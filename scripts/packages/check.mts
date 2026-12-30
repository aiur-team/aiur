import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ts } from '../api-docs/inspect.mts'
import { check, options } from './compile.mts'
import { caseImports, handoffName, localPeers, requireCase, scenarios } from './index.mts'
import { checkConsumers } from './installs.mts'
import { alternate, consumerRoot, installAsync } from './isolated.mts'
import { pack } from './pack.mts'
import { consumerInstalls, consumerPrograms, consumerTypes, type Consumer } from './consumer-types.mts'

type Bundle = ReturnType<typeof pack>[number]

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

function paired(cwd: string) {
  use(cwd, scenarios.evaluator)
  const peer = join(cwd, 'node_modules/@aiur/group-testing/dist/assess.js')
  const backup = join(cwd, 'kept.js')
  renameSync(peer, backup)
  try { use(cwd, scenarios.damaged) } finally { renameSync(backup, peer) }
}

const names = process.argv.slice(2)
const work = consumerRoot()
try {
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

  type ConsumerCase = { bundles: Bundle[], check: (cwd: string) => void }
  const entries: ConsumerCase[] = [], transfers: ConsumerCase[] = []
  const run = (cases: ConsumerCase[]) => checkConsumers(cases,
    ({ bundles }) => installAsync(work, bundles), ({ check }, cwd) => check(cwd))

  for (const pkg of packages) {
    const { slug, manifest } = pkg.owner
    if (!names.includes('--all') && !names.includes(slug)) continue
    const direct = closure(pkg)
    const peers = Object.keys(localPeers(manifest))
    const pairedSet = closure(pkg, peers)
    const hasPeers = peers.length > 0
    const { alone: independent, integrations } = consumerInstalls(manifest)
    let cold: string | undefined
    if (hasPeers) {
      entries.push({ bundles: direct, check(cwd) {
        cold = cwd
        consume(cwd, pkg, independent)
      } })
      for (const { peers: needed, entries: imports } of integrations) {
        if (needed.length < peers.length)
          entries.push({ bundles: closure(pkg, needed), check: cwd => consume(cwd, pkg, imports) })
      }
    }
    entries.push({ bundles: hasPeers ? pairedSet : direct, check(cwd) {
      assert(cold || !hasPeers, 'Missing independent install for ' + slug)
      if (cold && slug === 'verify') use(cold, scenarios.reader)
      if (cold && slug === 'group-runner') use(cold, scenarios.runner)
      const keys = Object.keys(manifest.exports).filter(key => typeof manifest.exports[key] !== 'string')
      consume(cwd, pkg, keys)
      if (slug === 'run-snapshots') {
        for (const manager of ['pnpm', 'yarn'] as const)
          consume(alternate(work, manager, cwd, direct), pkg, keys)
      }
      if (slug === 'verify') {
        paired(cwd)
        for (const manager of ['pnpm','yarn'] as const) {
          const alone = alternate(work, manager, cold ?? cwd, direct)
          use(alone, scenarios.reader)
          consume(alone, pkg, independent)
          const pair = alternate(work, manager, cwd, pairedSet)
          paired(pair)
          consume(pair, pkg, keys)
        }
      }
      console.log('installed', slug, keys.length, 'entries', pkg.size, 'bytes', pkg.integrity)
    } })
  }
  await run(entries)
  const slugs = new Set(packages.map(pkg => pkg.owner.slug))
  const dir = join(import.meta.dirname, 'cases')
  const files = readdirSync(dir).sort()
  const handoffs = files.flatMap(file => handoffName(file) ?? [])
  for (const name of scenarios.handoff) assert(handoffs.includes(name), 'Missing installed case ' + name)
  for (const name of handoffs) {
    const file = name + '.test.mjs'
    const imports = caseImports(file, readFileSync(join(dir, file), 'utf8'))
    if (!imports.every(id => slugs.has(id.split('/')[1]))) continue
    const bundles = new Set(imports.flatMap(id => {
      const [, slug, entry] = id.split('/')
      const pkg = get(slug)
      return closure(pkg, pkg.owner.manifest.aiurPeers?.['./' + entry])
    }))
    transfers.push({ bundles: [...bundles], check(cwd) {
      use(cwd, [name])
      console.log('handoff passed', file, [...bundles].map(pkg => pkg.owner.slug).sort().join(' '))
    } })
  }
  await run(transfers)
  for (const file of files) {
    requireCase(file, readFileSync(join(dir, file), 'utf8'), slugs, exercised, names.includes('--all'))
  }
  for (const files of consumerPrograms(node)) check(ts.createProgram(files, { ...options(), lib: ['lib.es2024.d.ts'], noEmit: true }))
  for (const files of consumerPrograms(standard)) check(ts.createProgram(files, { ...options(false), lib: ['lib.es2024.d.ts'], noEmit: true }))
  for (const files of consumerPrograms(browser)) check(ts.createProgram(files, { ...options(false), noEmit: true }))
  console.log('package checks passed', (names.includes('--all') ? packages.length : names.length), 'packages', node.length + browser.length + standard.length, 'typed consumers')
} finally {
  rmSync(work, { recursive: true, force: true })
}
