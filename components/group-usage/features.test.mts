// Synthetic usage snapshots. No account is queried. Only complete totals feed the token metric.
import assert from 'node:assert/strict'
import test from 'node:test'
import { usage } from './ticket.ts'
import { measure, type Fact } from '../group-delivery/src/measure.ts'

test('Token totals distinguish zero usage from an incomplete ledger and preserve per-ticket coverage', () => {
  const rows = [
    { input: 0, output: 0, gaps: [] },
    { input: 320, output: 80, gaps: [] },
    { input: 10, output: 40, gaps: ['worker disconnected'] },
  ]
  const fixture = { id: 'repo', compacted: false,
    index: new Map(rows.map((_, i) => ['T' + i, 'id' + i])), cells: new Map(rows.map((row, i) => ['id' + i, row])) }
  const resolve = () => fixture
  const scope = ['factory', 'repo', 'v1'] as const
  const metric = { id: 'usage/tokens-per-ticket', unit: 'count', version: 1 } as const
  const facts = rows.map((_, i): Fact => {
    const input = { owner: 'org', repository: 'project', identifier: 'T' + i, snapshot: 's1' }
    assert.equal(usage.ticket(input, { resolve, permits: () => false }), 'forbidden')
    const entry = usage.ticket(input, { resolve, permits: id => id === scope[1] })
    assert.ok(typeof entry === 'object')
    const tokens = entry.totals.tokens
    return { ...metric, scope, kind: 'sample', subject: entry.ticket.id, source: entry.snapshot + '/' + entry.ticket.id,
      occurredMs: 5, observedMs: 5, value: entry.coverage.complete ? tokens.input + tokens.output : null }
  })
  const report = measure({ scope, fromMs: 0, untilMs: 10, evidenceDigest: 's1', definitions: [metric], facts },
    s => s[0] === 'factory' && s[1] === 'repo')
  assert.ok(typeof report === 'object')
  assert.deepEqual(report.rows, [{ ...metric, eligible: 3, observed: 2, value: 200 }])
  assert.ok(report.gaps.length > 0)
})
