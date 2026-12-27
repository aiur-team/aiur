import test from 'node:test'
import assert from 'node:assert/strict'
import { githubTracker } from '../../group-tracker/src/github.ts'
import { read } from '../../group-tracker/src/tracker.ts'
import { decide } from '../../group-tickets/src/decide.ts'
import { syncQueue } from '../../group-queue/src/replica.ts'
import { analyzeOrder } from '../../group-build-order/planner/analyzeOrder.ts'
import { projectScope } from '../../group-build-order/renderer/scope.ts'
import { projectPlanning, planningInput, type PlanningRead } from './planning.ts'

const ids = ['1', '2', '3', '4', '5', '6', '7']
const repository = 'example/coast'
const host = 'github.test'
const actor = 'owner'
const queue = 'priority'
const work = (id: string) => 'admitted-' + id
const revision = (id: string) => 'issue-' + id
const ref = (id: string) => JSON.stringify(['github', host, repository, id])

/** Calls the V1 owners on local in-memory sources. Private rows never leave projectScope. */
async function fixture(second = false, privateCount = 1, missing?: string) {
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
      const labels = pickup.includes(id) ? ['todo'] : id === '5' ? ['aiur:paused'] : []
      if (path.includes('/events')) {
        const body: unknown[] = labels.map(name => ({ id: Number(id) * 10, event: 'labeled', label: { name }, actor: { id: id === '7' ? 9 : 8 } }))
        if (id === '6') body.push({ id: 61, event: 'closed', created_at: '2026-12-22T09:00:00Z' })
        return { status: 200, body }
      }
      return {
        status: 200, etag: revision(id), body: {
          title: 'Work ' + id, body: 'Not for export',
          number: Number(id), state: id === '6' ? 'closed' : 'open', labels, repository_url: 'https://api.github.com/repos/' + repository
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

const ticketIds = (rows: readonly { id: string }[]) => rows.map(row => row.id)

function show(read: PlanningRead) {
  const result = projectPlanning(read)
  assert.equal(result.kind, 'ready')
  return result
}

test('one planner read preserves rank, pickup, queue holds and ticket lifecycle', async () => {
  const a = await fixture(), b = await fixture(true)
  const baseline = structuredClone(a)
  const { sections } = show(a)
  assert.deepEqual(ticketIds(sections.plan), ['3', '2', '4'])
  assert.deepEqual(ticketIds(sections.nq), ['1', '7'])
  assert.deepEqual(ticketIds(sections.now), ['5'])
  assert.deepEqual(ticketIds(sections.hist), ['6'])
  assert.equal(sections.hist[0].status, 'closed')
  assert.equal(sections.hist[0].end, Date.parse('2026-12-22T09:00:00Z'))
  assert.deepEqual(sections.plan.map(r => [r.qpos, r.queueHeld === true, r.pickup]), [
    [1, true, false], [2, false, true], [null, false, true],
  ])
  assert.deepEqual(ticketIds(show(b).sections.plan), ['2', '1', '4'])
  assert.deepEqual(a, baseline)
})

test('hidden prerequisites stay unnamed and narrow filters preserve full authorized rank', async () => {
  const a = await fixture(), original = show(a)
  assert.deepEqual(original, show(await fixture(false, 4)))
  assert.doesNotMatch(JSON.stringify(original), /secret-|admitted-|Not for export/)
  const state = { selected: original.sections.plan[1].identity, scope: { lane: 'docs', blocked: true } }
  const narrowed = show({ ...a, control: { ...a.current, state } })
  assert.deepEqual(ticketIds(narrowed.sections.plan), ['2'])
  assert.equal(narrowed.sections.plan[0].qpos, 2)
  assert.equal(narrowed.sections.plan[0].dependency, 'outside')
  const action = { type: 'filter', scope: { queueHeld: true } } as const
  const held = show({ ...a, control: { ...a.current, state, action } })
  assert.deepEqual(ticketIds(held.sections.plan), ['3'])
  assert.equal(held.state.selected, null)
  const combined = show({ ...a, control: { ...a.current, state: { scope: { held: true } } } })
  assert.deepEqual(ticketIds(combined.sections.plan), ['3', '2'])
  assert.deepEqual(ticketIds(combined.sections.now), ['5'])
})

test('an unreadable tracker list holds only the affected work without losing its queue rank', async () => {
  const held = async (missing?: string) => {
    const a = await fixture(false, 1, missing)
    const view = show({ ...a, control: { ...a.current, state: { scope: { held: true } } } })
    return view.sections.plan.map(row => [row.id, row.qpos])
  }
  const ready = [['3', 1], ['2', 2]]
  assert.deepEqual(await held(), ready)
  assert.deepEqual(await held('4'), [...ready, ['4', null]])
  assert.deepEqual(await held(), ready)
})

test('one stale page, executor or old work binding invalidates the read', async () => {
  const a = await fixture()
  for (const part of ['activity', 'tracker', 'order', 'queue'] as const) {
    for (const change of [{ executor: 'other' }, { grant: 'old' }, { epoch: 'previous' },
    { coverage: 'partial' }, { observedMs: a.asOfMs + 1 }, { observedMs: a.asOfMs - a.maxAgeMs - 1 }]) {
      assert.deepEqual(projectPlanning({ ...a, [part]: { ...a[part], ...change } }), { kind: 'unavailable' })
    }
  }
  for (const part of ['order', 'queue'] as const) {
    const next = structuredClone(a)
    next[part].data.bindings[0].generation = 'reopened'
    assert.deepEqual(projectPlanning(next), { kind: 'unavailable' })
  }
  assert.deepEqual(projectPlanning({ ...a, current: null }), { kind: 'unavailable' })
})

test('the optional board input uses the oldest owner, keeps ranks and clears after revocation', async () => {
  const a = await fixture()
  a.queue.observedMs = a.asOfMs - 9
  Object.assign(a.activity.data.tickets[0], { extra: 'unauthorized-payload', planning: { position: 9, pickup: true } })
  Object.assign(a.activity.data.tickets[0], {
    pauses: [{ reason: 'paused', payload: 'unauthorized-payload' }],
    identity: { repository, grant: a.current.grant, kind: 'ticket', id: '1', generation: 'created', payload: 'unauthorized-payload' },
  })
  const foreign = structuredClone(a)
  Object.assign(foreign.activity.data.tickets[0], { repository: 'another/coast' })
  assert.deepEqual(planningInput(foreign).snapshots, [])
  const b = await fixture(true)
  const first = planningInput(a)
  assert.doesNotMatch(JSON.stringify(first), /secret-|admitted-|Not for export|unauthorized-payload/)
  assert.equal(first.snapshots[0].observedMs, a.asOfMs - 9)
  const tickets = first.snapshots[0].tickets
  assert.deepEqual(tickets.map(row => row.planning?.position ?? null), [null, 2, 1, null, null, null, null])
  assert.equal(tickets[0].planning?.pickup, false)
  assert.equal(tickets[6].planning?.pickup, false)
  assert.deepEqual(tickets.filter(row => row.queueHeld).map(row => row.id), ['3'])
  assert.equal(planningInput(b).snapshots[0].tickets[0].planning?.position, 2)
  for (const invalid of [{ ...a, current: null }, { ...b, tracker: a.tracker }, { ...a, current: { ...a.current, grant: 'revoked' } }]) {
    const next = planningInput(invalid)
    assert.deepEqual([next.access, next.snapshots], [[], []])
  }
})

test('both orders preserve pickup and restricted holds through 128 reads', async () => {
  const filters = [{}, { held: true }, { queueHeld: true }, { lane: 'docs' }]
  const changes = [
    () => {},
    (read: Sample) => { read.queue.data.bindings[0].generation = 'before' },
    (read: Sample) => { read.order.data.bindings[0].generation = 'before' },
    (read: Sample) => { read.tracker.grant = 'revoked' },
    (read: Sample) => { read.order.observedMs = read.asOfMs - read.maxAgeMs - 1 },
    (read: Sample) => { read.activity.executor = 'other' },
    (read: Sample) => { Object.assign(read.activity, { coverage: 'partial' }) },
    (read: Sample) => { Object.assign(read.tracker.data[0], { revision: 'old' }) },
  ]
  type Sample = Awaited<ReturnType<typeof fixture>>
  let checked = 0
  for (const second of [false, true]) for (const hidden of [false, true]) {
    const sample = await fixture(second, Number(hidden))
    const [plan, backlog, queueHold, allHeld] = second ? ['214','37','','2'] : ['324','17','3','32']
    const visible = [plan, hidden ? allHeld : queueHold, queueHold, '2']
    for (const [filter, scope] of filters.entries()) for (const [fault, change] of changes.entries()) {
      const read = structuredClone(sample)
      change(read)
      const result = projectPlanning({ ...read, control: { ...read.current, state: { scope } } })
      checked++
      if (fault) {
        assert.deepEqual(result, { kind: 'unavailable' })
        continue
      }
      assert.equal(result.kind, 'ready')
      const { plan: queued, nq, now, hist } = result.sections
      assert.equal(ticketIds(queued).join(''), visible[filter])
      assert.equal(ticketIds(nq).join(''), filter ? '' : backlog)
      assert.equal(ticketIds(now).join(''), filter < 2 ? '5' : '')
      assert.equal(ticketIds(hist).join(''), filter ? '' : '6')
      for (const row of queued) {
        assert.equal(row.qpos, row.id === '4' ? null : plan.indexOf(row.id) + 1)
        assert.equal(row.queueHeld === true, row.id === queueHold)
        assert.equal(row.dependency === 'outside', hidden && row.id === '2')
      }
    }
  }
  assert.equal(checked, 128)
})
