import type { CaseLink } from './inbox.ts'

/** A source-scoped reference. Bind each source to one account and channel in the selected project. */
export type UnreadLink = Omit<CaseLink, 'source'> & { source: string }

type Item = UnreadLink & { origin?: UnreadLink | null, proven?: boolean }
type Page = { complete: boolean, items: readonly Item[] }

/** An authenticated metadata adapter. Mark an original link proven only after verifying the forwarding chain. */
export interface UnreadSource {
  /** Check current membership, and when given a link, access to that exact item. */
  allowed(project: string, link?: UnreadLink): boolean
  requiresAck: boolean
  /** Return unread references only. Never advance cursors, acknowledge, wake or repair missing metadata. */
  preview?(project: string): Page | 'forbidden' | 'unavailable'
}

type Query = { projects: readonly string[], sources: Readonly<Record<string, UnreadSource>> }

const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.isWellFormed()

function reference(value: UnreadLink) {
  const { project, source, object, revision } = value ?? {}
  if (text(project) && text(source) && text(object) && Number.isSafeInteger(revision) && revision > 0)
    return { project, source, object, revision }
}

function allowed(reader: UnreadSource, project: string, link?: UnreadLink) {
  try { return reader.allowed(project, link) === true } catch { return false }
}

function read(reader: UnreadSource, project: string) {
  if (!allowed(reader, project)) return 'forbidden'
  try {
    const page = reader.requiresAck === false ? reader.preview?.(project) : undefined
    if (page === 'forbidden') return page
    if (page && page !== 'unavailable' && Array.isArray(page.items)) return page
  } catch {
    // A source failure cannot prove the inbox empty.
  }
}

/**
 * Preview unread links using fresh grants on every call. No counts or cursors are cached.
 * @param input - Select projects and their trusted metadata readers, keyed by source.
 * @returns One row per visible attested origin or independent copy. Missing safe previews and partial
 * pages leave gaps. A forbidden source contributes neither a link, an unread count nor a gap.
 */
export function previewUnread({ projects, sources }: Query) {
  const rows = new Map<string, { link: UnreadLink }>()
  const gaps: { project: string, source: string }[] = []
  const selected = Object.keys(sources).filter(text).sort()
  const snapshots = new Map<string, Map<string, Page | undefined>>()
  for (const project of [...new Set(projects)].filter(text).sort()) {
    const pages = new Map<string, Page | undefined>()
    for (const source of selected) {
      const page = read(sources[source], project)
      if (page !== 'forbidden') pages.set(source, page)
    }
    snapshots.set(project, pages)
  }
  for (const [project, pages] of snapshots) {
    // A later read may have revoked an earlier membership. Remove it before joining any copies.
    for (const source of pages.keys()) if (!allowed(sources[source], project)) pages.delete(source)
    for (const [source, page] of pages) {
      const reader = sources[source]
      let complete = page?.complete === true
      for (const item of page?.items ?? []) {
        const copy = reference(item)
        if (!copy) { complete = false; continue }
        if (copy.project !== project || copy.source !== source || !allowed(reader, project, copy)) continue
        let link = copy
        if (item.proven === true && item.origin != null) {
          const origin = reference(item.origin)
          if (!origin) { complete = false; continue }
          if (origin.project !== project || !pages.get(origin.source) ||
              !allowed(sources[origin.source], project, origin)) continue
          link = origin
        }
        rows.set(JSON.stringify([project, link.source, link.object, link.revision]), { link })
      }
      if (!complete) gaps.push({ project, source })
    }
  }
  return { count: rows.size, rows: [...rows.keys()].sort().map(key => rows.get(key)!), gaps }
}
