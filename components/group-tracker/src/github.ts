import type { Page, read } from './tracker.ts'
import type { ControlIntent } from './recovery.ts'

type Request = Parameters<typeof read>[0]
type Issue = Pick<Page, 'provider' | 'instance' | 'project' | 'nativeId' | 'revision'> & { generation: string }
type Reply = { status: number, etag?: string, link?: string, body: unknown }
/** Latest launch evidence for one issue incarnation, with the observation time in milliseconds. */
export type Launch = { incarnation: string, status: 'confirmed' | 'uncertain', atMs: number }
/** A GitHub event whose ID identifies a label change or issue lifecycle transition. */
export type HistoryItem = { id: string, event: string, at?: string, actorId?: number, label?: string }
/** Caller-selected repository, read budget and optional authority for conditional edits. */
export type GitHubBinding = {
  host: string
  repo: string // owner/name, chosen by the caller and never inferred from a checkout
  /** Read through the caller’s authorized budget or replay a saved response. */
  get(path: string): Promise<Reply>
  /** Read the latest launch from the claim authority, or null if absent. */
  launch?(ticket: { host: string, repo: string, number: string }): Promise<Launch | null>
  /** Enumerate dependencies for this issue revision, including a verified empty list. */
  prerequisites?(issue: Issue): Promise<(Issue & NonNullable<Page['prerequisites']>) | null>
  pickup?: { label: string, publicOffer: string, trusted(actorId: number): boolean }
  // Supply this only if the destination checks the expected label event during the edit.
  // GitHub's own label endpoint does not.
  guarded?: {
    /** Opt in only when removeLabel checks the full intent atomically and saves receipts by key. */
    journaled?: true
    controls: readonly string[]
    /** Check the caller’s permission for this specific control. */
    authorized(label: string): boolean
    /** Check authority and the label event atomically. For a journaled intent, also verify the grant, incarnation and revision and keep its receipt by key. */
    removeLabel(edit: { path: string, label: string, expectedRevision: string, intent?: ControlIntent }): Promise<{ receipt: string, revision: string } | 'stale'>
  }
}
/** Only a changed result confirms a label edit. Reconcile uncertain writes before retrying. */
export type ChangeResult = { kind: 'changed', receipt: string, revision: string } | { kind: 'unsupported' | 'stale' | 'uncertain' }

const pageSize = 100, maxPages = 10
const object = (value: unknown): Record<string, any> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : undefined
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value : undefined
const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase()

/**
 * Bind issue reads and guarded control-label removal to one GitHub repository.
 * @returns An adapter whose lost-response protection lasts for this instance only.
 */
