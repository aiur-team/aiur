/** Publication coordinates and a normalized SHA-256 or SHA-512 digest of the packed bytes. */
export type ArtifactTarget = Readonly<{
  registry: string, name: string, version: string, platform?: string, digest: string
}>

/** One output of the selected build. Inputs are exact source keys. `requires` lists upstream artifact IDs. */
export type BuildArtifact = ArtifactTarget & Readonly<{
  id: string, commit: string, inputs: readonly string[], requires: readonly string[]
}>

type Build = {
  commit: string, channel: 'nightly' | 'stable', changed: readonly string[], artifacts: readonly BuildArtifact[]
}

const named = (s: string) => typeof s === 'string' && s.trim() === s && s !== '' && s.isWellFormed()
const keys = (items: readonly string[]) => Array.isArray(items) && Array.from(items).every(named)

function exactVersion(version: string) {
  // Leading zeros are allowed in build metadata but not in numeric prerelease identifiers.
  const parts = /^(\d+\.\d+\.\d+)(?:-([^+]+))?(?:\+(.+))?$/.exec(version)
  if (!parts || parts[1].split('.').some(id => /^0\d+$/.test(id))) return false
  const valid = (id: string) => /^[\da-zA-Z-]+$/.test(id)
  return (parts[2] === undefined || parts[2].split('.').every(id => valid(id) && !/^0\d+$/.test(id))) &&
    (parts[3] === undefined || parts[3].split('.').every(valid))
}

function target(row: BuildArtifact): ArtifactTarget | undefined {
  const { registry, name, version, platform, digest } = row
  if (![registry, name, version, digest].every(named) || (platform !== undefined && !named(platform))) return
  if (!exactVersion(version)) return
  if (!/^(?:sha256:[\da-f]{64}|sha512:[\da-f]{128})$/.test(digest)) return
  return Object.freeze({ registry, name, version, ...(platform === undefined ? {} : { platform }), digest })
}

function destination({ registry, name, version, platform }: ArtifactTarget) {
  // Platform packages need separate names. Build metadata cannot disambiguate a release.
  return registry === 'npm' || registry === 'crates.io'
    ? JSON.stringify([registry, name, version.split('+', 1)[0]])
    : JSON.stringify([registry, name, version, platform])
}

/**
 * Freeze the outputs affected by changed source keys and their transitive build consumers.
 * @param build - The caller supplies a complete input graph and digests from the same build.
 * Use the canonical registry keys npm and crates.io for their version uniqueness rules.
 * @returns An immutable dry run sorted by artifact ID, or invalid for unpinned or ambiguous inputs.
 * Registry-specific validation, approval and publication remain separate.
 */
export function planArtifacts({ commit, channel, changed, artifacts }: Build) {
  if (!named(commit) || !/^(?:[\da-f]{40}|[\da-f]{64})$/.test(commit) ||
      (channel !== 'nightly' && channel !== 'stable') || !keys(changed) || !Array.isArray(artifacts)) return 'invalid'

  const inputs = new Set(changed)
  const coordinates = new Set<string>()
  const targets = new Map<string, ArtifactTarget>()
  const consumers = new Map<string, string[]>()
  const affected = new Set<string>()
  for (const row of artifacts) {
    if (!row || row.commit !== commit || !named(row.id) || targets.has(row.id) ||
        !keys(row.inputs) || !keys(row.requires)) return 'invalid'
    const output = target(row)
    if (!output) return 'invalid'
    const address = destination(output)
    if (coordinates.has(address)) return 'invalid'
    coordinates.add(address)
    targets.set(row.id, output)
    for (const id of row.requires) {
      const list = consumers.get(id) ?? []
      list.push(row.id)
      consumers.set(id, list)
    }
    if (row.inputs.some((input: string) => inputs.has(input))) affected.add(row.id)
  }
  for (const id of consumers.keys()) if (!targets.has(id)) return 'invalid'
  // Set iteration visits appended consumers once, including in a cycle.
  for (const id of affected) for (const consumer of consumers.get(id) ?? []) affected.add(consumer)

  const chosen = Array.from(affected).sort().map(id => targets.get(id)!)
  return Object.freeze({ commit, channel, targets: Object.freeze(chosen) })
}
