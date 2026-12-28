const kinds = ['depends_on', 'gates', 'contains', 'serializes_with', 'suggested_after'] as const
type Edge = { kind: typeof kinds[number], from: string, to: string }
type Links = Map<string, { to: string, path: string }[]>

/** @internal Shared by the graph parser and the typed read binding. */
export function isEdgeKind(value: unknown): value is Edge['kind'] {
  return kinds.some(kind => kind === value)
}

class InvalidOrder extends Error {
  path: string
  cycle?: string[]
  constructor(path: string, message: string, cycle?: string[]) {
    super(message)
    this.path = path
    this.cycle = cycle
  }
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InvalidOrder(path, 'Expected object')
  return value as Record<string, unknown>
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new InvalidOrder(path, 'Expected array')
  return value
}

function key(value: unknown, path: string) {
  if (typeof value !== 'string' || !value || value.trim() !== value) throw new InvalidOrder(path, 'Invalid key')
  return value
}

// Walk only one relation at a time. Report the actual closing edge and its chain.
function checkCycles(links: Links) {
  const done = new Set<string>()
  const active = new Map<string, number>()
  for (const root of links.keys()) {
    if (done.has(root)) continue
    const stack = [{ id: root, index: 0 }]
    while (stack.length) {
      const frame = stack[stack.length - 1]
      active.set(frame.id, stack.length - 1)
      const edge = links.get(frame.id)?.[frame.index++]
      if (!edge) {
        done.add(frame.id)
        active.delete(frame.id)
        stack.pop()
      } else if (!done.has(edge.to)) {
        const start = active.get(edge.to)
        if (start !== undefined) {
          const cycle = stack.slice(start).map(item => item.id)
          throw new InvalidOrder(edge.path, 'Cycle', [...cycle, edge.to])
        }
        stack.push({ id: edge.to, index: 0 })
      }
    }
  }
}

/**
 * Read a decoded build plan, resolve ticket references and propagate inherited roles.
 * Reject invalid edges and report dependency or containment cycles with their closing path.
 * Only planning data survives. Permissions and computed waves are excluded.
 */
export function readOrder(input: unknown) {
  try {
    const raw = record(input, '$')
    const revision = key(raw.revision, 'revision')
    const ids = new Set<string>()
    const aliases = new Map<string, string | null>()
    const tickets = list(raw.tickets, 'tickets').map((item, i) => {
      const path = 'tickets[' + i + ']'
      const row = record(item, path)
      const id = key(row.id, path + '.id')
      if (ids.has(id)) throw new InvalidOrder(path + '.id', 'Duplicate ticket')
      ids.add(id)
      const short = id.slice(id.lastIndexOf('/') + 1)
      if (!short) throw new InvalidOrder(path + '.id', 'Missing local id')
      aliases.set(short, aliases.has(short) ? null : id)
      const roles = row.roles === undefined ? {} : record(row.roles, path + '.roles')
      function names(origin: string) {
        const at = path + '.roles.' + origin
        return roles[origin] === undefined ? [] : list(roles[origin], at).map((v, j) => key(v, at + '[' + j + ']'))
      }
      const kind = row.kind === undefined ? {} : { kind: key(row.kind, path + '.kind') }
      return { id, ...kind, roles: { explicit: names('explicit'), inherited: names('inherited'), suggested: names('suggested') } }
    })
    const gateKeys = new Set<string>()
    const gates = list(raw.gates, 'gates').map((item, i) => {
      const path = 'gates[' + i + ']'
      const name = key(record(item, path).key, path + '.key')
      if (gateKeys.has(name) || ids.has(name)) throw new InvalidOrder(path + '.key', 'Duplicate key')
      gateKeys.add(name)
      return { key: name }
    })

    function ticket(value: unknown, path: string) {
      const name = key(value, path)
      const id = name.includes('/') ? name : aliases.get(name)
      if (id === null) throw new InvalidOrder(path, 'Ambiguous ticket')
      if (!id || !ids.has(id) || gateKeys.has(name)) throw new InvalidOrder(path, 'Unknown ticket')
      return id
    }

    const hierarchy: Links = new Map()
    const hard: Links = new Map()
    const parents = new Map<string, string>()
    const edges = list(raw.edges, 'edges').map((item, i): Edge => {
      const path = 'edges[' + i + ']'
      const row = record(item, path)
      const { kind } = row
      if (!isEdgeKind(kind)) throw new InvalidOrder(path + '.kind', 'Unknown edge kind')
      const from = ticket(row.from, path + '.from')
      if (kind === 'gates') {
        const to = key(row.to, path + '.to')
        if (!gateKeys.has(to)) throw new InvalidOrder(path + '.to', 'Unknown gate')
        return { kind, from, to }
      }
      const to = ticket(row.to, path + '.to')
      if (kind === 'contains') {
        if (parents.has(to) && parents.get(to) !== from) throw new InvalidOrder(path + '.to', 'Ambiguous parent')
        parents.set(to, from)
      }
      if (kind === 'contains' || kind === 'depends_on') {
        const links = kind === 'contains' ? hierarchy : hard
        if (!links.has(from)) links.set(from, [])
        links.get(from)!.push({ to, path })
      } else if (from === to) throw new InvalidOrder(path, 'Self reference')
      return { kind, from, to }
    })
    checkCycles(hard)
    checkCycles(hierarchy)

    // Process parents before their children even when the file lists children first.
    const byId = new Map(tickets.map(t => [t.id, t]))
    const queue = tickets.filter(t => !parents.has(t.id))
    for (const parent of queue) {
      for (const { to } of hierarchy.get(parent.id) ?? []) {
        if (!parents.delete(to)) continue
        const child = byId.get(to)!
        child.roles.inherited = [...new Set([...child.roles.inherited, ...parent.roles.explicit, ...parent.roles.inherited])]
        queue.push(child)
      }
    }
    return { ok: true, value: { revision, tickets, gates, edges } } as const
  } catch (error) {
    if (!(error instanceof InvalidOrder)) throw error
    return { ok: false, path: error.path, message: error.message, cycle: error.cycle } as const
  }
}
