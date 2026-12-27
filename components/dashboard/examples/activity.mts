import { readFileSync } from 'node:fs'
import { pullFlow, type PullHistory } from '../../group-delivery/src/pulls.ts'

const project = 'aiur'
const repository = 'aiur-team/aiur'
type Event = PullHistory['repositories'][number]['spans'][number]['events'][number]

const query = `query History($endCursor: String) {
  repository(owner: "aiur-team", name: "aiur") {
    nameWithOwner isPrivate
    pullRequests(baseRefName: "v1", first: 60, after: $endCursor, orderBy: {field: CREATED_AT, direction: ASC}) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        number baseRefName createdAt state closedAt mergedAt
        timelineItems(first: 30, itemTypes: [CLOSED_EVENT MERGED_EVENT REOPENED_EVENT BASE_REF_CHANGED_EVENT]) {
          pageInfo { hasNextPage }
          nodes {
            __typename
            ... on ClosedEvent { createdAt }
            ... on MergedEvent { createdAt }
            ... on ReopenedEvent { createdAt }
            ... on BaseRefChangedEvent { createdAt }
          }
        }
      }
    }
  }
}`

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Incomplete or inconsistent public V1 history')
}

function fields(value: unknown) {
  check(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}

function time(value: unknown) {
  check(typeof value === 'string')
  const ms = Date.parse(value)
  check(ms >= 0 && new Date(ms).toISOString().replace('.000Z', 'Z') === value)
  return ms
}

function lifecycle(pr: Record<string, unknown>, pull: string) {
  const timeline = fields(pr.timelineItems)
  check(fields(timeline.pageInfo).hasNextPage === false)
  check(Array.isArray(timeline.nodes) && timeline.nodes.length <= 30)
  const nodes = timeline.nodes.map(fields)
  const events: Event[] = []
  function add(kind: Event['kind'], occurredMs: number) {
    const sequence = events.length
    check(occurredMs >= (events.at(-1)?.occurredMs ?? 0))
    events.push({ pull, occurredMs, kind, sequence, source: pull + '/' + sequence })
  }
  add('opened', time(pr.createdAt))

  // GitHub also closes a merged PR. Only mergedAt determines its hour.
  if (pr.state === 'MERGED') {
    const closed = nodes.pop(), merged = nodes.pop()
    check(merged?.__typename === 'MergedEvent' && closed?.__typename === 'ClosedEvent')
    const at = time(pr.mergedAt)
    const mergeEvent = time(merged.createdAt), closeEvent = time(closed.createdAt)
    check(mergeEvent <= closeEvent)
    for (const ms of [time(pr.closedAt), mergeEvent, closeEvent]) check(ms === at || ms === at + 1000)
  } else check(pr.mergedAt === null)

  let open = true
  for (const event of nodes) {
    check(event.__typename === (open ? 'ClosedEvent' : 'ReopenedEvent'))
    add(open ? 'closed' : 'reopened', time(event.createdAt))
    open = !open
  }
  if (pr.state === 'MERGED') {
    check(open)
    add('merged', time(pr.mergedAt))
  } else if (open) check(pr.state === 'OPEN' && pr.closedAt === null)
  else check(pr.state === 'CLOSED' && time(pr.closedAt) === events.at(-1)?.occurredMs)
  return events
}

/**
 * Build the public 72-hour panel from all pages of the printed query.
 * Supply the exclusive UTC cutoff chosen before fetching. Reject gaps instead of publishing partial counts.
 */
export function activity(pages: unknown, cutoff: string) {
  const untilMs = time(cutoff)
  check(Array.isArray(pages) && pages.length > 0)
  const pulls = new Set<number>(), cursors = new Set<string>()
  const events: Event[] = []
  let total: number | undefined, latest = 0
  for (const [i, value] of pages.entries()) {
    const page = fields(value)
    check(!('errors' in page))
    const repo = fields(fields(page.data).repository)
    check(repo.isPrivate === false && repo.nameWithOwner === repository)
    const { totalCount, nodes, pageInfo } = fields(repo.pullRequests)
    check(typeof totalCount === 'number' && Number.isSafeInteger(totalCount) && totalCount > 0)
    check(total === undefined || total === totalCount)
    total = totalCount
    const { hasNextPage, endCursor } = fields(pageInfo)
    check(hasNextPage === (i < pages.length - 1))
    check(typeof endCursor === 'string' && endCursor.trim() && !cursors.has(endCursor))
    cursors.add(endCursor)
    check(Array.isArray(nodes) && nodes.length > 0 && nodes.length <= 60)
    for (const node of nodes) {
      const pr = fields(node), number = pr.number
      check(pr.baseRefName === 'v1' && typeof number === 'number' && Number.isSafeInteger(number) && number > 0)
      check(!pulls.has(number))
      pulls.add(number)
      const changes = lifecycle(pr, String(number))
      check(changes[0].occurredMs >= latest)
      latest = changes[0].occurredMs
      for (const event of changes) if (event.occurredMs < untilMs) events.push(event)
    }
  }
  check(pulls.size === total)
  // Replay from an empty repository. Analytics carries the pre-window balance into the first hour.
  const result = pullFlow({
    project, untilMs, repositories: [{
      scope: ['factory', project, repository], name: 'Aiur V1',
      spans: [{ fromMs: 0, untilMs, open: [], events }],
    }],
  }, ([, owner, id]) => owner === project && id === repository)
  check(typeof result === 'object')
  return result
}

if (import.meta.main) {
  try {
    const [arg] = process.argv.slice(2)
    check(process.argv.length === 3)
    if (arg === '--query') console.log(query)
    else {
      check(time(arg) <= Date.now())
      const input = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(0))
      console.log(JSON.stringify(activity(JSON.parse(input), arg)))
    }
  } catch {
    console.error('Expected --query or an elapsed UTC cutoff with complete public V1 history on stdin.')
    process.exitCode = 1
  }
}
