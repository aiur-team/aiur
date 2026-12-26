// The exporter is a local fixture. The recorder and Analytics are real.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { observe, type Store } from './src/observe.ts'
import { measure, type Fact } from '../group-delivery/src/measure.ts'

for (const [first, other] of [[70, 20], [20, 70]]) {
  test('Telemetry to Analytics withholds disputed times even when ' + first + ' ms arrives first', () => {
    const store: Store = new Map()
    const scope = ['factory', 'demo', 'v1'] as const
    const record = (seq: number, kind: 'created' | 'merged', at: number, ref: string, revision = 1) => observe({
      scope: { project: scope[1], run: 'delivery', attempt: 'build' }, source: 'tracker',
      epoch: 'branch', seq, revision, kind, occurredMs: at,
      bytes: Buffer.from(JSON.stringify([kind, at])), dataRef: ref,
    }, store)

    assert.equal(record(1, 'created', 5, 'start'), 'inserted')
    assert.equal(record(1, 'created', 10, 'correction', 2), 'superseded')
    assert.equal(record(2, 'merged', first, 'end'), 'inserted')
    assert.equal(record(2, 'merged', first, 'mirror'), 'duplicate')

    const facts: Fact[] = []
    for (const [source, history] of store) {
      const { kind, occurredMs } = history.at(-1)!
      assert(kind === 'created' || kind === 'merged')
      assert(occurredMs !== null)
      facts.push({ scope, subject: 'change', kind, source, occurredMs, observedMs: 90 })
    }
    function delivery() {
      const query = { scope, facts, fromMs: 0, untilMs: 100,
        evidenceDigest: createHash('sha256').update(JSON.stringify(facts)).digest('hex'),
        definitions: [{ id: 'delivery-speed/creation_to_final_merge', version: 1 }] }
      assert.equal(measure(query, () => false), 'forbidden')
      const report = measure(query, requested => requested === scope)
      assert(typeof report === 'object')
      return report
    }

    const before = delivery()
    assert.equal(before.rows[0].observed, 1)
    assert.equal(before.rows[0].value, first - 10)
    assert.deepEqual(before.gaps, [])

    const status = record(2, 'merged', other, 'conflict')
    assert.equal(status, 'conflict')
    // Carry the rejected observation under the same identity in this export.
    // Reading only the accepted store again would silently lose the conflict.
    const original = facts.find(fact => fact.kind === 'merged')!
    if (status === 'conflict') facts.push({ ...original, occurredMs: other })
    const disputed = delivery()
    assert.equal(disputed.rows[0].value, null)
    assert.equal(disputed.rows[0].observed, 0)
    assert(disputed.gaps.some(gap => gap.includes('conflicting record')))
  })
}
