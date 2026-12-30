import assert from 'node:assert/strict'
import test from 'node:test'
import { observe, type Store } from './observe.ts'

const scope = { project: 'A', run: 'run', attempt: 'child1' }
const event = {
  scope, source: 'sampler', epoch: 'E1', seq: 7, revision: 1,
  kind: 'sample', dataRef: 'local', bytes: Buffer.from('42'),
}

test('mirror delivery is not identity, but project and child attempt are', () => {
  const store: Store = new Map()
  assert.equal(observe(event, store), 'inserted')
  assert.equal(observe({ ...event, scope: { ...scope, attempt: 'child2' } }, store), 'inserted')
  const mirror = { ...event, deliveryId: 'mirror', dataRef: 'copy' }
  assert.equal(observe(mirror, store), 'duplicate')
  assert.equal(store.size, 2)
  assert.equal(observe({ ...event, scope: { ...scope, project: 'B' } }, store), 'inserted')
  assert.equal(observe({ ...mirror, source: undefined }, store), 'unattributed')
  assert.equal(store.size, 3)
})

test('reboot reuses sequence one and missing occurrence time stays unknown', () => {
  const store: Store = new Map()
  const first = { ...event, seq: 1 }
  const reboot = { ...first, epoch: 'E2' }
  assert.equal(observe(first, store), 'inserted')
  assert.equal(observe(reboot, store), 'inserted')
  assert.equal(observe({ ...reboot, occurredMs: null }, store), 'duplicate')
  assert.deepEqual([...store.values()].map(history => history[0].occurredMs), [null, null])
})

test('changed bytes conflict, corrections preserve earlier replay evidence', () => {
  const store: Store = new Map()
  const changed = { ...event, bytes: Buffer.from('43') }
  assert.equal(observe(event, store), 'inserted')
  assert.equal(observe(changed, store), 'conflict')
  assert.equal(observe({ ...event, occurredMs: 0 }, store), 'conflict')
  assert.equal(observe({ ...changed, revision: 2 }, store), 'superseded')
  assert.equal(observe(event, store), 'duplicate')
  assert.equal(observe(changed, store), 'conflict')
  assert.deepEqual([...store.values()][0].map(item => item.revision), [1, 2])
})

test('an older revision can arrive for the first time after a correction', () => {
  const store: Store = new Map()
  const write = (revision: number) => observe({ ...event, revision, bytes: Buffer.from(String(revision)) }, store)
  assert.deepEqual([3, 1, 4, 2].map(write), ['inserted', 'superseded', 'superseded', 'superseded'])
  for (const revision of [1, 2, 3, 4]) {
    assert.equal(write(revision), 'duplicate')
    assert.equal(observe({ ...event, revision }, store), 'conflict')
  }
  assert.deepEqual([...store.values()][0].map(row => row.revision), [3, 1, 4, 2])
})

test('invalid counters do not write and a failed writer can recover', () => {
  const store: Store = new Map()
  for (const n of [-1, 0.5, NaN, Infinity, 2 ** 53]) {
    assert.equal(observe({ ...event, revision: n }, store), 'unattributed')
    assert.equal(observe({ ...event, seq: n }, store), 'unattributed')
  }
  const offline = { get: () => undefined, set(): never { throw new Error('offline') } }
  assert.equal(observe(event, offline), 'unavailable')
  assert.equal(store.size, 0)
  assert.equal(observe(event, store), 'inserted')
})
