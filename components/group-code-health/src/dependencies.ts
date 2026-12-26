// Recorded by each language's own tools at one pinned revision, for example the
// TypeScript compiler and Cargo metadata. Nothing here parses or resolves an import.
export type Graph = {
  // Every file or outside package that an edge can touch. read is false when the imports of
  // this file were not recorded, for example because its language has no metadata.
  files: readonly { path: string, owner: string, read: boolean }[]
  // The paths each owner offers to others.
  exports: readonly { owner: string, path: string }[]
  // to is the real file after aliases and re-exports, or null if the tool could not resolve it.
  edges: readonly { from: string, to: string | null, source: string }[]
  // Implementations of an operation. A call to it is only an edge.
  operations: readonly { id: string, owner: string, file: string }[]
  // Owner pairs that may not depend on each other, even through a public path.
  forbidden: readonly { from: string, to: string }[]
}

export type Finding =
  | { kind: 'private' | 'forbidden', from: string, to: string, source: string, consumer: string, owner: string }
  | { kind: 'duplicate', operation: string, declarations: { owner: string, file: string }[] }
export type Gap = { path: string, source?: string, reason: 'unread' | 'unresolved' }

const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

function inspect(graph: Graph) {
  const files = new Map<string, Graph['files'][number]>()
  const gaps = new Map<string, Gap>()
  // The key leaves out the written import, so rewording an old edge is not a new finding.
  const found = new Map<string, Finding>()
  for (const file of graph.files) {
    if (!file.path || !file.owner || files.has(file.path)) throw new Error('missing or duplicate file entry')
    files.set(file.path, file)
    if (file.read !== true) gaps.set(file.path, { path: file.path, reason: 'unread' })
  }
  const pair = (a: string, b: string) => JSON.stringify([a, b])
  const open = new Set(graph.exports.map(({ owner, path }) => pair(owner, path)))
  const forbidden = new Set(graph.forbidden.map(({ from, to }) => pair(from, to)))

  for (const { from, to, source } of graph.edges) {
    const consumer = files.get(from)?.owner, target = to === null ? undefined : files.get(to)
    if (!consumer || !target) {
      gaps.set(pair(from, source), { path: from, source, reason: 'unresolved' })
      continue
    }
    const { path, owner } = target
    if (consumer === owner) continue
    const add = (kind: 'private' | 'forbidden') =>
      found.set(JSON.stringify([kind, from, path, consumer, owner]), { kind, from, to: path, source, consumer, owner })
    // An export counts only while its declared owner still owns the file.
    if (!open.has(pair(owner, path))) add('private')
    if (forbidden.has(pair(consumer, owner))) add('forbidden')
  }

  const operations = new Map<string, Map<string, { owner: string, file: string }>>()
  for (const { id, owner, file } of graph.operations) {
    if (!id || !owner) throw new Error('missing operation identity')
    if (!files.has(file)) gaps.set(pair(file, id), { path: file, source: id, reason: 'unresolved' })
    const rows = operations.get(id) ?? new Map()
    operations.set(id, rows.set(pair(file, owner), { owner, file }))
  }
  for (const [operation, rows] of operations) {
    if (rows.size < 2) continue
    const keys = [...rows.keys()].sort(order)
    found.set(JSON.stringify(['duplicate', operation, keys]), { kind: 'duplicate', operation, declarations: keys.map(key => rows.get(key)!) })
  }
  return { found, gaps: [...gaps].sort(([a], [b]) => order(a, b)).map(([, gap]) => gap) }
}

// Check every edge of the head, not only edited files. A moved owner or a removed
// export can break a consumer that did not change.
export function inspectEdges({ base, head }: { base: Graph | null, head: Graph }) {
  if (!base) throw new Error('missingBase')
  const previous = inspect(base).found
  const { found, gaps } = inspect(head)
  const baseline: Finding[] = [], violations: Finding[] = []
  for (const key of [...found.keys()].sort(order)) (previous.has(key) ? baseline : violations).push(found.get(key)!)
  // A gap never reads as clean. Known violations are still listed beside it.
  return { kind: gaps.length ? 'incompleteGraph' : 'complete', baseline, violations, gaps,
    blocked: violations.length > 0 || gaps.length > 0 } as const
}
