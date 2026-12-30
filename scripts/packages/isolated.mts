import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { findPackageJSON } from 'node:module'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { dirname, join, sep } from 'node:path'
import { npm, npmAsync, type pack } from './pack.mts'

type Bundle = ReturnType<typeof pack>[number]

/** Create a disposable project outside all ancestor workspaces and package configuration. */
export function consumerRoot(parent = tmpdir()) {
  const root = realpathSync(parent)
  for (let dir = root; ; dir = dirname(dir)) {
    for (const name of ['node_modules','package.json','.npmrc','.yarnrc','pnpm-workspace.yaml'])
      assert(!existsSync(join(dir, name)), 'Use an isolated temp directory')
    if (dir === dirname(dir)) break
  }
  return mkdtempSync(join(root, 'aiur-consumer-'))
}

function installedFiles(cwd: string, bundles: Bundle[], reference?: string) {
  const modules = join(cwd, 'node_modules')
  assert.deepEqual(readdirSync(join(modules, '@aiur')).sort(), bundles.map(b => b.owner.slug).sort())
  for (const { owner, contents } of bundles) {
    const dir = realpathSync(join(modules, owner.manifest.name))
    assert(dir.startsWith(modules + sep))
    for (const name of Object.keys(owner.manifest.dependencies ?? {})) {
      const resolved = findPackageJSON(name, join(dir, 'package.json'))
      assert(resolved, 'Unresolved local dependency ' + name)
      assert.equal(realpathSync(resolved), realpathSync(join(modules, name, 'package.json')))
    }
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

function project(dir: string, bundles: Bundle[]) {
  const cwd = mkdtempSync(join(dir, 'consumer-'))
  writeFileSync(join(cwd, 'package.json'), '{"private":true,"type":"module"}')
  return { cwd, args: ['install', '--save-exact', ...bundles.map(b => b.file)] }
}

/** Install local tarballs with npm and require exactly the reviewed files and lock entries. */
export function install(dir: string, bundles: Bundle[]) {
  const { cwd, args } = project(dir, bundles)
  npm(cwd, cwd, args)
  return verified(cwd, bundles)
}

/** Prepare one separate installation for a batch of cold consumer checks. */
export async function installAsync(dir: string, bundles: Bundle[]) {
  const { cwd, args } = project(dir, bundles)
  await npmAsync(cwd, cwd, args)
  return verified(cwd, bundles)
}

function verified(cwd: string, bundles: Bundle[]) {
  const lock = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8')).packages
  const wanted = bundles.map(b => 'node_modules/' + b.owner.manifest.name)
  assert.deepEqual(Object.keys(lock).sort(), ['', ...wanted].sort())
  for (const [index, key] of wanted.entries()) assert.equal(lock[key].integrity, bundles[index].integrity)
  installedFiles(cwd, bundles)
  return cwd
}

function requiredPins(bundles: Bundle[]) {
  const byName = new Map(bundles.map(({ owner }) => [owner.manifest.name, owner]))
  assert.equal(byName.size, bundles.length, 'Ambiguous local package')
  const pins = new Map<string, string>()
  for (const { owner } of bundles) {
    for (const [name, version] of Object.entries(owner.manifest.dependencies ?? {})) {
      const target = byName.get(name)
      assert(target && target.manifest.version === version, 'Missing exact local dependency ' + name)
      pins.set(name, 'file:./' + target.slug + '.tgz')
    }
  }
  return Object.fromEntries(pins)
}

/** Compare an independent pnpm or Yarn installation with the verified npm bytes. */
export function alternate(work: string, manager: 'pnpm' | 'yarn', reference: string, bundles: Bundle[]) {
  const pins = requiredPins(bundles)
  const needsPins = Object.keys(pins).length > 0
  const yarn = manager === 'yarn'
  const cwd = mkdtempSync(join(work, manager + '-'))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({
    name: 'viewer', private: true, type: 'module', resolutions: yarn && needsPins ? pins : undefined,
  }))
  // pnpm 11 reads overrides from workspace settings. Only this disposable consumer belongs to it.
  if (!yarn && needsPins) writeFileSync(join(cwd, 'pnpm-workspace.yaml'), JSON.stringify({ overrides: pins }))
  const tarballs = bundles.map(({ file, owner, integrity }) => {
    const target = './' + owner.slug + '.tgz'
    copyFileSync(file, join(cwd, target))
    const bytes = readFileSync(join(cwd, target))
    assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), integrity)
    return 'file:' + target
  })
  const compiler = process.env.AIUR_TYPESCRIPT
  assert(compiler, 'Use the isolated CI tools')
  const cli = join(dirname(compiler), '../..', yarn ? 'yarn/bin/yarn.js' : 'pnpm/bin/pnpm.mjs')
  const opts = yarn
    ? ['--non-interactive', '--no-default-rc', '--cache-folder', join(cwd, 'yarn-cache')]
    : ['--ignore-pnpmfile']
  if (!yarn && !needsPins) opts.push('--ignore-workspace')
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
