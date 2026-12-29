import { posix } from 'node:path'
import { caseImports, handoffName, localPeers, type Manifest } from '../packages/index.mts'
import { apiGenerator, reuseImports } from './inputs.mts'
import type { Tree } from './revisions.mts'

const manifest = /^components\/.+\/package\.json$/
const cases = 'scripts/packages/cases/'
const installedImports = reuseImports(caseImports)

/** Request has independent widget and service packages inside one component. */
export function ownerRoot(tree: Tree, path: string) {
  for (let dir = posix.dirname(path); dir.startsWith('components/'); dir = posix.dirname(dir)) {
    if (tree.has(dir + '/package.json')) return dir + '/'
  }
}

// A manifest can withdraw an entry without changing its source or any import.
export function addManifestReads(tree: Tree, file: string, edge: (input: string, caller: string) => void) {
  if (!file.endsWith('.ts') || /\/(?:test|tests|examples|tools)\/|\.test\.ts$/.test(file)) return
  const dir = ownerRoot(tree, file)
  if (dir) edge(dir + 'package.json', file)
}

function* consumers(tree: Tree, impact: Set<string>, targets: Set<string>, before?: Tree) {
  const owners = new Map<string, Manifest>()
  for (const [file, entry] of tree) {
    if (manifest.test(file)) owners.set(posix.basename(posix.dirname(file)), JSON.parse(entry.code))
  }
  for (const [file, entry] of tree) {
    if (!file.startsWith(cases)) continue
    handoffName(file.slice(cases.length))
    const imports = installedImports(file, entry.code)
    for (const spec of imports) {
      const [, slug, key] = spec.split('/')
      const owner = owners.get(slug)
      if (!owner || owner.name !== '@aiur/' + slug || !Object.hasOwn(owner.exports, './' + key))
        throw Error('Unknown installed entry ' + spec + ' in ' + file)
    }
    if (!impact.has(file) && !imports.some(spec => targets.has(spec))) continue
    const prior = before?.get(file)
    const previous = prior && prior.code !== entry.code ? caseImports(file, prior.code) : []
    for (const name of [...imports, ...previous]) yield name.split('/')[1]
  }
}

function owner(tree: Tree, file: string) {
  const root = ownerRoot(tree, file)
  if (!root) return
  const pkg = JSON.parse(tree.get(root + 'package.json')!.code) as Manifest
  if (pkg.name !== '@aiur/' + posix.basename(root)) throw Error('Mismatched package identity for ' + file)
  // The packer reads styles directly from src/ or styles/ under this manifest.
  if (file.endsWith('.css') && !['src', 'styles'].includes(posix.dirname(file.slice(root.length)))) return
  const output = 'dist/' + posix.basename(file).replace(/\.ts$/, '.js')
  if (manifest.test(file) || pkg.files.includes(output)) return pkg
}

// A consumer may import a subpath that no other package inside this repository uses.
function checkPublicEntries(before: Tree, head: Tree, path: string) {
  const prior = before.get(path)
  if (!prior) return
  const previous: Manifest = JSON.parse(prior.code)
  const current: Manifest | undefined = head.has(path) ? JSON.parse(head.get(path)!.code) : undefined
  if (!current) throw Error('Missing package manifest ' + path)
  if (previous.version !== current.version) return
  for (const [key, entry] of Object.entries(previous.exports)) {
    if (JSON.stringify(current.exports[key]) !== JSON.stringify(entry))
      throw Error('Changed public entry ' + previous.name + key.slice(1) + ' without a package migration')
  }
}

/** Pack shipped owners and their installed callers. Ordinary unit tests need no tarballs. */
export function packagesFor(tree: Tree, impact: Set<string>, api: string[], all: boolean, before?: Tree) {
  const names = new Set<string>(), unpacked: string[] = []
  const targets = new Set<string>(), peers = new Set<string>()
  const files = api.filter(path => path.endsWith('.ts'))
  for (const file of impact) {
    if (!file.startsWith('components/')) continue
    if (before && manifest.test(file)) checkPublicEntries(before, tree, file)
    if (manifest.test(file)) files.push(file)
    if (file.endsWith('.css')) {
      const root = ownerRoot(tree, file)
      if (root && file.startsWith(root + 'examples/')) continue
      files.push(root && !tree.has(file) ? root + 'package.json' : file)
    }
    if (!tree.has(file) && file.endsWith('.ts') && !/\.(?:test|spec)\.ts$/.test(file)) {
      const remaining = ownerRoot(tree, file)
      if (remaining) files.push(remaining + 'package.json')
    }
  }
  for (const file of files) {
    if (!tree.has(file)) continue
    const pkg = owner(tree, file)
    if (!pkg) {
      if (before?.has(file) && owner(before, file)) throw Error('Missing package manifest or file for ' + file)
      unpacked.push(file)
      continue
    }
    names.add(pkg.name.slice(6))
    for (const name of Object.keys(localPeers(pkg))) peers.add(name.slice(6))
    for (const [key, route] of Object.entries(pkg.exports)) {
      if (typeof route === 'string') continue
      if (posix.basename(route.import, '.js') === posix.basename(file, '.ts')) targets.add(pkg.name + key.slice(1))
    }
  }
  const common = (path: string) => /^(?:LICENSE|NOTICE)$|^scripts\/packages\//.test(path) || apiGenerator(path)
  if (all || [...impact].some(path => common(path) && (!path.startsWith(cases) || !tree.has(path)))) {
    for (const path of tree.keys()) if (manifest.test(path)) names.add(posix.basename(posix.dirname(path)))
  }
  for (const slug of consumers(tree, impact, targets, before)) if (!peers.has(slug)) names.add(slug)
  return { packages: [...names].sort(), unpacked: unpacked.sort() }
}
