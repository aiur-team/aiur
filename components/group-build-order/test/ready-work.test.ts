// Which of four tickets can start, before and after the first one is done. The saved-plan reader and the analyzer are real and run together.
// The plan and the verified results are examples. Nothing is assigned or started.
import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeOrder, type Verified } from '../planner/analyzeOrder.ts'
import { readOrder } from '../planner/readOrder.ts'

type Link = { kind: string, from: string, to: string }
type Plan = { revision: string, tickets: object[], gates: object[], edges: Link[] }

/** As saved: full ticket IDs, short names in the edges, and remarks that prove nothing. The bell and the map change the same file. */
const saved: Plan = {
  revision: 'r1',
  tickets: [{ id: 'game/door' }, { id: 'game/sign' }, { id: 'game/bell', ready: true, done: ['door'] }, { id: 'game/map', wave: 1, ready: true }],
  gates: [{ key: 'artwork', open: true }],
  edges: [
    { kind: 'depends_on', from: 'bell', to: 'door' },
    { kind: 'gates', from: 'map', to: 'artwork' },
    { kind: 'serializes_with', from: 'map', to: 'bell' },
    { kind: 'suggested_after', from: 'sign', to: 'door' },
  ],
}
/** The next revision: the bell now also needs the sign and the gate. */
const revised: Plan = { ...saved, revision: 'r2', edges: [...saved.edges,
  { kind: 'depends_on', from: 'bell', to: 'sign' }, { kind: 'gates', from: 'bell', to: 'artwork' }] }
const overlap = [['game/bell', 'game/map']]

/** The same plan with every list, and both names of each pair, the other way round. */
const reversed = (plan: Plan): Plan => ({ ...plan, tickets: plan.tickets.toReversed(), gates: plan.gates.toReversed(),
  edges: plan.edges.toReversed().map(edge => edge.kind === 'serializes_with' ? { ...edge, from: edge.to, to: edge.from } : edge) })

/** Read the plan and analyze it, in both directions. */
function analyze(plan: Plan, verified?: Verified) {
  const [result, backwards] = [plan, reversed(plan)].map(input => {
    const before = structuredClone(input), order = readOrder(input)
    assert.ok(order.ok)
    const result = analyzeOrder(order.value, verified)
    assert.deepEqual(input, before)
    return result
  })
  assert.deepEqual(backwards, result)
  return result
}
/** What each ticket still waits for, and which ones cannot run together. */
function work(plan: Plan, checks: string[] = [], gates: string[] = []) {
  const result = analyze(plan, { revision: plan.revision, checks, gates })
  assert.ok(result.ok)
  const waits = (name: string) => result.holds.filter(({ ticket }) => ticket === 'game/' + name).map(({ kind, on }) => kind + ' ' + on)
  return { door: waits('door'), sign: waits('sign'), bell: waits('bell'), map: waits('map'), overlap: result.conflicts }
}

test('a finished prerequisite frees only the ticket that waited for it', () => {
  const first = { door: [], sign: [], bell: ['check game/door'], map: ['gate artwork'], overlap }
  assert.deepEqual(work(saved), first)
  assert.deepEqual(work(saved, ['game/door']), { ...first, bell: [] })
  // The gate is a decision of its own. It frees the map and not the bell.
  assert.deepEqual(work(saved, [], ['artwork']), { ...first, map: [] })
  // With both, nothing waits any more, and the bell and the map still cannot run together.
  assert.deepEqual(work(saved, ['game/door'], ['artwork']), { ...first, bell: [], map: [] })
  // Another finished ticket, a short name, or a result of the other kind frees nothing.
  for (const [checks, gates] of [[['game/sign']], [['door']], [['artwork']], [[], ['game/door']]]) assert.deepEqual(work(saved, checks, gates), first)
})

test('a place in the first wave does not mean that a ticket can start', () => {
  const result = analyze(saved)
  assert.ok(result.ok)
  // The control: a reader of the waves alone would also start the map, which waits for its gate.
  assert.deepEqual(result.waves, [['game/door', 'game/map', 'game/sign'], ['game/bell']])
  assert.deepEqual(result.holds.map(({ ticket }) => ticket), ['game/bell', 'game/map'])
})

test('a result of an earlier revision frees nothing in the next one', () => {
  // Both results were true for r1. The answer has no tickets at all, so nobody can read a free one from it.
  const earlier = { revision: 'r1', checks: ['game/door', 'game/sign'], gates: ['artwork'] }
  assert.deepEqual(analyze(revised, earlier), { ok: false, path: 'verified.revision', message: 'Stale revision' })
  const next = { door: [], sign: [], bell: ['check game/door', 'check game/sign', 'gate artwork'], map: ['gate artwork'], overlap }
  assert.deepEqual(work(revised), next)
  // Verified again for r2, the door clears its own hold. The sign clears the new one, and the gate stays.
  assert.deepEqual(work(revised, ['game/door']), { ...next, bell: ['check game/sign', 'gate artwork'] })
  assert.deepEqual(work(revised, ['game/door', 'game/sign']), { ...next, bell: ['gate artwork'] })
})
