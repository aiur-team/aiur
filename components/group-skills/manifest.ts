import { createHash } from 'node:crypto'

/** One client-compatible skill or guide with its file digest, required dependencies and optional references. */
export type Entry = {
  id: string
  action?: string
  directory?: boolean
  userOnly?: boolean
  path: string
  sha256: string
  clients: readonly string[]
  required?: readonly { id: string, sha256: string, alias?: string }[]
  optional?: readonly string[]
}

type Input = {
  client: string
  selected: readonly string[]
  /** For a closed assignment, reject every ID outside its selected dependency graph. */
  requireAll?: boolean
  manifest: readonly Entry[]
  files: ReadonlyMap<string, Uint8Array>
  grants: ReadonlySet<string>
  maxBytes: number
}

/** Either the staged files and optional references or the first error and its location. */
export type Plan =
  | { error: string, at: string, stage?: undefined, optional?: undefined }
  | { error?: undefined, stage: { path: string, sha256: string, owners: string[] }[], optional: string[] }

function failure(error: string, at: string): Plan {
  return { error, at }
}

/** Check path spelling and reserved device names without resolving links on disk. */
export function portable(path: string) {
  return path.split('/').every(part =>
    /^[a-zA-Z0-9._-]+$/.test(part) && !part.endsWith('.') &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part))
}

/**
 * Resolve selected skills and their required guides without changing any files.
 * @param input - A trusted manifest, pinned file bytes and grants for one client. Aliases are labels only.
 * @returns Each shared file once with all its owners, or the first blocking error.
 */
export function planSkills(input: Input): Plan {
  const entries = new Map<string, Entry>()
  const actions = new Map<string, Entry>()
  for (const entry of input.manifest) {
    const { id, action, directory } = entry
    if (!id.trim() || entries.has(id)) return failure('aliasConflict', id)
    entries.set(id, entry)
    if (action === undefined && !directory) continue
    if (!action || actions.has(action) ||
        !(directory ? action === 'aiur' : /^aiur-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(action)))
      return failure('aliasConflict', id)
    actions.set(action, entry)
  }

  const roots = new Set(input.selected)
  const optional = new Set<string>()
  const destinations = new Map<string, { path: string, sha256: string, owners: Set<string> }>()
  const included = new Set<string>()
  for (const owner of [...roots].sort()) {
    const root = actions.get(owner)
    if (!root) return failure('missingReference', owner)
    // Traverse once per consumer so shared descendants retain every owner.
    const pending = [root]
    const seen = new Set<string>()
    for (const entry of pending) {
      const { id, path, sha256 } = entry
      if (seen.has(id)) continue
      seen.add(id)
      if (!input.grants.has(id)) return failure('missingGrant', id)
      if (entry.userOnly && (!entry.action || !roots.has(entry.action)))
        return failure('selectionRequired', id)
      if (!entry.clients.includes(input.client)) return failure('incompatibleClient', id)
      if (!portable(path)) return failure('invalidPath', path)
      const key = path.toLowerCase()
      const prior = destinations.get(key)
      if (prior && (prior.path !== path || prior.sha256 !== sha256))
        return failure('pinConflict', path)
      const file = prior ?? { path, sha256, owners: new Set<string>() }
      file.owners.add(owner)
      destinations.set(key, file)
      included.add(id)
      for (const ref of entry.optional ?? []) optional.add(ref)
      for (const ref of entry.required ?? []) {
        const child = entries.get(ref.id)
        if (!child) return failure('missingReference', ref.id)
        if (child.sha256 !== ref.sha256) return failure('pinConflict', ref.id)
        pending.push(child)
      }
    }
  }

  if (input.requireAll) for (const id of entries.keys()) {
    if (!included.has(id)) return failure('unselected', id)
  }
  const stage = []
  let total = 0
  for (const key of [...destinations.keys()].sort()) {
    const { path, sha256, owners } = destinations.get(key)!
    const parts = key.split('/')
    parts.pop()
    while (parts.length) {
      if (destinations.has(parts.join('/'))) return failure('invalidPath', path)
      parts.pop()
    }
    const bytes = input.files.get(path)
    if (!bytes) return failure('missingFile', path)
    total += bytes.byteLength
    if (!Number.isSafeInteger(input.maxBytes) || total > input.maxBytes)
      return failure('overflow', path)
    if (createHash('sha256').update(bytes).digest('hex') !== sha256)
      return failure('digestMismatch', path)
    stage.push({ path, sha256, owners: [...owners] })
  }
  return { stage, optional: [...optional].filter(id => !included.has(id)).sort() }
}
