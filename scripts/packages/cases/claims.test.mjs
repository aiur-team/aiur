import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import * as ownership from '@aiur/work-claims/claim'
import { changeHolder } from '@aiur/work-claims/transfer'

test('Runner requires a child grant from Work Claims and separate spend permission', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  // Simulate a single repository, authority clock and host permissions. No worker starts.
  const state = { leases: new Map(), receipts: new Map() }
  assert.deepEqual(Object.keys(ownership), ['claim', 'ownsChild'])
  const { claim, ownsChild } = ownership
  let now = 100
  const store = { transact: (_, decide) => decide(state, now) }
  const request = { repoId: 'game', workKey: '42', holder: 'owner', scopes: ['assets'],
    action: 'acquire', op: 'parent', expectedGeneration: '0', ttlMs: 50 }
  const lease = claim(request, store)
  assert.deepEqual(lease, { generation: '1', expiresAtMs: 150 })
  const coordinated = { work: request.workKey, generation: lease.generation, child: 'build' }
  const intent = { key: 'run', intentDigest: 'local', coordinated }
  const { attempt } = reserveAttempt(intent, db)
  const payload = { inputHash: 'X', revision: 'R', deadlineMs: 500, limitRef: 'L' }
  function admit(spend) {
    const owned = ownsChild(child, store)
    const grant = { ...coordinated, attempt, owned, holdsClear: true, host: true, spend }
    return reserveAttempt(intent, db, { attempt, payload, grant })
  }
  const child = { ...request, expectedGeneration: lease.generation, child: coordinated.child, op: 'child', ttlMs: 1 }
  // A JavaScript adapter can return a promise, a placeholder or a receipt without running the decision.
  for (const transact of [async () => 'lost', () => ({}), () => lease, () => null])
    assert.equal(ownsChild(child, { transact }), false)
  assert.equal(claim({ ...child, holder: 'rival', op: 'steal' }, store), 'lost')
  assert.equal(admit(true), 'denied')
  assert.deepEqual(claim(child, store), { generation: '1', expiresAtMs: 101 })
  assert.equal(ownsChild({ ...child, holder: 'rival' }, store), false)
  assert.equal(ownsChild(child, { transact: async (...args) => store.transact(...args) }), false)
  for (const patch of [{ generation: '2' }, { expiresAtMs: 200 }])
    assert.equal(ownsChild(child, { transact: (...args) => ({ ...store.transact(...args), ...patch }) }), false)
  assert.equal(ownsChild(child, { transact: (...args) => structuredClone(store.transact(...args)) }), true)
  assert.equal(admit(false), 'denied')
  assert.deepEqual(admit(true), { attempt, admitted: true })
  assert.deepEqual(admit(false), { attempt, admitted: false })
  const renewal = { ...request, action: 'renew', expectedGeneration: '1', op: 'renew', ttlMs: 100 }
  assert.deepEqual(changeHolder(renewal, store), { generation: '1', expiresAtMs: 200 })
  now = 101
  assert.equal(ownsChild(child, store), false)
  now = 100
  assert.equal(ownsChild(child, store), false)
})
