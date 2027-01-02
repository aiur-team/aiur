import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from '../fixtures/planning.ts'
import { planningInput, projectPlanning, type PlanningRead } from './planning.ts'
import { verifiedPlanning } from './verified.ts'

/** Say nothing about the start of these tickets. The tracker then reads an open one as Open. */
function withoutStarts(read: PlanningRead, launch: unknown, ids?: string[]) {
  const copy = structuredClone(read)
  for (const member of copy.current!.members) {
    const row = copy.tracker.data.find(row => row.ref === member.ref)!
    if (row.lifecycle === 'Done' || (ids && !ids.includes(member.id))) continue
    Object.assign(row, { lifecycle: 'Open', values: { ...row.values, launch } })
    Object.assign(copy.activity.data.tickets.find(ticket => ticket.id === member.id)!, { lifecycle: 'Open' })
  }
  return copy
}

test('verified planning stays readable with unknown activity, and no board accepts it', async () => {
  const a = await fixture(), known = verifiedPlanning(a)
  assert.ok(known.kind === 'planning')
  for (const launch of ['unknown', 'uncertain']) for (const ids of [['2'], undefined]) {
    const read = withoutStarts(a, launch, ids), answer = verifiedPlanning(read)
    assert.ok(answer.kind === 'planning')
    assert.deepEqual(answer.unknownActivity, { open: ids?.length ?? 6, closed: 0 })
    assert.equal(answer.tickets.length, known.tickets.length)
    for (const row of answer.tickets) {
      const unknown = !row.closed && (!ids || ids.includes(row.identity.id))
      // Rank, holds, dependencies and every other ticket are exactly as before.
      assert.deepEqual(row, { ...known.tickets.find(item => item.identity.id === row.identity.id)!, ...(unknown && { activity: 'unknown', ready: null }) })
    }
    assert.doesNotMatch(JSON.stringify(answer), /secret-|admitted-|Not for export/)
    // The present views read only these two, and both still give nothing.
    assert.deepEqual(projectPlanning(read), { kind: 'unavailable' })
    assert.deepEqual(planningInput(read).snapshots, [])
  }
})

test('with complete starts both readings agree, and every other gap closes verified planning too', async () => {
  const a = await fixture(), answer = verifiedPlanning(a), board = projectPlanning(a)
  assert.ok(answer.kind === 'planning' && board.kind === 'ready')
  assert.deepEqual(answer.unknownActivity, { open: 0, closed: 0 })
  const rows = Object.values(board.sections).flat()
  for (const row of answer.tickets) {
    const shown = rows.find(item => item.id === row.identity.id)!
    assert.deepEqual([row.position, row.queueHeld, row.dependency, row.dependsOn, row.activity, row.closed?.end, row.ready],
      [shown.qpos, shown.queueHeld === true, shown.dependency, shown.deps, { now: 'active', hist: null, plan: 'none', nq: 'none' }[shown.sec], shown.end,
        shown.sec === 'plan' || shown.sec === 'nq' ? shown.pickup : null])
  }
  assert.deepEqual(verifiedPlanning({ ...a, control: { ...a.current, state: { scope: { lane: 'docs' } } } }), answer)
  const read = withoutStarts(a, 'unknown')
  // The control says which view asks. Its filters do not matter, but a view from before is not this one, also on fresh pages.
  const { repository, grant, executor, epoch } = a.current, view = { repository, grant, executor, epoch }
  const filtered = { ...view, state: { scope: { lane: 'docs' } }, action: { type: 'filter', scope: { queueHeld: true } } } as const
  for (const source of [a, read]) {
    assert.deepEqual(verifiedPlanning({ ...source, control: filtered }), verifiedPlanning(source))
    for (const old of [{ epoch: 'previous' }, { grant: 'old' }, { executor: 'other' }, { repository: 'example/other' }])
      for (const control of [{ ...view, ...old }, { ...filtered, ...old }])
        assert.deepEqual(verifiedPlanning({ ...source, control }), { kind: 'unavailable' }, JSON.stringify(old))
  }
  for (const part of ['activity', 'tracker', 'order', 'queue'] as const)
    for (const change of [{ grant: 'old' }, { coverage: 'partial' }, { observedMs: a.asOfMs - a.maxAgeMs - 1 },
      { observedMs: a.asOfMs + 1 }, { epoch: 'previous' }, { generation: a.current.generation + 1 }])
      assert.deepEqual(verifiedPlanning({ ...read, [part]: { ...read[part], ...change } }), { kind: 'unavailable' })
  for (const launch of ['started', undefined]) assert.deepEqual(verifiedPlanning(withoutStarts(a, launch)), { kind: 'unavailable' })
  // A reopened ticket is another one, also if nobody can say whether the old one had a worker.
  for (const change of ['tracker', 'pin'] as const) {
    const reopened = structuredClone(read)
    if (change === 'pin') reopened.current!.members[1].generation = 'reopened'
    else reopened.tracker.data[1].generation = 'reopened'
    assert.deepEqual(verifiedPlanning(reopened), { kind: 'unavailable' }, change)
  }
  const claimed = structuredClone(a)
  claimed.tracker.data.find(row => row.lifecycle === 'Active')!.values.launch = 'unknown'
  assert.deepEqual([verifiedPlanning(claimed), verifiedPlanning({ ...a, current: null })], [{ kind: 'unavailable' }, { kind: 'unavailable' }])
})

test('a closed ticket with an unknown start says so and keeps its closure', async () => {
  const a = await fixture(), known = verifiedPlanning(a)
  assert.ok(known.kind === 'planning')
  const closed = (answer: ReturnType<typeof verifiedPlanning>) => answer.kind === 'planning' && answer.tickets.filter(row => row.closed)
  const was = closed(known)
  assert.ok(was && was.length === 1 && was[0].identity.id === '6' && was[0].closed)
  for (const [launch, activity, count] of [['unknown', 'unknown', 1], ['uncertain', 'unknown', 1], ['confirmed', null, 0], ['previous', null, 0], ['none', null, 0]] as const) {
    // Closed alone, and together with open tickets. Somebody can still work on a ticket that was closed.
    for (const source of [a, withoutStarts(a, 'unknown')]) {
      const read = structuredClone(source), open = source === a ? 0 : 6
      const row = read.tracker.data.find(row => row.lifecycle === 'Done')!
      Object.assign(row, { values: { ...row.values, launch } })
      const answer = verifiedPlanning(read)
      assert.ok(answer.kind === 'planning')
      assert.deepEqual(closed(answer), [{ ...was[0], activity, ready: null }], launch)
      assert.deepEqual(answer.unknownActivity, { open, closed: count }, launch)
    }
  }
})
