// Synthetic review cases. No account store, session control or provider I/O.
import assert from 'node:assert/strict'
import test from 'node:test'

const home = { id: 'personal', generation: 2 }
const work = { id: 'work', generation: 3 }
const matches = (expected, actual) => Boolean(actual?.id && actual.id === expected.id &&
  actual.generation === expected.generation)

test('a stale launch, login cancellation or wrong recipient cannot retire the source', () => {
  const canClose = ({ source, target, answer, decision }) =>
    source === 'original' && matches(work, target) && answer === 'verified reply' && decision === 'close original'
  const valid = { source: 'original', target: work, answer: 'verified reply', decision: 'close original' }
  assert(canClose(valid))
  for (const change of [
    { source: 'reused window' }, { target: undefined }, { target: home },
    { target: { ...work, generation: 4 } }, { answer: 'exit 0' }, { answer: 'started' },
    { answer: 'timeout' }, { decision: undefined }, { decision: 'keep both' }
  ]) assert(!canClose({ ...valid, ...change }))
})

test('one approved source read never implies a grant to write', () => {
  const eligible = ({ from, to, approved, selfContained, createReceipt, update, match }) =>
    matches(home, from) && matches(work, to) && from.id !== to.id && approved && selfContained &&
    (update ? match === 'expected destination revision' : createReceipt)
  const copy = { from: home, to: work, approved: true, selfContained: true, createReceipt: true }
  assert(eligible(copy))
  assert(eligible({ ...copy, update: true, match: 'expected destination revision' }))
  for (const change of [
    { from: undefined }, { to: undefined }, { to: { ...home, alias: 'office' } },
    { to: { ...work, generation: 4 } }, { approved: false }, { selfContained: false },
    { createReceipt: false }, { update: true }, { update: true, match: 'newer revision' }
  ]) assert(!eligible({ ...copy, ...change }))
})

test('after a lost reply, reconcile the same intent without repeating the action', () => {
  for (const action of ['open chat', 'create artifact', 'update artifact']) {
    const expected = { key: 'original key', action, target: work, input: 'approved contents' }
    const reconcile = receipt => receipt?.key === expected.key && receipt.action === action &&
      matches(work, receipt.target) && receipt.input === expected.input && receipt.result === 'confirmed'
      ? 'use existing result' : 'uncertain'
    const receipt = { ...expected, result: 'confirmed' }
    assert.equal(reconcile(receipt), 'use existing result')
    for (const change of [
      { key: 'unrelated' }, { action: 'read' }, { target: home }, { input: 'changed' },
      { result: 'empty listing' }, { result: 'started' }
    ]) assert.equal(reconcile({ ...receipt, ...change }), 'uncertain')
    assert.equal(reconcile(null), 'uncertain')
  }
})
