import assert from 'node:assert/strict'
import type { Manifest } from './index.mts'

export type Platform = 'node' | 'web' | 'web+node'

function typedEntries(pkg: Manifest) {
  return Object.keys(pkg.exports).filter(key => typeof pkg.exports[key] !== 'string')
}

/** Partition installed imports by the ambient declarations each caller needs. */
export function consumerTypes(pkg: Manifest, keys?: readonly string[]) {
  const profiles = pkg.aiurTypes
  const typed = typedEntries(pkg)
  const label = pkg.name + ' aiurTypes'
  if (profiles !== undefined) {
    assert(profiles && typeof profiles === 'object' && !Array.isArray(profiles), label)
    for (const [key, platform] of Object.entries(profiles)) {
      assert(typed.includes(key), label + ' requires a typed export for ' + key)
      assert(['node', 'web', 'web+node'].includes(platform), label + ' has an unknown platform for ' + key)
      if (platform === 'node') assert(pkg.peerDependencies?.['@types/node'], label + ' requires an optional @types/node peer')
    }
  }
  const groups = new Map<Platform | 'standard', string[]>()
  for (const key of keys ?? typed) {
    assert(typed.includes(key), 'Missing typed export ' + pkg.name + ' ' + key)
    const platform = profiles?.[key] ?? 'standard'
    const entries = groups.get(platform) ?? []
    entries.push(key)
    groups.set(platform, entries)
  }
  return groups
}

/** Check a new entry alone by default. Only its owner can declare an optional integration. */
export function consumerInstalls(pkg: Manifest) {
  const typed = typedEntries(pkg)
  const map: Record<string, string[]> = pkg.aiurPeers === undefined ? {} : pkg.aiurPeers
  const label = pkg.name + ' aiurPeers'
  assert(map && typeof map === 'object' && !Array.isArray(map), label)
  const groups = new Map<string, { peers: string[], entries: string[] }>()
  for (const [key, names] of Object.entries(map)) {
    assert(typed.includes(key) && Array.isArray(names) && names.length && new Set(names).size === names.length, label + ' ' + key)
    for (const name of names) {
      assert(typeof name === 'string' && name.startsWith('@aiur/') && pkg.peerDependencies?.[name]
        && pkg.peerDependenciesMeta?.[name]?.optional === true && !pkg.dependencies?.[name], label + ' ' + key)
    }
    const peers = [...names].sort()
    const id = JSON.stringify(peers)
    const group = groups.get(id) ?? { peers, entries: [] as string[] }
    group.entries.push(key)
    groups.set(id, group)
  }
  const alone = typed.filter(key => !Object.hasOwn(map, key))
  assert(!groups.size || alone.length, 'Keep an independent entry for ' + pkg.name)
  return { alone, integrations: [...groups.values()] }
}

export type Consumer = { entry: string, packages: string[] }

/** TypeScript can reuse the first copy of a declaration and miss a later copy's missing dependency. */
export function consumerPrograms(samples: Consumer[]) {
  const programs: { files: string[], installed: Set<string> }[] = []
  for (const { entry, packages } of samples) {
    let program = programs.find(p => packages.every(name => !p.installed.has(name)))
    if (!program) {
      program = { files: [], installed: new Set() }
      programs.push(program)
    }
    program.files.push(entry)
    for (const name of packages) program.installed.add(name)
  }
  return programs.map(p => p.files)
}
