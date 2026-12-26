import { readExchange, type Cursor, type ExchangePage, type ExchangeQuery, type History, type Source } from './history.ts'

/** An independently attributed event and the requested transcript page. The optional time tolerance defaults to zero milliseconds. */
export type AnchorQuery = ExchangeQuery & {
  event: { source: Source, id: string, occurredMs?: number }
  nearbyMs?: number
}

type Location = { position: number, earlierPage?: true }
type Match = { match: 'missing' | 'ambiguous' }
  | { match: 'nearby' | 'causal', context: Location }
  | { match: 'exact', citation: Location & { source: Source, event: string } }
type Evidence = { links: number, exact?: number, causal?: number, nearby?: number, omitted?: boolean }

function search(history: History, event: AnchorQuery['event'], boundary: number, tolerance: number): Evidence {
  const found: Evidence = { links: 0 }
  let cursor: Cursor | undefined, best = Infinity
  do {
    // Using the event's source with the pinned grant excludes a different run, attempt or child.
    const page = readExchange({ source: event.source, before: cursor, limit: 200 }, history)
    if (typeof page === 'string') return { links: 0 }
    if (page.gaps.includes('omitted')) found.omitted = true
    for (const entry of page.entries) {
      const { position, occurredMs } = entry
      // The cursor bounds candidates, never the uniqueness check.
      if (entry.recorded === event.id) found.links++
      if (position >= boundary) continue
      if (entry.recorded === event.id) found.exact = position
      if (entry.cause === event.id && position > (found.causal ?? -1)) found.causal = position
      if (event.occurredMs === undefined || occurredMs === undefined) continue
      const distance = Math.abs(event.occurredMs - occurredMs)
      if (distance <= tolerance && (distance < best || (distance === best && position > (found.nearby ?? -1)))) {
        found.nearby = position
        best = distance
      }
    }
    cursor = page.next
  } while (cursor)
  return found
}

function locate(page: ExchangePage, event: string, found: Evidence): Match {
  const location = (position: number): Location => page.entries.some(entry => entry.position === position)
    ? { position } : { position, earlierPage: true }
  // A bad row can invalidate a larger search page while leaving a displayed link readable.
  if (found.omitted && page.entries.some(entry => entry.recorded === event)) return { match: 'ambiguous' }
  if (found.exact !== undefined) {
    if (page.gaps.length || found.links !== 1) return { match: 'ambiguous' }
    return { match: 'exact', citation: { source: page.scope.source, event, ...location(found.exact) } }
  }
  if (found.causal !== undefined) return { match: 'causal', context: location(found.causal) }
  if (found.nearby !== undefined) return { match: 'nearby', context: location(found.nearby) }
  return { match: 'missing' }
}

/**
 * Locate one run event without attaching to the session or expanding the displayed page.
 * @param query - Search visible positions before the cursor. Prefer recorded identity, then the
 * latest cause, then the closest time within tolerance. Later positions win equal time distances.
 * @param history - The host holds the read grant and pins one immutable saved export through disclosure.
 * @returns Only a unique recorded link in a complete snapshot supplies a citation. Context is
 * approximate. Follow the page cursor to reach a position marked earlierPage.
 */
export function matchEvent(query: AnchorQuery, history: History): (ExchangePage & Match) | 'denied' | 'staleCursor' {
  try {
    const { source, limit, nearbyMs = 0, before = Number.MAX_SAFE_INTEGER } = query
    const { id, occurredMs, source: origin } = query.event
    if (typeof id !== 'string' || !id.trim() || !id.isWellFormed() ||
        (occurredMs !== undefined && !Number.isSafeInteger(occurredMs)) ||
        !Number.isSafeInteger(nearbyMs) || nearbyMs < 0) return 'denied'
    const boundary = typeof before === 'number' ? before : before.before
    const bound = typeof before === 'number' ? before :
      { source: before.source, revision: before.revision, grant: before.grant, before: boundary }
    let found: Evidence = { links: 0 }
    // The outer read rechecks authority after all local pages, including off-screen evidence.
    const page = readExchange({ source, limit, before: bound }, {
      grant: source => history.grant(source),
      load(scope, maxRows) {
        const saved = history.load(scope, maxRows)
        if (saved) {
          const pinned: History = { grant: () => scope, load: () => saved }
          found = search(pinned, { source: origin, id, occurredMs }, boundary, nearbyMs)
        }
        return saved
      },
    })
    if (typeof page === 'string') return page
    if (found.omitted && !page.gaps.includes('omitted')) page.gaps.push('omitted')
    return { ...page, ...locate(page, id, found) }
  } catch {
    return 'denied'
  }
}
