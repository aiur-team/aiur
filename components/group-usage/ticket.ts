type Query = { owner: string, repository: string, identifier: string, snapshot: string }
type Cell = { input: number, output: number, gaps: readonly string[] }

/** One immutable repository snapshot with an identifier index and any retained token totals. */
export type Repository = {
  id: string
  index: ReadonlyMap<string, string> | null
  cells: ReadonlyMap<string, Cell>
  compacted: boolean // True once any older usage was retired, even in part.
}

/** Bind lookup and permission checks to the same authenticated caller. */
export type Ledger = {
  /** Resolve repository metadata without reading ticket identities or totals before authorization. */
  resolve(owner: string, repository: string, snapshot: string): Repository | undefined
  /** Check read access on the resolved repository ID. */
  permits(repositoryId: string, action: 'usage:read'): boolean
}

/**
 * Read ticket usage after checking the repository grant.
 * @returns Token totals with coverage or the reason they cannot be reported. A missing record never implies zero.
 */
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

    const { input, output } = cell
    if (![input, output].every(n => Number.isSafeInteger(n) && n >= 0)) return 'unavailable'
    // A retained total may also lack the part that was retired.
    const gaps = repo.compacted === false ? [...cell.gaps] : [...cell.gaps, 'compacted']
    return {
      ticket: { owner, repository, repositoryId: repo.id, identifier, id },
      snapshot,
      totals: { tokens: { input, output } },
      coverage: { complete: gaps.length === 0, gaps },
    }
  } catch {
    return 'unavailable'
  }
}

/** Read-only ticket usage queries scoped to a repository snapshot. */
export const usage = { ticket }
