// A trusted local export connects the real recorder and Analytics. Times are
// fixture milliseconds. There is no provider, hosted log or performance claim.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { observe, type Store } from './src/observe.ts'
import { measure, type Fact } from '../group-delivery/src/measure.ts'

test('A mirrored lifecycle reaches Analytics once. A conflicting replay cannot move a merge earlier.', () => {
  const store: Store = new Map()
  const scope = ['factory', 'demo', 'v1'] as const
  const record = (seq: number, kind: 'created' | 'merged', at: number, ref: string) => observe({
    scope: { project: scope[1], run: 'delivery', attempt: 'build' }, source: 'tracker',
    epoch: 'branch', seq, revision: 1, kind, occurredMs: at,
    bytes: Buffer.from(JSON.stringify([kind, at])), dataRef: ref,
  }, store)

  assert.equal(record(1, 'created', 10, 'start'), 'inserted')
  assert.equal(record(2, 'merged', 70, 'end'), 'inserted')
  assert.equal(record(2, 'merged', 70, 'mirror'), 'duplicate')
  assert.equal(record(2, 'merged', 20, 'conflict'), 'conflict')

  const facts: Fact[] = []
  for (const [source, history] of store) {
    const { kind, occurredMs } = history[0]
    assert(kind === 'created' || kind === 'merged')
    assert(occurredMs !== null)
    facts.push({ scope, subject: 'change', kind, source, occurredMs, observedMs: 90 })
  }
  const query = { scope, facts, fromMs: 0, untilMs: 100,
    evidenceDigest: createHash('sha256').update(JSON.stringify([...store])).digest('hex'),
    definitions: [{ id: 'delivery-speed/creation_to_final_merge', version: 1 }] }
  assert.equal(measure(query, () => false), 'forbidden')
  const report = measure(query, requested => requested === scope)
  assert(typeof report === 'object')
  assert.equal(report.rows[0].observed, 1)
  assert.equal(report.rows[0].value, 60)
  assert.deepEqual(report.gaps, [])
})
