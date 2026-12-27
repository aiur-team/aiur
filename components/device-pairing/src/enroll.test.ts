import assert from 'node:assert/strict'
import test from 'node:test'
import { enroll, type EnrollmentState, type EnrollmentStore, type Peer } from './enroll.ts'

const peer: Peer = { gateway: 'G', device: 'A' }
const request = { ...peer, approvalRef: 'approval', operationId: 'install' }
const approval = { ...peer, issuedAt: 100, expiresAt: 700, status: 'approved' } as const
const binding = { binding: 'local-1', generation: 1 }

// Simulate a serialized gateway transaction. Throw before commit to discard the entire candidate.
function fixture() {
  const state: EnrollmentState = {
    approvals: new Map([[request.approvalRef, approval]]), receipts: new Map(), bindings: new Map(),
  }
  const host = { state, now: 650, interrupt: false, loseReply: false }
  const store: EnrollmentStore = {
    transact(_, decide) {
      const draft = structuredClone(host.state)
      const result = decide(draft, host.now, () => 'local-' + (draft.receipts.size + 1))
      if (host.interrupt) throw Error('interrupted')
      host.state = draft
      if (host.loseReply) throw Error('reply lost')
      return result
    },
  }
  return { host, store }
}

test('only the operator-confirmed gateway and device can use a live approval', () => {
  const { host, store } = fixture()
  for (const other of [{ ...peer, gateway: 'H' }, { ...peer, device: 'B' }]) {
    assert.equal(enroll(request, other, store), 'mismatch')
    assert.equal(enroll({ ...request, ...other }, other, store), 'mismatch')
    assert.equal(enroll({ ...request, ...other }, peer, store), 'mismatch')
  }
  assert.equal(host.state.approvals.get(request.approvalRef)?.status, 'approved')
  assert.equal(host.state.bindings.size, 0)
  assert.equal(host.state.receipts.size, 0)
  host.now = 699
  assert.deepEqual(enroll(request, peer, store), binding)
  assert.equal(host.state.approvals.get(request.approvalRef)?.status, 'used')
  assert.equal(host.state.bindings.size, 1)
  assert.equal(host.state.receipts.size, 1)
})

test('700 is too late even with the correct verified peer', () => {
  const { host, store } = fixture()
  host.now = 700
  assert.equal(enroll(request, peer, store), 'expired')
  assert.deepEqual(host.state, fixture().host.state)
})

test('only 60–600 second lifetimes work, from issuance through the last whole second', () => {
  for (const lifetime of [59, 60, 61, 599, 600, 601, 3600]) {
    for (const offset of [-1, 0, lifetime - 1, lifetime, lifetime + 1]) {
      const { host, store } = fixture()
      host.state.approvals.set(request.approvalRef, { ...approval, expiresAt: 100 + lifetime })
      const before = structuredClone(host.state)
      host.now = 100 + offset
      const allowed = [60, 61, 599, 600].includes(lifetime) && [0, lifetime - 1].includes(offset)
      const result = enroll(request, peer, store)
      assert.equal(typeof result === 'object', allowed, 'lifetime ' + lifetime + ', offset ' + offset)
      if (!allowed) assert.deepEqual(host.state, before)
    }
  }
})

test('the transaction can be retried after interruption or a lost reply without a second binding', () => {
  const { host, store } = fixture()
  host.interrupt = true
  assert.equal(enroll(request, peer, store), 'unavailable')
  assert.deepEqual(host.state, fixture().host.state)
  host.interrupt = false
  host.loseReply = true
  assert.equal(enroll(request, peer, store), 'unavailable')
  const committed = structuredClone(host.state)
  host.loseReply = false
  host.now = 900
  assert.deepEqual(enroll(request, peer, store), binding)
  assert.equal(enroll({ ...request, operationId: 'other' }, peer, store), 'used')
  assert.deepEqual(host.state, committed)
})

test('a different approval or peer cannot replay the original operation ID or consume a new approval', () => {
  const { host, store } = fixture()
  const other = { ...peer, device: 'B' }
  host.state.approvals.set('second', approval)
  host.state.approvals.set('third', { ...approval, ...other })
  assert.deepEqual(enroll(request, peer, store), binding)
  const before = structuredClone(host.state)
  assert.equal(enroll({ ...request, approvalRef: 'second' }, peer, store), 'mismatch')
  assert.equal(enroll({ ...request, ...other, approvalRef: 'third' }, other, store), 'mismatch')
  assert.deepEqual(host.state, before)
  assert.deepEqual(enroll({ ...request, approvalRef: 'second', operationId: 'again' }, peer, store),
    { binding: 'local-2', generation: 2 })
  assert.equal(enroll(request, peer, store), 'revoked')
})

test('revocation and an untrusted clock cannot be bypassed with a saved receipt or caller time', () => {
  const { host, store } = fixture()
  for (const now of [NaN, -1, Infinity, 101.5]) {
    host.now = now
    assert.equal(enroll(request, peer, store), 'unavailable')
  }
  host.now = 699
  host.state.approvals.set(request.approvalRef, { ...approval, status: 'revoked' })
  assert.equal(enroll(request, peer, store), 'revoked')
  host.state.approvals.set(request.approvalRef, approval)
  const supplied = { ...request, now: 650, scope: 'all-projects' }
  assert.deepEqual(enroll(supplied, peer, store), binding)
  const saved = host.state.bindings.get(peer.device)!
  assert.deepEqual(saved, { ...peer, ...binding, active: true })
  host.state.bindings.set(peer.device, { ...saved, active: false })
  assert.equal(enroll(request, peer, store), 'revoked')
})

test('a request cannot change which peer it names between verification and the transaction', () => {
  const { host, store } = fixture()
  const second = { ...approval, device: 'B' }
  host.state.approvals.set(request.approvalRef, second)
  let reads = 0
  const changing = { ...request, get device() { return ++reads === 1 ? peer.device : second.device } }
  assert.equal(enroll(changing, peer, store), 'mismatch')
  assert.equal(host.state.bindings.size, 0)
})

test('reject invalid identifiers, missing confirmation and reissued binding identifiers', () => {
  const { host, store } = fixture()
  for (const invalid of [{ operationId: '' }, { approvalRef: ' ' }, { operationId: '\ud800' }, { approvalRef: 'missing' }]) {
    assert.equal(enroll({ ...request, ...invalid }, peer, store), 'mismatch')
  }
  host.state.bindings.set('B', { ...peer, device: 'B', ...binding, active: true })
  assert.equal(enroll(request, peer, store), 'unavailable')
  assert.equal(host.state.approvals.get(request.approvalRef)?.status, 'approved')
  assert.equal(host.state.receipts.size, 0)
})
