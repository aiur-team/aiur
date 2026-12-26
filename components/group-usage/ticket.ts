type Query = { owner: string, repository: string, identifier: string, snapshot: string }
type Cell = { input: number, output: number, gaps: readonly string[] }

// Both maps belong to the same immutable repository snapshot. A retained
// index maps human ticket identifiers to stable IDs, even after compaction.
export type Repository = {
  id: string
  index: ReadonlyMap<string, string> | null
  cells: ReadonlyMap<string, Cell>
  compacted: boolean // True once any older usage was retired, even in part.
}

// The host binds this port to the authenticated caller. Resolve metadata
// only, without reading ticket identities or totals before authorization.
export type Ledger = {
  resolve(owner: string, repository: string, snapshot: string): Repository | undefined
  permits(repositoryId: string, action: 'usage:read'): boolean
}

function ticket({ owner, repository, identifier, snapshot }: Query, ledger: Ledger) {
  try {
    const repo = ledger.resolve(owner, repository, snapshot)
    if (!repo?.id) return 'unavailable'
    if (ledger.permits(repo.id, 'usage:read') !== true) return 'forbidden'

    const index = repo.index
    if (index === null) return 'compacted'
    // After a partial compaction, a missing ticket may still have older usage.
    const missing = repo.compacted === false ? 'noRecord' : 'compacted'
    const id = index.get(identifier)
    if (id === undefined) return missing
    if (!id) return 'unavailable'
    const cell = repo.cells.get(id)
    if (cell === undefined) return missing

    const { input, output, gaps } = cell
    if (![input, output].every(n => Number.isSafeInteger(n) && n >= 0)) return 'unavailable'
    return {
      ticket: { owner, repository, repositoryId: repo.id, identifier, id },
      snapshot,
      totals: { tokens: { input, output } },
      coverage: { complete: gaps.length === 0, gaps: [...gaps] },
    }
  } catch {
    return 'unavailable'
  }
}

export const usage = { ticket }
