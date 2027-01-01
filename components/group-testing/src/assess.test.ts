import assert from 'node:assert/strict'
import test from 'node:test'
import { assess, type CaseId, type Observation } from './assess.ts'

const g1: CaseId = { operation: 'status', environment: 'G1', kind: 'live', checkRef: 'approved' }
const g2 = { ...g1, environment: 'G2' }
const pass: Observation = {
  observationId: 'O1', id: g1, digest: 'D', producer: 'ci', attempt: 'a', result: 'pass', evidence: 'report',
}
function report(observations: Observation[], required = [g1, g2]) {
  const result = assess({ digest: 'D', required, observations })
  assert.notEqual(result, 'invalid_evidence')
  if (typeof result === 'string') assert.fail(result)
  return result
}

test('standalone snapshot keeps skipped or undiscovered gateways unverified', () => {
  const local = { ...g1, environment: 'local', kind: 'fixture' } as const
  const skip = { ...pass, observationId: 'skip', id: g2, result: 'skipped', evidence: 'offline' } as const
  const previous = { ...pass, observationId: 'old', id: g2, digest: 'previous' }
  const result = report([{ ...pass, id: local }, skip, previous], [local, g2])
  assert.deepEqual(result.passed, [local])
  assert.deepEqual(result.unverified, [g2])
  assert.deepEqual(result.history, [{ ...pass, id: local }, skip])
  assert.deepEqual(report([pass]).unverified, [g2])
})

test('deduplicate observations, reject contradictions and empty selections', () => {
  const fixture = { ...pass, observationId: 'fixture', id: { ...g2, kind: 'fixture' } } as const
  const result = report([pass, { ...pass }, fixture])
  assert.deepEqual(result.passed, [g1])
  assert.deepEqual(result.failed, [])
  assert.deepEqual(result.unverified, [g2])
  assert.equal(result.history.length, 1)
  assert.equal(assess({ digest: 'D', required: [], observations: [] }), 'invalid_evidence')
  assert.equal(assess({ digest: 'D', required: [g1], observations: [pass, { ...pass, result: 'fail' }] }),
    'invalid_evidence')
})

test('a repeat or a changed copy is recognised after other reports arrive', () => {
  const first = { ...pass, order: 1 }, second = { ...pass, observationId: 'O2', attempt: 'b', order: 2 }
  const between = report([first, second, { ...first }], [g1])
  assert.deepEqual(between.passed, [g1])
  assert.deepEqual(between.history, [first, second])
  assert.equal(assess({ digest: 'D', required: [g1], observations: [first, second, { ...first, result: 'fail' }] }), 'invalid_evidence')
})

test('a separate ordered rerun resolves failure while preserving its evidence', () => {
  const fail = { ...pass, result: 'fail', order: 1 } as const
  const retry = { ...pass, observationId: 'O2', attempt: 'b', evidence: 'new', order: 2 }
  assert.deepEqual(report([fail, { ...retry, digest: 'old' }]).failed, [g1])
  const result = report([retry, fail])
  assert.deepEqual(result.passed, [g1])
  assert.ok(result.history.includes(fail))
  assert.deepEqual(report([fail, { ...retry, order: 1 }]).unverified, [g1, g2])
})

test('one report per producer and attempt across the full case history', () => {
  const a = { ...pass, order: 1 }
  const b = { ...pass, observationId: 'O2', order: 2 }
  const c = { ...pass, observationId: 'O3', attempt: 'new', order: 3 }
  assert.deepEqual(report([c, b, a], [g1]).unverified, [g1])
  assert.deepEqual(report([a, { ...a }, c], [g1]).passed, [g1])
  assert.deepEqual(report([a, { ...b, producer: 'local' }, c], [g1]).passed, [g1])
})

test('an unapproved checker or a model cannot prove live delivery', () => {
  const model = { ...g1, kind: 'model' } as const
  const result = report([{ ...pass, id: model },
    { ...pass, observationId: 'weak', id: { ...g1, checkRef: 'weaker' } }], [model, g1])
  assert.deepEqual(result.passed, [model])
  assert.deepEqual(result.unverified, [g1])
})
