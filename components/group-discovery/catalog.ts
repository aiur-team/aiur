/** One versioned operation with its supported hosts, effects, guide and example. */
export type Entry = {
  operation: string
  major: number
  hosts: readonly string[]
  effect: 'read' | 'preview' | 'change'
  guide: string
  example: string
  command?: string
  aliases?: readonly string[]
  keywords?: readonly string[]
}

type Request = {
  query: string
  operation?: string
  host: string
  installed?: Readonly<Record<string, string>>
  catalog: readonly Entry[]
  routes?: readonly { name: string, target: string }[]
}

/**
 * Look up a guide and report availability for this host and installed major version.
 * An empty query lists the directory. Routes name one operation, while shared aliases can return several candidates.
 */
export function findGuide({ query, operation, host, installed = {}, catalog, routes = [] }: Request) {
  const ids = new Map<string, Entry>()
  const commands = new Set<string>()
  const aliases = new Set<string>()
  for (const entry of catalog) {
    if (!entry.operation.trim() || ids.has(entry.operation) ||
        !Number.isSafeInteger(entry.major) || entry.major < 1) return 'invalidCatalog'
    ids.set(entry.operation, entry)
    if (entry.command !== undefined) {
      if (!entry.command.trim() || commands.has(entry.command)) return 'invalidCatalog'
      commands.add(entry.command)
    }
    for (const alias of entry.aliases ?? []) aliases.add(alias)
  }
  const owners = new Map<string, Entry>()
  for (const { name, target } of routes) {
    const owner = ids.get(target)
    if (!owner || !name.trim() || ids.has(name) || owners.has(name) || aliases.has(name)) {
      return 'invalidCatalog'
    }
    owners.set(name, owner)
  }

  const term = query.trim()
  const exact = operation === undefined ? ids.get(term) ?? owners.get(term) : ids.get(operation)
  let matches: Entry[]
  if (exact) matches = [exact]
  else if (operation !== undefined) return 'noMatch'
  else if (!term) matches = [...catalog]
  else if (aliases.has(term)) matches = catalog.filter(entry => entry.aliases?.includes(term))
  else matches = catalog.filter(entry =>
    entry.keywords?.some(word => word.toLowerCase() === term.toLowerCase()))

  if (!matches.length) return 'noMatch'
  matches.sort((a, b) => a.operation < b.operation ? -1 : a.operation > b.operation ? 1 : 0)
  if (term && matches.length > 1) return { ambiguous: matches.map(entry => entry.operation) }

  return matches.map(entry => {
    const version = Object.hasOwn(installed, entry.operation) ? installed[entry.operation] : undefined
    const compatible = entry.hosts.includes(host)
    const availability = !compatible ? 'incompatible'
      : version === undefined ? 'available'
      : version.split('.')[0] === String(entry.major) ? 'installed' : 'incompatible'
    return { ...entry, availability, ...(version === undefined ? {} : { version }) }
  })
}