export function githubTracker(binding: GitHubBinding) {
  const { host, repo, get, launch, pickup, guarded } = binding
  if (!host || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new TypeError('Invalid GitHub repository')
  const lost = new Set<string>()
  const issuePath = (number: string) => 'repos/' + repo + '/issues/' + number

  // Keep the pages that arrived. Only an unbroken read to the end is complete.
  async function events(number: string, current: () => boolean) {
    const items: HistoryItem[] = []
    for (let page = 1; page <= maxPages; page++) {
      if (!current()) return { items, coverage: 'unknown' as const }
      const reply = await get(issuePath(number) + '/events?per_page=' + pageSize + '&page=' + page).catch(() => undefined)
      if (reply?.status !== 200 || !Array.isArray(reply.body)) return { items, coverage: 'unknown' as const }
      for (const raw of reply.body) {
        const row = object(raw)
        if (!Number.isSafeInteger(row?.id) || !text(row?.event) ||
            (['labeled', 'unlabeled'].includes(row!.event) && !text(row!.label?.name))) return { items, coverage: 'unknown' as const }
        items.push({ id: String(row!.id), event: row!.event, at: text(row!.created_at), actorId: row!.actor?.id, label: text(row!.label?.name) })
      }
      if (reply.body.length < pageSize && !/rel="?next"?/.test(reply.link ?? ''))
        return { items: items.sort((a, b) => Number(a.id) - Number(b.id)), coverage: 'complete' as const }
    }
    return { items, coverage: 'partial' as const }
  }
  const lastLabel = (items: HistoryItem[], label: string) =>
    items.findLast(item => (item.event === 'labeled' || item.event === 'unlabeled') && same(item.label, label))

  /** Read one issue with bounded history. A null page leaves the issue state unknown. */
  async function fetchPage(request: Request, current = () => true): Promise<Page | null> {
    const { provider, instance, project, nativeId } = request
    if (provider !== 'github' || instance !== host || project !== repo || !/^[1-9]\d*$/.test(nativeId) ||
        request.cursor !== undefined || !current()) return null
    const reply = await get(issuePath(nativeId)), issue = object(reply.body), revision = text(reply.etag)
    // GitHub serves pull requests here too, and a transferred issue can answer from another repository.
    if (reply.status !== 200 || !issue || !revision || 'pull_request' in issue || String(issue.number) !== nativeId ||
        !text(issue.repository_url)?.toLowerCase().endsWith('/repos/' + repo.toLowerCase()) ||
        !text(issue.state) || !Array.isArray(issue.labels)) return null

    const names = issue.labels.map((label: any) => text(typeof label === 'string' ? label : label?.name))
    const labels = names.filter(name => name !== undefined)
    const history = await events(nativeId, current), items = [...history.items]
    if (!current()) return null
    // The two reads are separate. Use an incarnation only when they agree on the state.
    const turn = items.findLast(item => item.event === 'closed' || item.event === 'reopened')
    const agrees = (turn?.event === 'closed' ? 'closed' : 'open') === issue.state
    const generation = history.coverage !== 'complete' || !agrees ? undefined
      : items.findLast(item => item.event === 'reopened')?.id ?? 'created'

    let started: 'confirmed' | 'uncertain' | 'previous' | 'none' | 'unknown' = 'unknown'
    if (launch) try {
      const found = await launch({ host, repo, number: nativeId })
      if (!found) started = 'none'
      else {
        items.push({ id: found.incarnation, event: 'launch-' + found.status, at: new Date(found.atMs).toISOString() })
        if (generation) started = found.incarnation === generation ? found.status : 'previous'
      }
    } catch { /* An unreachable authority leaves the start unknown. */ }

    if (!current()) return null
    let prerequisites: Page['prerequisites']
    if (generation && binding.prerequisites && request.fields.includes('prerequisites')) {
      try {
        const page = await binding.prerequisites({ provider, instance, project, nativeId, revision, generation })
        if (page && page.provider === provider && page.instance === instance && page.project === project &&
            page.nativeId === nativeId && page.generation === generation && page.revision === revision &&
            Array.isArray(page.items)) prerequisites = { items: page.items, coverage: page.coverage }
      } catch { /* A failed enumeration leaves this field unknown. */ }
    }
    if (!current()) return null
    const values: Record<string, unknown> = {
      title: issue.title, body: issue.body, url: issue.html_url, author: issue.user?.login, nodeId: issue.node_id, launch: started,
    }
    if (pickup && generation) {
      const has = (label: string) => labels.some(name => same(name, label))
      const applied = lastLabel(history.items, pickup.label)
      values.ready = issue.state === 'open' && has(pickup.label) && !has(pickup.publicOffer) &&
        applied?.event === 'labeled' && (generation === 'created' || Number(applied.id) > Number(generation)) &&
        applied.actorId !== undefined && pickup.trusted(applied.actorId)
    }
    return {
      provider, instance, project, nativeId, revision, values, generation, prerequisites,
      state: issue.state === 'open' && started === 'confirmed' ? 'in_progress' : issue.state,
      reason: text(issue.state_reason),
      labels: { items: labels, coverage: labels.length === names.length && names.length < pageSize ? 'complete' : 'partial' },
      history: { items, coverage: history.coverage },
      capabilities: guarded ? ['remove-control-label'] : [],
    }
  }

  /**
   * Request removal only for the observed application of the control label.
   * @param edit - expectedRevision is the label event ID, distinct from the issue ETag.
   */
  async function removeControl(edit: { nativeId: string, label: string, expectedRevision: string } | ControlIntent,
    current?: () => boolean): Promise<ChangeResult> {
    const { nativeId, label, expectedRevision } = edit
    const intent = 'key' in edit ? structuredClone(edit) : undefined
    if (!guarded || !/^[1-9]\d*$/.test(nativeId) ||
        (intent && (guarded.journaled !== true || intent.provider !== 'github' || intent.instance !== host || intent.project !== repo || !current)))
      return { kind: 'unsupported' }
    const eligible = () => guarded.controls.includes(label) && guarded.authorized(label) && (!current || current())
    const history = await events(nativeId, eligible)
    if (history.coverage !== 'complete' || !eligible()) return { kind: 'unsupported' }
    const last = lastLabel(history.items, label)
    const generation = history.items.findLast(item => item.event === 'reopened')?.id ?? 'created'
    if (last?.event !== 'labeled' || last.id !== expectedRevision || (intent && intent.generation !== generation))
      return { kind: 'stale' }
    // After a lost reply, wait for the label history to move instead of sending again.
    const key = nativeId + ' ' + expectedRevision
    if (lost.has(key)) return { kind: 'uncertain' }
    lost.add(key)
    try {
      const result = await guarded.removeLabel({ path: issuePath(nativeId) + '/labels/' + encodeURIComponent(label),
        label, expectedRevision, ...(intent && { intent }) })
      if (result !== 'stale' && (!text(result?.receipt) || !text(result?.revision))) return { kind: 'uncertain' }
      lost.delete(key)
      return result === 'stale' ? { kind: 'stale' } : { kind: 'changed', receipt: result.receipt, revision: result.revision }
    } catch {
      return { kind: 'uncertain' }
    }
  }
  return { fetchPage, removeControl }
}
