import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeOrder, type Order, type Verified } from './analyzeOrder.ts'
import { readOrder } from './readOrder.ts'

type Edge = [string, Order['edges'][number]['kind'], string]
const plan = (tickets: string[], links: Edge[], gates: string[] = []): Order => ({
  revision: 'r1', tickets: tickets.map(id => ({ id })), gates: gates.map(key => ({ key })), edges: links.map(([from, kind, to]) => ({ from, kind, to })),
})
const reversed = (order: Order): Order =>
  ({ ...order, tickets: [...order.tickets].reverse(), gates: [...order.gates].reverse(), edges: [...order.edges].reverse() })
// Every result must be the same when the file lists its rows backwards.
function analyze(order: Order, verified?: Verified) {
  const result = analyzeOrder(order, verified)
  assert.deepEqual(analyzeOrder(reversed(order), verified), result)
  return result
}
function shape(order: Order) {
  const result = analyze(order)
  assert.equal(result.ok, true)
  return { waves: result.waves, path: result.criticalPath }
}

const example: Edge[] = [['B', 'suggested_after', 'A'], ['C', 'serializes_with', 'A'], ['D', 'depends_on', 'A']]

test('only hard dependencies form waves and a hard cycle returns its own path', () => {
  const saved = readOrder(plan(['A', 'B', 'C', 'D'], example))
  assert.equal(saved.ok, true)
  assert.deepEqual(analyze(saved.value), {
    ok: true, revision: 'r1', waves: [['A', 'B', 'C'], ['D']], criticalPath: ['A', 'D'],
    conflicts: [['A', 'C']], holds: [{ ticket: 'D', on: 'A', kind: 'check' }],
  })
  assert.deepEqual(analyze(plan(['A', 'B', 'C', 'D'], [...example, ['A', 'depends_on', 'D']])),
    { ok: false, path: 'edges', message: 'Cycle', cycle: ['A', 'D', 'A'] })
})

test('the longest route sets the wave and mutual suggestions change nothing', () => {
  const links: Edge[] = [['D', 'depends_on', 'B'], ['D', 'depends_on', 'C'], ['B', 'depends_on', 'A'],
    ['A', 'suggested_after', 'C'], ['C', 'suggested_after', 'A']]
  const expected = { waves: [['A', 'C'], ['B'], ['D']], path: ['A', 'B', 'D'] }
  assert.deepEqual(shape(plan(['A', 'B', 'C', 'D'], links)), expected)
  assert.deepEqual(shape(plan(['A', 'B', 'C', 'D'], [...links, ...links])), expected)
})

test('wiring waits for Controls and the Flight fixture until a proposed edge closes a loop', () => {
  const tickets = ['controls', 'flight-fixture', 'music', 'wiring']
  const links: Edge[] = [['wiring', 'depends_on', 'controls'], ['wiring', 'depends_on', 'flight-fixture']]
  const expected = { waves: [['controls', 'flight-fixture', 'music'], ['wiring']], path: ['controls', 'wiring'] }
  assert.deepEqual(shape(plan(tickets, links)), expected)
  assert.deepEqual(shape(plan(tickets, [...links, ['flight-fixture', 'suggested_after', 'controls']])), expected)
  const looped = analyze(plan(tickets, [...links, ['controls', 'depends_on', 'wiring']]))
  assert.ok(!looped.ok && 'cycle' in looped)
  assert.deepEqual(looped.cycle, ['controls', 'wiring', 'controls'])
  assert.equal('waves' in looped, false)
  // Removing the proposed edge restores the plan.
  assert.deepEqual(shape(plan(tickets, links)), expected)
  assert.deepEqual(shape(plan(tickets, links.slice(1))).waves, expected.waves, 'the other hard edge still holds wiring')
})

test('a cycle path uses only edges that exist, even beside another loop', () => {
  for (const [links, cycle] of [
    [[['A', 'depends_on', 'B'], ['B', 'depends_on', 'A'], ['B', 'depends_on', 'C'], ['C', 'depends_on', 'B']], ['A', 'B', 'A']],
    // A only leads into the loop, and the loop is reached at D before B.
    [[['A', 'depends_on', 'D'], ['D', 'depends_on', 'B'], ['B', 'depends_on', 'C'], ['C', 'depends_on', 'D'], ['D', 'depends_on', '0']], ['B', 'C', 'D', 'B']],
    [[['A', 'depends_on', 'A']], ['A', 'A']],
  ] as [Edge[], string[]][]) {
    const result = analyze(plan(['0', 'A', 'B', 'C', 'D'], links))
    assert.ok(!result.ok && 'cycle' in result)
    assert.deepEqual(result.cycle, cycle)
  }
})

test('holds clear only on results verified at this revision and never move a wave', () => {
  const order = plan(['A', 'B', 'C'], [['B', 'depends_on', 'A'], ['B', 'gates', 'review'], ['A', 'gates', 'budget'], ['B', 'gates', 'review'],
    ['C', 'serializes_with', 'B'], ['B', 'serializes_with', 'C'], ['C', 'serializes_with', 'A']], ['budget', 'review'])
  const first = analyze(order)
  assert.ok(first.ok)
  assert.deepEqual(first.holds, [{ ticket: 'A', on: 'budget', kind: 'gate' }, { ticket: 'B', on: 'A', kind: 'check' }, { ticket: 'B', on: 'review', kind: 'gate' }])
  assert.deepEqual(first.conflicts, [['A', 'C'], ['B', 'C']])
  const later = analyze(order, { revision: 'r1', checks: ['A'], gates: ['budget'] })
  assert.ok(later.ok)
  assert.deepEqual(later.holds, [{ ticket: 'B', on: 'review', kind: 'gate' }])
  assert.deepEqual([later.waves, later.criticalPath], [first.waves, first.criticalPath])
  assert.deepEqual(analyze(order, { revision: 'r0', checks: ['A'], gates: [] }), { ok: false, path: 'verified.revision', message: 'Stale revision' })
})

test('ties use the smallest ID and an empty or broken plan is explicit', () => {
  assert.deepEqual(shape(plan(['b', 'a', 'B', 'z', 'y'], [['z', 'depends_on', 'b'], ['z', 'depends_on', 'a'], ['y', 'depends_on', 'b'], ['y', 'depends_on', 'a']])),
    { waves: [['B', 'a', 'b'], ['y', 'z']], path: ['a', 'y'] })
  assert.deepEqual(shape(plan([], [])), { waves: [], path: [] })
  // The contains link would create a loop if it counted as a dependency.
  assert.deepEqual(shape(plan(['A', 'B'], [['B', 'depends_on', 'A'], ['A', 'contains', 'B']])).waves, [['A'], ['B']])
  for (const [link, path] of [[['X', 'depends_on', 'A'], 'edges[0].from'], [['A', 'depends_on', 'X'], 'edges[0].to'],
    [['A', 'depends_on', 'G'], 'edges[0].to'], [['A', 'gates', 'A'], 'edges[0].to']] as [Edge, string][]) {
    const result = analyzeOrder(plan(['A'], [link], ['G']))
    assert.ok(!result.ok)
    assert.equal(result.path, path)
  }
})
