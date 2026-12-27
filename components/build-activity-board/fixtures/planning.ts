import assert from 'node:assert/strict'
import { githubTracker } from '../../group-tracker/src/github.ts'
import { read } from '../../group-tracker/src/tracker.ts'
import { decide } from '../../group-tickets/src/decide.ts'
import { syncQueue } from '../../group-queue/src/replica.ts'
import { analyzeOrder } from '../../group-build-order/planner/analyzeOrder.ts'
import { projectScope } from '../../group-build-order/renderer/scope.ts'
import type { PlanningRead } from '../src/planning.ts'

export const repository = 'example/coast'
const host = 'github.test'
const actor = 'owner'
const queue = 'priority'
const work = (id: string) => 'admitted-' + id
const revision = (id: string) => 'issue-' + id
const ref = (id: string) => JSON.stringify(['github', host, repository, id])

/** Calls the V1 owners on local in-memory sources. Private rows never leave projectScope. */
export async function fixture(second = false, privateCount = 1, additionalHistory = 0, missing?: string) {
  const prior = Array.from({ length: additionalHistory }, (_, i) => String(i+101))
  const ids = ['1', '2', '3', '4', '5', '6', '7', ...prior]
  const generation = second ? 2 : 1
  const asOfMs = Date.parse('2026-12-22T10:00:00Z') + generation
  const observedMs = asOfMs - 4
  const frame = {
    repository, grant: 'current-grant', revision: 'activity-' + generation,
    executor: 'team-a', epoch: 'mount-a', generation
  }
  const pickup = ['2', '4', '7']
  const tracker = githubTracker({
    host, repo: repository, pickup: { label: 'todo', publicOffer: 'donate:open', trusted: id => id === 8 },
    async prerequisites(issue) {
      return issue.nativeId === missing ? null : { ...issue, coverage: 'complete', items: [] }
    },
    async launch({ number }) {
      return number === '5' ? { incarnation: 'created', status: 'confirmed', atMs: observedMs - 4000 } : null
    },
    async get(path) {
      const id = path.split('/')[4]
      const closed = id === '6' || Number(id) >= 101
      const hours = id === '6' ? 1 : Number(id) - 99
      const labels = pickup.includes(id) ? ['todo'] : id === '5' ? ['aiur:paused'] : []
      if (path.includes('/events')) {
        const body: unknown[] = labels.map(name => ({ id: Number(id) * 10, event: 'labeled', label: { name }, actor: { id: id === '7' ? 9 : 8 } }))
        if (closed) body.push({
          id: Number(id) * 10 + 1, event: 'closed', created_at: new Date(asOfMs-generation-hours*3_600_000).toISOString()
        })
        return { status: 200, body }
      }
      return {
        status: 200, etag: revision(id), body: {
          title: 'Work ' + id, body: 'Not for export',
          number: Number(id), state: closed ? 'closed' : 'open', labels, repository_url: 'https://api.github.com/repos/' + repository
        }
      }
    },
  })
  const collected = await Promise.all(ids.map(async id => {
    const ticket = await read({
      provider: 'github', instance: host, project: repository, nativeId: id,
      fields: ['title', 'body', 'ready', 'launch', 'prerequisites']
    }, tracker.fetchPage)
    assert(ticket.kind === 'ok' && ticket.labels && ticket.generation && typeof ticket.values.title === 'string')
    const { generation, lifecycle } = ticket
    const active = lifecycle === 'Active'
    const step = {
      id: 'build', prerequisiteCoverage: ticket.coverage.prerequisites,
      prerequisites: ticket.prerequisites?.map(id => ({ id, delivered: null })),
    }
    const { pauses, blockers } = decide({
      ...ticket, generation, scope: repository, atMs: asOfMs, evidence: {
        complete: true, closed: lifecycle === 'Done', confirmedLaunch: active, owner: active ? 'self' : 'free',
        attempt: active ? 'running' : 'none', ready: ticket.values.ready === true, automatic: true, granted: false,
        competingOffer: false, labels: ticket.labels, steps: [step], children: [], prs: [], proof: null,
      }
    })
    return { ticket, row: { id, generation, lifecycle, title: ticket.values.title, feature: '1', epic: 'ship', lane: id === '2' ? 'docs' : 'general', pauses, blockers } }
  }))
  const orderRevision = 'plan-69', feature = '1'
  const hidden = Array.from({ length: privateCount }, (_, i) => 'secret-' + i)
  const order = {
    revision: orderRevision, tickets: [...ids, ...hidden].map(id => ({ id, title: 'Work ' + id, url: 'https://example.invalid/' + id })), gates: [],
    edges: [...ids.slice(1).map(to => ({ kind: 'contains' as const, from: '1', to })),
    ...hidden.map(to => ({ kind: 'depends_on' as const, from: '2', to })),
    { kind: 'depends_on' as const, from: '4', to: '6' }]
  }
  const analysis = analyzeOrder(order, { revision: orderRevision, checks: ['6'], gates: [] })
  assert(analysis.ok)
  const view = projectScope({ major: 1, order, analysis }, { revision: orderRevision, feature, readable: { tickets: ids, gates: [] } })
  assert(typeof view === 'object')
  const queueRevision = 'queue-' + generation
  const queued = second ? ['2', '1'] : ['3', '2']
  const head = {
    queue, revision: queueRevision, order: queued.map(work), holds: second ? [] : [work('3')],
    projects: Object.fromEntries(ids.map(id => [work(id), repository])), weights: { [repository]: 1 }, weeklyBps: {}, accounts: []
  }
  const sync = syncQueue({ actor, queue, work: work('3'), peers: [], nowMs: asOfMs, maxAgeMs: 12 },
    { actor, allowed: () => true, read: () => ({ queue, actor, reports: [], copy: head }), save() { throw Error('Read wrote state') } },
    { actor, allowed: () => true, read: () => head, compare: () => undefined })
  assert(typeof sync === 'object' && sync.head)
  const page = <T,>(data: T) => ({ ...frame, observedMs, coverage: 'complete' as const, data })
  const members = ids.map(id => ({ id, ref: ref(id), generation: 'created', revision: revision(id), work: work(id) }))
  const bindings = queued.map(id => ({ work: work(id), ref: ref(id), generation: 'created' }))
  return {
    current: { ...frame, queue, queueRevision, feature, orderRevision, members }, asOfMs, maxAgeMs: 12,
    activity: page({ tickets: collected.map(pair => pair.row), attempts: [], jobs: [] }),
    tracker: page(collected.map(pair => pair.ticket)),
    queue: page({ head: sync.head, bindings }), order: page({ view, bindings: ids.map(id => ({ id, generation: 'created' })) }),
  } satisfies PlanningRead
}
