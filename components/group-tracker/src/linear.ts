import type { Page, read } from './tracker.ts'

type Request = Parameters<typeof read>[0]
type Target = NonNullable<Page['prerequisites']>['items'][number]
/** Scope Linear queries and lifecycle mappings to one organization and project. */
export type LinearBinding = {
  organizationId: string
  projectId: string
  // Approved workflow state IDs. Two states can share a display name, so names are never matched.
  states: Readonly<Record<string, 'open' | 'in_progress' | 'closed'>>
  ready?: readonly string[]
  /** Supply an authorized response, including field-level GraphQL errors. */
  query(request: { query: string, variables: { id: string, after?: string } }): Promise<{ data?: unknown, errors?: readonly unknown[] }>
}

const relations = `inverseRelations(first: 50, after: $after, includeArchived: true) {
      nodes { id type issue { id project { id } } }
      pageInfo { hasNextPage endCursor }
    }`
/** Fetch a Linear issue with labels and the first page of incoming relations. */
export const issueQuery = `query AiurIssue($id: String!, $after: String) {
  organization { id }
  issue(id: $id) {
    id identifier title description url updatedAt archivedAt
    project { id }
    state { id name type }
    labels(first: 50) { nodes { name } pageInfo { hasNextPage } }
    ${relations}
  }
}`
/** Read further incoming relations with the issue revision needed to reject mixed pages. */
export const relationQuery = `query AiurIssueRelations($id: String!, $after: String) {
  organization { id }
  issue(id: $id) {
    id updatedAt
    project { id }
    ${relations}
  }
}`

const maxPages = 10
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value : undefined

/**
 * Create a read-only tracker for stable Linear issue IDs.
 * @returns A page reader that marks incomplete blocker evidence as partial.
 */
export function linearTracker(binding: LinearBinding) {
  const { organizationId, projectId, states, ready = [], query } = binding
  if (!text(organizationId) || !text(projectId)) throw new TypeError('Invalid Linear project')

  // Linear can answer HTTP 200 with field errors, so report them beside the data.
  async function load(document: string, id: string, after?: string) {
    const reply = await query({ query: document, variables: { id, ...(after && { after }) } })
    const data = reply.data as any, issue = data?.issue
    if (data?.organization?.id !== organizationId || issue?.id !== id || issue.project?.id !== projectId || !text(issue.updatedAt)) return null
    return { issue, clean: !reply.errors?.length }
  }

  // Pass this to read() from tracker.ts. It sends no edits.
  return async function fetchPage(request: Request, current = () => true): Promise<Page | null> {
    const { provider, instance, project, nativeId } = request
    // Linear also accepts display keys such as A-7, which can later name another issue.
    if (provider !== 'linear' || instance !== organizationId || project !== projectId || !uuid.test(nativeId) ||
        request.cursor !== undefined || !current()) return null
    const first = await load(issueQuery, nativeId)
    if (!current()) return null
    const state = first?.issue.state
    if (!first || !text(state?.id)) return null
    const { issue } = first, revision: string = issue.updatedAt

    const blockers = new Map<string, Target>()
    let complete = first.clean, connection = issue.inverseRelations
    const seen = new Set<string>()
    for (let page = 1; ; page++) {
      if (!Array.isArray(connection?.nodes)) { complete = false; break }
      for (const relation of connection.nodes) {
        if (text(relation?.type) && relation.type !== 'blocks') continue
        const id = text(relation?.issue?.id), owner = text(relation?.issue?.project?.id)
        // A hidden blocker, or one without a project, has no usable reference.
        if (relation?.type === 'blocks' && id && owner) blockers.set(id, { provider, instance, project: owner, nativeId: id })
        else complete = false
      }
      const next = connection.pageInfo?.hasNextPage
      if (next === false) break
      const after = text(connection.pageInfo?.endCursor)
      if (next !== true || !after || seen.has(after) || page === maxPages) { complete = false; break }
      seen.add(after)
      const more = await load(relationQuery, nativeId, after).catch(() => null)
      if (!current()) return null
      // Pages from two revisions do not make one list.
      if (!more || more.issue.updatedAt !== revision) { complete = false; break }
      complete &&= more.clean
      connection = more.issue.inverseRelations
    }

    const mapped = Object.hasOwn(states, state.id) ? states[state.id] : undefined
    const names = Array.isArray(issue.labels?.nodes) ? issue.labels.nodes.map((label: any) => text(label?.name)) : undefined
    const labelsComplete = first.clean && issue.labels?.pageInfo?.hasNextPage === false && !names?.includes(undefined)
    return {
      provider, instance, project, nativeId, revision,
      state: mapped ?? 'linear:' + state.id,
      reason: mapped !== 'closed' ? undefined : state.type === 'canceled' ? 'cancelled' : text(state.type),
      values: {
        key: issue.identifier, title: issue.title, body: issue.description, url: issue.url,
        stateName: state.name, archivedAt: issue.archivedAt,
        ready: mapped === 'open' && !issue.archivedAt && ready.includes(state.id),
      },
      ...(names && { labels: { items: names.filter((name: string | undefined) => name !== undefined), coverage: labelsComplete ? 'complete' : 'partial' } }),
      prerequisites: { items: [...blockers.values()], coverage: complete ? 'complete' : 'partial' },
      capabilities: [],
    }
  }
}
