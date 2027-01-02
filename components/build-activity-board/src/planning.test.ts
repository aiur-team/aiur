import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, repository } from '../fixtures/planning.ts'
import { projectActivity } from './selection.ts'
import { projectPlanning, planningInput, type PlanningRead } from './planning.ts'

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
    const a = await fixture(false, 1, 0, missing)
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

test('the mounted board gets the same closure as the planner, only from the pinned tracker', async () => {
  const read = await fixture(false, 1, 1)
  Object.assign(read.tracker.data.at(-1)!, { reason: 'not_planned' })
  for (const ticket of read.activity.data.tickets) {
    Object.assign(ticket, { closure: { end: 100, status: 'not_planned', detail: 'private' } })
  }
  const input = planningInput(read)
  const rows = projectActivity(input).rows
  assert.deepEqual(rows.filter(row => row.end !== undefined).map(row => [row.identity.id, row.status, row.end]), [
    ['6', 'closed', Date.parse('2026-12-22T09:00:00Z')],
    ['101', 'not_planned', Date.parse('2026-12-22T08:00:00Z')],
  ])
  assert.deepEqual(show(read).sections.hist.map(row => [row.id, row.status, row.end]),
    rows.filter(row => row.lifecycle === 'Done').map(row => [row.identity.id, row.status, row.end]))
  assert.doesNotMatch(JSON.stringify(input), /private|Not for export/)
  read.tracker.grant = 'expired'
  assert.deepEqual(projectActivity(planningInput(read)).rows, [])
})

test('a start after the page was read belongs to a later page, as a closure does', async () => {
  const a = await fixture(), cutoff = a.tracker.observedMs, iso = (ms: number) => new Date(ms).toISOString()
  /** Ticket 5 runs, 6 is closed and 1 is open. Give one of them this launch and these start entries. */
  function started(id: string, launch: string, starts: readonly unknown[]) {
    const read = structuredClone(a), row = read.tracker.data.find(row => row.ref === a.current.members.find(member => member.id === id)!.ref)!
    const history = (row.history ?? []).filter(item => !String((item as { event?: unknown }).event).startsWith('launch-'))
    Object.assign(row, { values: { ...row.values, launch }, history: [...history, ...starts] })
    return read
  }
  const entry = (at: unknown, event = 'launch-confirmed') => ({ id: 'created', event, at })
  const cases = [['5', 'confirmed'], ['6', 'confirmed'], ['6', 'previous'], ['1', 'previous']] as const
  for (const [id, launch] of cases) {
    const name = id + ' ' + launch, before = show(started(id, launch, [entry(iso(cutoff - 1))]))
    // The moment of the read still counts. So does a tracker that saves no start entry, as before.
    for (const starts of [[entry(iso(cutoff))], []]) assert.deepEqual(show(started(id, launch, starts)), before, name)
    for (const starts of [[entry(iso(cutoff + 1))], [entry(iso(cutoff + 3_600_000))], [entry('soon')], [entry(undefined)], [entry('2026-12-22T09:00:00')],
      [entry(iso(cutoff + 1)), entry(iso(cutoff - 1))], [entry(iso(cutoff - 1)), entry(iso(cutoff + 1), 'launch-uncertain')]]) {
      const read = started(id, launch, starts)
      assert.deepEqual(projectPlanning(read), { kind: 'unavailable' }, name + ' ' + JSON.stringify(starts))
      assert.deepEqual(planningInput(read).snapshots, [], name)
    }
  }
  // Without a launch there is no start to check, and other history does not count as one.
  assert.deepEqual(show(started('1', 'none', [{ id: '9', event: 'labeled', at: iso(cutoff + 1) }])), show(a))
})
