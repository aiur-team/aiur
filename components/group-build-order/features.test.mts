// Read the checked-in build graph, then try to start the first Runner consumer.
// The plan is real. Completion receipts and permission to start are examples only.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { readOrder } from './planner/readOrder.ts'
import { analyzeOrder } from './planner/analyzeOrder.ts'
import { decide } from '../group-tickets/src/decide.ts'

test('The saved V1 waves agree with the planner. A missing prerequisite still holds an early ticket.', () => {
  const file = '../../docs/research/2026-12-15-aiur-v1-component-review/implementation/graph.json'
  const bytes = readFileSync(new URL(file, import.meta.url))
  const revision = createHash('sha256').update(bytes).digest('hex')
  const tickets: { id: string, phase: number, depends_on: string[] }[] = JSON.parse(bytes.toString()).tickets
  const edges = tickets.flatMap(t => t.depends_on.map(to => ({ kind: 'depends_on', from: t.id, to })))
  const order = readOrder({ revision, tickets: tickets.map(({ id }) => ({ id })), edges, gates: [] })
  assert.equal(order.ok, true)
  const initial = analyzeOrder(order.value)
  assert.equal(initial.ok, true)
  for (const { id, phase } of tickets) assert.ok(initial.waves[phase - 1]?.includes(id), id)
  assert.equal(analyzeOrder(order.value, { revision: 'old', checks: ['V1-01-B'], gates: [] }).ok, false)

  const ticket = tickets.find(t => t.id === 'V1-01-D')
  assert.ok(ticket && ticket.depends_on.length >= 2)
  const next = (checks: string[]) => {
    const current = analyzeOrder(order.value, { revision, checks, gates: [] })
    assert.equal(current.ok, true)
    const pending = current.holds.filter(h => h.ticket === ticket.id).map(h => h.on)
    const prerequisites = ticket.depends_on.map(id => ({ id, delivered: !pending.includes(id) }))
    return decide({ ref: ticket.id, revision, scope: 'local', generation: '1', atMs: 100,
      evidence: { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'free',
        ready: true, automatic: true, granted: true, competingOffer: false, labels: [], children: [], prs: [],
        proof: null, steps: [{ id: 'consumer', prerequisiteCoverage: 'complete', prerequisites }] } }).action
  }
  assert.equal(next(ticket.depends_on.slice(1)), 'none')
  assert.equal(next(ticket.depends_on), 'start')
})
