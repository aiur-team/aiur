import test from 'node:test'
import assert from 'node:assert/strict'
import { readOrder } from './readOrder.ts'

const dependency = { kind: 'depends_on', from: 'B', to: 'A' }
const gate = { kind: 'gates', from: 'B', to: 'G' }
const saved = {
  revision: 'r7', tickets: [{ id: 'A' }, { id: 'B' }],
  gates: [{ key: 'G' }], edges: [dependency, gate],
}

function rejectsAt(input: unknown, path: string) {
  const result = readOrder(input)
  assert.equal(result.ok, false)
  assert.equal(result.path, path)
}

test('the viewer receives only resolved ticket and gate edges', () => {
  const result = readOrder(saved)
  assert.equal(result.ok, true)
  assert.equal(result.value.revision, 'r7')
  assert.deepEqual(result.value.edges, saved.edges)
  rejectsAt({ ...saved, gates: [] }, 'edges[1].to')
  rejectsAt({ ...saved, edges: [{ ...dependency, to: 'G' }] }, 'edges[0].to')
  rejectsAt({ ...saved, edges: [{ ...gate, from: 'G' }] }, 'edges[0].from')
  rejectsAt({ ...saved, edges: [{ ...gate, kind: 'launch' }] }, 'edges[0].kind')
})

test('qualified issue wins only when explicitly named, even with a matching plan node', () => {
  const tickets = [{ id: 'B' }, { id: 'repo-a/42', kind: 'issue' },
    { id: 'repo-b/42', kind: 'issue' }, { id: '42', kind: 'plan' }]
  const graph = { ...saved, tickets, edges: [{ ...dependency, to: 'repo-b/42' }] }
  const result = readOrder(graph)
  assert.equal(result.ok, true)
  assert.equal(result.value.edges[0].to, 'repo-b/42')
  rejectsAt({ ...graph, edges: [gate, { ...dependency, to: '42' }] }, 'edges[1].to')
  rejectsAt({ ...graph, tickets: [...tickets, tickets[1]] }, 'tickets[4].id')
})

test('hierarchy preserves roles regardless of order and advice conveys no authority', () => {
  const explicit = ['design', 'audio', 'code', 'image', 'review']
  const tickets = [
    { id: 'F', roles: { explicit: ['builder'] } },
    { id: 'D', roles: { explicit, suggested: ['designer', 'audio'] },
      suggestedSkill: 'mixing', effort: 'high', tools: ['publish'] },
  ]
  const contains = { kind: 'contains', from: 'F', to: 'D' }
  for (const order of [tickets, [...tickets].reverse()]) {
    const result = readOrder({ ...saved, tickets: order, edges: [contains] })
    assert.equal(result.ok, true)
    assert.deepEqual(result.value.tickets.find(t => t.id === 'D'), {
      id: 'D', roles: { explicit, inherited: ['builder'], suggested: ['designer', 'audio'] },
    })
  }
  rejectsAt({ ...saved, tickets, edges: [contains, { ...contains, from: 'D', to: 'F' }] }, 'edges[1]')
})

test('soft links do not form a hard cycle or supply undeclared tickets', () => {
  const back = { kind: 'suggested_after', from: 'A', to: 'B' }
  const edges = [dependency, back]
  const result = readOrder({ ...saved, edges })
  assert.equal(result.ok, true)
  assert.deepEqual(result.value.edges, edges)
  rejectsAt({ ...saved, tickets: [{ id: 'B' }], edges }, 'edges[0].to')
  const cycle = readOrder({ ...saved, edges: [dependency, { ...back, kind: 'depends_on' }] })
  assert.equal(cycle.ok, false)
  assert.deepEqual(cycle.cycle, ['B', 'A', 'B'])
})

test('malformed saved data fails at its source', () => {
  rejectsAt(null, '$')
  rejectsAt({ ...saved, tickets: [{ id: 'A', roles: { explicit: [null] } }] }, 'tickets[0].roles.explicit[0]')
  rejectsAt({ ...saved, gates: [{ key: 'A' }] }, 'gates[0].key')
  rejectsAt({ ...saved, edges: [null] }, 'edges[0]')
})
