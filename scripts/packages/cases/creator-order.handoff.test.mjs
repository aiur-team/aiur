import assert from 'node:assert/strict'
import test from 'node:test'
import { compareOrder, summarizePrerequisites } from '@aiur/group-build-order/compareOrder'
import { read } from '@aiur/group-tracker/tracker'

test('creator order preserves rank while the tracker and delivery evidence disagree', async t => {
  const pin = { project: 'studio', revision: 'r2', grant: 'g1' }
  const viewer = { ...pin, readable: ['10', '11'], asOfMs: 100, maxAgeMs: 10 }
  // The host supplies this synthetic tracker page and checks its revision.
  const target = { provider: 'fixture', instance: 'offline', project: pin.project, nativeId: '11', fields: [] }
  const fetchPage = t.mock.fn(async request => ({
    ...request, revision: 'r2', generation: '42', state: 'closed', values: {},
  }))
  const page = await read(target, fetchPage)
  assert.equal(page.kind, 'ok')
  assert.equal(page.revision, pin.revision)
  const ten = { id: '10', rank: 1, needs: ['11'] }
  const eleven = { id: target.nativeId, rank: 2, needs: [], closed: page.lifecycle === 'Done' }
  const snapshot = { ...pin, observedMs: 90, rows: [eleven, ten] }
  // The host supplies its existing authorized view. Switching back needs no second planner.
  const host = { viewer, snapshot, original: { ticketIds: ['10', '11'] } }
  const before = structuredClone(host)
  const compare = t.mock.fn(compareOrder)
  function show(enabled, current) {
    if (!current) return { kind: 'denied' }
    if (!enabled) return current.original
    return compare(current.snapshot, current.viewer)
  }
  const result = show(true, host)
  assert.equal(result.kind, 'compared')
  assert.deepEqual(result.counts, { input: 2, output: 2 })
  assert.deepEqual(result.rows.map(({ id, rank }) => [id, rank]), [['10', 1], ['11', 2]])
  assert.deepEqual(result.waves, [['11'], ['10']])
  assert.deepEqual(result.conflicts, [{ ticket: '10', on: '11', reason: 'prerequisite ranked later' }])
  assert.deepEqual(result.holds, [{ ticket: '10', on: '11', reason: 'closed without landing evidence' }])
  assert.equal(result.rows[1].delivery, 'unknown')

  assert.equal(compare.mock.callCount(), 1)
  assert.deepEqual(show(false, host), before.original)
  assert.equal(compare.mock.callCount(), 1)
  assert.deepEqual(show(true, host), result)
  assert.equal(compare.mock.callCount(), 2)
  for (const enabled of [true, false]) assert.deepEqual(show(enabled, null), { kind: 'denied' })
  assert.equal(compare.mock.callCount(), 2)
  assert.deepEqual(host, before)

  // Simulated host proofs for this issue on main. PR 21 landed as A and shipped before reopening event 42.
  const previous = { ...pin, revision: 'r0', observedMs: 90, landed: ['11'], live: ['11'] }
  const proofs = new Map([['created', previous]])
  const published = { ...snapshot, revision: 'r0', evidence: proofs.get('created') }
  const earlier = { ...viewer, revision: 'r0' }
  assert.equal(compareOrder(published, earlier).rows[1].delivery, 'live')
  const stale = compareOrder(published, { ...earlier, asOfMs: 106 })
  assert.equal(stale.stale, true)
  assert.equal(stale.rows[1].delivery, 'unknown')
  assert.deepEqual(compareOrder(published, { ...earlier, grant: 'g2' }), { kind: 'denied' })
  assert.deepEqual(compareOrder({ ...snapshot, evidence: previous }, viewer), { kind: 'denied' })

  assert.equal(page.generation, '42')
  const open = { ...snapshot, revision: 'r1', rows: [{ ...eleven, closed: false }, ten],
    evidence: proofs.get(page.generation) }
  const reopened = compareOrder(open, { ...viewer, revision: 'r1' })
  assert.equal(reopened.rows[1].delivery, 'unknown')
  assert.deepEqual(reopened.holds, [{ ticket: '10', on: '11', reason: 'unverified' }])
  assert.equal(summarizePrerequisites(reopened).groups[0].kind, 'open')

  const manual = compareOrder({ ...snapshot, evidence: proofs.get(page.generation) }, viewer)
  assert.deepEqual(manual, result)
  assert.equal(summarizePrerequisites(manual).groups[0].kind, 'unconfirmed')

  // Missing or ambiguous history, or a different target, gives the host no verified IDs.
  const unconfirmed = { ...pin, observedMs: 95, landed: [], live: [] }
  assert.deepEqual(compareOrder({ ...snapshot, evidence: unconfirmed }, viewer), { ...result, evidenceObservedMs: 95 })
  // Negative control. Counting any linked merge at manual close loses the hold.
  const shortcut = compareOrder({ ...snapshot, evidence: { ...unconfirmed, landed: previous.landed } }, viewer)
  assert.equal(shortcut.rows[1].delivery, 'landed')
  assert.deepEqual(shortcut.holds, [])

  // Alternative close after event 42. PR 22 landed as B on main, with no deployment proof for B.
  proofs.set('42', { ...unconfirmed, landed: ['11'] })
  const evidence = proofs.get(page.generation)
  const landed = compareOrder({ ...snapshot, evidence }, viewer)
  assert.deepEqual(landed.rows[1], { ...result.rows[1], delivery: 'landed' })
  assert.deepEqual(landed.holds, [])
  assert.deepEqual(landed.conflicts, result.conflicts)

  const missing = compareOrder({ ...snapshot, rows: [ten] }, viewer)
  assert.deepEqual(missing.holds, [{ ticket: '10', on: '11', reason: 'missing prerequisite' }])
  assert.equal(missing.waves, null)
  const scoped = { ...viewer, readable: [...viewer.readable, 'team/11', '12', '13'] }
  const extra = { id: 'team/11', rank: 2, needs: [] }
  const exact = compareOrder({ ...snapshot, rows: [ten, extra, eleven],
    evidence: { ...evidence, landed: [extra.id] } }, scoped)
  assert.equal(exact.kind, 'compared')
  assert.deepEqual(exact.holds, result.holds)
  const loop = compareOrder({ ...snapshot, rows: [ten, { ...eleven, needs: ['10'] }, extra,
    { id: '12', rank: 3, needs: ['13'] }, { id: '13', rank: 4, needs: [], closed: true }] }, scoped)
  assert.equal(loop.kind, 'cycle')
  assert.deepEqual(loop.cycle, ['10', '11', '10'])
  assert.equal(loop.waves, null)
  assert.deepEqual(loop.holds.find(hold => hold.ticket === '12'),
    { ticket: '12', on: '13', reason: 'closed without landing evidence' })
  const cycle = summarizePrerequisites(loop)
  assert.equal(cycle.kind, 'cycle')
  assert.deepEqual(cycle.groups.map(({ kind, items }) => [kind, items]), [
    ['unknown', [{ ticket: '11', on: '10' }]],
    ['unconfirmed', [{ ticket: '10', on: '11' }, { ticket: '12', on: '13' }]],
  ])

  const mixed = { ...snapshot, rows: [
    { ...ten, needs: ['11', '12', 'team/11', 'private'] }, eleven, { ...extra, closed: false },
  ] }
  const raw = compareOrder(mixed, scoped)
  const saved = structuredClone(raw)
  assert.deepEqual(summarizePrerequisites(raw).groups, [
    { kind: 'open', label: 'Open prerequisite', items: [{ ticket: '10', on: 'team/11' }] },
    { kind: 'outside', label: 'Prerequisite outside this list', items: [{ ticket: '10' }] },
    { kind: 'unconfirmed', label: 'Landing unconfirmed', items: [{ ticket: '10', on: '11' }] },
  ])
  assert.deepEqual(raw, saved)
  assert.equal(raw.holds.length, 4)
  const expired = summarizePrerequisites(compareOrder(mixed, { ...scoped, asOfMs: 101 }))
  assert.deepEqual(expired.groups.map(group => group.kind), ['stale', 'outside'])
  assert.deepEqual(summarizePrerequisites(compareOrder(mixed, null)), { kind: 'denied' })
  assert.equal(fetchPage.mock.callCount(), 1)
})
