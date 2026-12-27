import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, relative, resolve, sep } from 'node:path'
import type { Tree } from './revisions.mts'

export const rustInput = /^components\/.+(?:\.rs|\/Cargo\.(?:toml|lock))$/
const manifest = /^components\/.+\/Cargo\.toml$/

function owner(tree: Tree, file: string) {
  for (let dir = posix.dirname(file); dir.startsWith('components/'); dir = posix.dirname(dir)) {
    const path = dir + '/Cargo.toml'
    if (tree.has(path)) return path
  }
  throw Error('Missing Cargo.toml for ' + file)
}

type Dependency = { path?: string }
type Package = { manifest_path: string, dependencies: Dependency[], targets: { kind: string[] }[] }

function dependencies(file: string) {
  const bytes = execFileSync('cargo', ['metadata', '--format-version', '1', '--no-deps', '--frozen', '--manifest-path', file])
  const packages: Package[] = JSON.parse(bytes.toString()).packages
  const root = packages.find(pkg => pkg.manifest_path === resolve(file))
  if (!root) throw Error('Expected a standalone crate for ' + file)
  if (root.targets.some(target => target.kind.includes('custom-build'))) throw Error('Review the build script for ' + file)
  return root.dependencies.flatMap(dep => dep.path ? [relative('.', dep.path).split(sep).join('/') + '/Cargo.toml'] : [])
}

/** Use Cargo's path dependencies, including optional, build and dev edges. Node-only changes do not invoke Cargo. */
export function cratesFor(tree: Tree, impact: Iterable<string>, read = dependencies) {
  const direct = new Set<string>()
  const testOnly = new Set<string>()
  for (const file of impact) if (rustInput.test(file)) {
    const crate = owner(tree, file)
    if (file.startsWith(posix.dirname(crate) + '/tests/')) testOnly.add(crate)
    else direct.add(crate)
  }
  if (!direct.size && !testOnly.size) return []
  const all = [...tree.keys()].filter(path => manifest.test(path)).sort()
  if (direct.size && direct.size !== all.length) {
    const callers = new Map<string, string[]>()
    for (const crate of all) {
      if (direct.has(crate)) continue
      for (const input of read(crate)) {
        if (!all.includes(input)) {
          for (const file of all) direct.add(file)
          break
        }
        const list = callers.get(input) ?? []
        list.push(crate)
        callers.set(input, list)
      }
    }
    for (const crate of direct) for (const caller of callers.get(crate) ?? []) direct.add(caller)
  }
  for (const crate of testOnly) direct.add(crate)
  for (const crate of direct) {
    if (!tree.has(posix.join(posix.dirname(crate), 'Cargo.lock'))) throw Error('Missing Cargo.lock for ' + crate)
  }
  return [...direct].sort()
}

/** Never leave target output, locks or registry state in the checkout. */
export function checkCrate(file: string) {
  const work = mkdtempSync(join(tmpdir(), 'aiur-crate-'))
  const env = { ...process.env, CARGO_HOME: join(work, 'home'), CARGO_TARGET_DIR: join(work, 'target') }
  try {
    const local = dependencies(file)
    const common = ['--frozen', '--manifest-path', file]
    const report = execFileSync('cargo', ['test', ...common, '--all-features'], {
      env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
    })
    process.stdout.write(report)
    const totals = [...report.matchAll(/^test result: ok\. (\d+) passed; 0 failed; (\d+) ignored;/gm)]
    if (!totals.some(row => Number(row[1])) || totals.some(row => Number(row[2]))) {
      throw Error('Missing or ignored Rust cases for ' + file)
    }
    // Cargo extracts and builds the archive. Path dependencies need a release registry to do that.
    if (!local.length) execFileSync('cargo', ['package', ...common], { env, stdio: 'inherit' })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
