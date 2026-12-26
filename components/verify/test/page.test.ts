import assert from 'node:assert/strict'
import test from 'node:test'
import { readProofs, verifyPage } from '../src/page.ts'
const scope = { actor: 'owner', account: 'alpha', project: 'game', repository: 'studio/game', grantRevision: 'r1' }
const proof = {
  id: 'flight', view: 'history', subject: 'Workers', rule: 'Start once', status: 'passed', kind: 'model', method: 'model',
  reason: 'Checked', assumptions: 'Two readers', bounds: 'One submission', outside: 'Longer histories',
  checker: 'TLC', checked: 15, digest: 'subject-v1',
  trace: { start: 'Submitted', decision: 'No reply', checked: ['Observe', 'One start', 'Wait for the receipt.'],
    challenge: ['Retry', 'Two starts', 'The old request can still arrive.'] },
}
test('the Verify slot uses the scoped snapshot and exposes a stable selection', () => {
  assert.deepEqual([verifyPage.id, verifyPage.slot], ['verify', 'page'])
  const value = { scope, proofs: [proof] }
  const shown = readProofs(scope, value)
  assert.deepEqual(shown, [proof])
  assert.deepEqual(readProofs(scope, { ...value, proofs: [] }), [])
  for (const key of [...Object.keys(scope), 'instance']) {
    const stale = { ...scope, [key]: 'other' }
    assert.equal(readProofs(scope, { ...value, scope: stale }), null, key)
  }
  assert.equal(readProofs({ ...scope, grantRevision: '' }, value), null)
  assert.equal(readProofs(scope, { ...value, proofs: [proof, proof] }), null)
  for (const change of [{ id: '../secret' }, { view: 'unknown' }, { view: 'pr' }, { method: 'unsupported' }, { view: undefined }, { status: 'completed' }, { checked: -1 }, { trace: {} },
    { rule: '' }, { kind: 'theorem' }, { trace: { ...proof.trace, checked: ['yes'] } }]) {
    assert.equal(readProofs(scope, { ...value, proofs: [{ ...proof, ...change }] }), null)
  }
  assert.notEqual(shown![0].trace, proof.trace)
  const change = { previous: 'a'.repeat(40), current: 'b'.repeat(40), summary: 'Requires both grants' }
  const review = { ...proof, view: 'pr', change }
  assert.deepEqual(readProofs(scope, { scope, proofs: [review] }), [review])
  for (const invalid of [{ warning: 'No witness' }, { change: { ...change, current: 'javascript:run()' } }]) {
    assert.equal(readProofs(scope, { scope, proofs: [{ ...review, ...invalid }] }), null)
  }
  const gap = { ...review, status: 'unverified', warning: 'No witness' }
  assert.equal(readProofs(scope, { scope, proofs: [gap] })?.[0].warning, 'No witness')
})

test('public examples are valid records. A reported failure must stay distinct from a hypothetical one', async () => {
  const { readFileSync } = await import('node:fs')
  const proofs = JSON.parse(readFileSync(new URL('../examples/public.json',import.meta.url),'utf8'))
  const samples = readProofs(scope, { scope, proofs })!
  assert.deepEqual(samples.map(s => s.subject), ['Runner','Setup','Events','Ownership','PR review'])
  const failure = { input: 'resume', expected: 'wait', actual: 'retry' }
  const bad = { ...proof, status: 'failed', failure }
  assert.deepEqual(readProofs(scope, { scope, proofs: [bad] })?.[0].failure, failure)
  for (const change of [{ status: 'passed' }, { failure: { ...failure, actual: 'wait' } }, { failure: {} }]) {
    assert.equal(readProofs(scope, { scope, proofs: [{ ...bad, ...change }] }), null)
  }
})
