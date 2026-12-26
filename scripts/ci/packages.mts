import { posix } from 'node:path'
import { ts } from '../api-docs/inspect.mts'
import type { Manifest } from '../packages/index.mts'
import type { Tree } from './revisions.mts'

const manifest = /^components\/.+\/package\.json$/
const cases = /^scripts\/packages\/cases\/[\w-]+\.test\.mjs$/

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

function* consumers(tree: Tree, impact: Set<string>, targets: Set<string>) {
  for (const [file, entry] of tree) {
    if (!cases.test(file)) continue
    const imports = ts.preProcessFile(entry.code).importedFiles.map(i => i.fileName).filter(id => id.startsWith('@aiur/'))
    if (!imports.length) throw Error('Declare an installed entry in ' + file)
    if (!impact.has(file) && !imports.some(spec => targets.has(spec))) continue
    yield* imports.map(name => name.split('/')[1])
  }
}

/** Pack shipped owners and their installed callers. Ordinary unit tests need no tarballs. */
export function packagesFor(tree: Tree, impact: Set<string>, api: string[], all: boolean) {
  const roots = new Map([...tree.keys()].filter(path => manifest.test(path)).map(path => [
    path.slice(0, -'package.json'.length), posix.basename(posix.dirname(path)),
  ]))
  const names = new Set<string>()
  const targets = new Set<string>(), peers = new Set<string>()
  const files = api.filter(path => path.endsWith('.ts'))
  for (const file of impact) {
    if (!file.startsWith('components/')) continue
    if (file.endsWith('.css') || manifest.test(file)) files.push(file)
    if (!tree.has(file) && file.endsWith('.ts') && !file.endsWith('.test.ts')) {
      const remaining = ownerRoot(tree, file)
      if (remaining) files.push(remaining + 'package.json')
    }
  }
  for (const file of files) {
    if (!tree.has(file)) continue
    const dir = ownerRoot(tree, file)
    if (!dir) throw Error('Missing package manifest for ' + file)
    const slug = roots.get(dir)!
    names.add(slug)
    const pkg = JSON.parse(tree.get(dir + 'package.json')!.code) as Manifest
    for (const name of Object.keys(pkg.peerDependencies ?? {})) peers.add(name.slice(6))
    for (const [key, route] of Object.entries(pkg.exports)) {
      if (typeof route === 'string') continue
      if (posix.basename(route.import, '.js') === posix.basename(file, '.ts')) targets.add(pkg.name + key.slice(1))
    }
  }
  if (all || [...impact].some(path => /^(?:LICENSE|NOTICE)$|^scripts\/(?:api-docs|packages\/)/.test(path) && (!cases.test(path) || !tree.has(path))))
    return [...roots.values()].sort()
  for (const slug of consumers(tree, impact, targets)) if (!peers.has(slug)) names.add(slug)
  return [...names].sort()
}
