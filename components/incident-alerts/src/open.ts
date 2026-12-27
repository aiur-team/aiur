import type { Incidents } from './signal.ts'

/** One active episode with the facts that its owner saved. */
export type OpenEpisode = {
  project: string, resource: string, code: string | null, episode: string
  affectedRuns: number, owner: string, nextAction: string
}

/** Authorized projects at the time of the read, rows in episode order and the position for the next page. */
export type OpenPage = { scope: string[], rows: OpenEpisode[], next: string | null }

/** A snapshot of the durable owner state and the caller's current grant. Neither may change anything. */
export interface EpisodeReader {
  read<T>(select: (state: Readonly<Pick<Incidents, 'episodes'>>) => T): T
  allowed(project: string): boolean
}

/** A page that never arrived, or a project that joined the grant after an earlier page. Neither names a project. */
export type RestoreGap = 'page' | 'access'

const most = 200
const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

function active({ episodes }: Readonly<Pick<Incidents, 'episodes'>>, after: string | null) {
  const rows: OpenEpisode[] = []
  // ponytail: scans the whole history for each page. Index active episodes when a store holds too many for that.
  for (const [incident, history] of episodes) {
    const [project, resource, code] = JSON.parse(incident) as [string, string, string | null]
    for (const { id, active, runs, owner, nextAction } of history) {
      if (active && (after === null || id > after)) rows.push({ project, resource, code, episode: id, affectedRuns: runs.size, owner, nextAction })
    }
  }
  return rows.sort((a, b) => a.episode < b.episode ? -1 : 1)
}

/**
 * Read one page of active episodes from the owner, however old they are. It sends no notice and saves nothing.
 * Access is checked again after the read, also after a failed one, so a lost grant hides rows, counts and positions.
 * @param query - Requested projects, the position of the previous page or null, and 1–200 rows.
 * @returns A failed read is unavailable, which never means that nothing is open.
 */
export function readOpen(query: { projects: readonly string[], after: string | null, limit: number }, owner: EpisodeReader):
  OpenPage | 'invalid' | 'denied' | 'unavailable' {
  const { after, limit } = query, projects = [...new Set(query.projects)]
  if (!projects.length || !projects.every(text) || (after !== null && !text(after)) ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > most) return 'invalid'
  const granted = (list: readonly string[]) => list.filter(project => {
    try { return owner.allowed(project) === true } catch { return false }
  })
  const before = granted(projects)
  if (!before.length) return 'denied'
  let found: OpenEpisode[] | null = null
  try { found = owner.read(state => active(state, after)) } catch { /* Say so only after the check below. */ }
  const scope = granted(before)
  if (!scope.length) return 'denied'
  if (!found) return 'unavailable'
  const rows = found.filter(({ project }) => scope.includes(project))
  return { scope, rows: rows.slice(0, limit), next: rows.length > limit ? rows[limit - 1].episode : null }
}

/**
 * Rebuild the list of open episodes on a host that has no history, page by page.
 * @param read - Reads one page through the owner. A rejection or any answer other than a page leaves a gap.
 * @param access - The caller's projects now. Asked last, also after a failure, so a project that was retired between pages disappears.
 * @param pages - The most pages to read. A longer list ends in a gap.
 */
export async function restoreOpen(read: (after: string | null) => Promise<OpenPage | string>, access: () => Promise<readonly string[]>, pages = 1000):
  Promise<{ open: OpenEpisode[], gaps: RestoreGap[] } | 'denied'> {
  const rows: OpenEpisode[] = [], scopes: (readonly string[])[] = [], gaps: RestoreGap[] = []
  let after: string | null = null
  do {
    const page: OpenPage | string | null = scopes.length < pages ? await read(after).catch(() => null) : null
    // A position that does not move would repeat a page for ever.
    if (!page || typeof page === 'string' || (page.next !== null && after !== null && page.next <= after)) { gaps.push('page'); break }
    rows.push(...page.rows)
    scopes.push(page.scope)
    after = page.next
  } while (after !== null)
  const now = await access().catch((): readonly string[] => [])
  if (!now.length) return 'denied'
  if (now.some(project => scopes.some(scope => !scope.includes(project)))) gaps.push('access')
  return { open: rows.filter(({ project }) => now.includes(project)), gaps }
}
