import assert from 'node:assert/strict'
import type { Manifest } from './index.mts'

export type Platform = 'node' | 'web' | 'web+node'

/** Partition installed imports by the ambient declarations each caller needs. */
export function consumerTypes(pkg: Manifest, keys?: readonly string[]) {
  const profiles = pkg.aiurTypes
  const typed = Object.keys(pkg.exports).filter(key => typeof pkg.exports[key] !== 'string')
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
