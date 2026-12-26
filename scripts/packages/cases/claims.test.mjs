import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { claim } from '@aiur/work-claims/claim'

test('Runner requires a child grant from Work Claims and separate spend permission', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  // Simulate a single repository, authority clock and host permissions. No worker starts.
  const state = { leases: new Map(), receipts: new Map() }
  const now = 100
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
    const active = state.leases.get(coordinated.work)
    const owned = active.holder === request.holder && active.generation === coordinated.generation &&
      active.expiresAtMs > now && active.children.has(coordinated.child)
    const grant = { ...coordinated, attempt, owned, holdsClear: true, host: true, spend }
    return reserveAttempt(intent, db, { attempt, payload, grant })
  }
  const child = { ...request, expectedGeneration: lease.generation, child: coordinated.child, op: 'child' }
  assert.equal(claim({ ...child, holder: 'rival', op: 'steal' }, store), 'lost')
  assert.equal(admit(true), 'denied')
  assert.deepEqual(claim(child, store), lease)
  assert.equal(admit(false), 'denied')
  assert.deepEqual(admit(true), { attempt, admitted: true })
  assert.deepEqual(admit(false), { attempt, admitted: false })
})
