import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { enroll, type EnrollmentStore } from './enroll.ts'
import { liveBinding, revokeBinding, withDependents, type DeviceBinding } from './revoke.ts'
import { enrollmentStore } from './store.ts'

const peer = (device: string) => ({ gateway: 'G', device })

// Real SQLite. The operator has verified the peer and assigned any parent before storing the approval.
function gateway(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'reconnect-'))
  const path = join(root, 'devices.db')
  let db = new DatabaseSync(path)
  t.after(() => {
    if (db.isOpen) db.close()
    rmSync(root, { recursive: true, force: true })
  })
  function store() { return withDependents(enrollmentStore(db, () => 699)) }
  function reopen() {
    db.close()
    db = new DatabaseSync(path)
  }
  function approve(device: string, id: string, parent?: DeviceBinding) {
    const confirmed = { ...peer(device), issuedAt: 100, expiresAt: 700, status: 'approved' as const, parent }
    store().transact('G', state => state.approvals.set(id, confirmed))
    return { ...peer(device), operationId: 'op-' + id, approvalRef: id }
  }
  function pair(device: string, id: string, parent?: DeviceBinding): DeviceBinding {
    const result = enroll(approve(device, id, parent), peer(device), store())
    assert.ok(typeof result === 'object')
    return { ...peer(device), ...result }
  }
  const live = (target: DeviceBinding) => liveBinding(target, peer(target.device), store())
  const revoke = (target: DeviceBinding) => revokeBinding(target, peer(target.device), store())
  return { store, reopen, approve, pair, live, revoke, path, get db() { return db } }
}

test('revoke through two generations of descendants on disk and ignore a late withdrawal', t => {
  const g = gateway(t)
  const a = g.pair('phone', 'A1')
  const w = g.pair('watch', 'W1', a)
  const d = g.pair('display', 'D1', w)
  const b = g.pair('other', 'B1')
  const pending = g.approve('tablet', 'T1', d)
  g.reopen()
  assert.deepEqual([a, w, d, b].map(g.live), ['live', 'live', 'live', 'live'])
  assert.equal(g.revoke(a), 'revoked')
  g.reopen()
  assert.deepEqual([a, w, d, b].map(g.live), ['revoked', 'revoked', 'revoked', 'live'])
  assert.equal(g.revoke(a), 'revoked')
  const fresh = g.pair('phone', 'A2')
  assert.equal(fresh.generation, 2)
  g.reopen()
  assert.equal(g.revoke(a), 'revoked')
  assert.deepEqual([a, w, d, b, fresh].map(g.live), ['revoked', 'revoked', 'revoked', 'live', 'live'])
  assert.equal(enroll(pending, peer('tablet'), g.store()), 'revoked')
})

test('a replacement retires old descendants and pending approvals even without an explicit revoke', t => {
  const g = gateway(t)
  const a = g.pair('phone', 'A1')
  const w = g.pair('watch', 'W1', a)
  const pending = g.approve('tablet', 'T1', a)
  g.reopen()
  const next = g.pair('phone', 'A2')
  g.reopen()
  enrollmentStore(g.db, () => 700).transact('G', state => {
    assert.equal(state.bindings.get('watch')?.active, false)
    assert.equal(state.approvals.get('T1')?.status, 'revoked')
  })
  assert.deepEqual([a, w, next].map(g.live), ['revoked', 'revoked', 'live'])
  assert.equal(enroll(pending, peer('tablet'), g.store()), 'revoked')
  const original = { ...peer('watch'), operationId: 'op-W1', approvalRef: 'W1' }
  assert.equal(enroll(original, peer('watch'), g.store()), 'revoked')
  const fresh = g.pair('watch', 'W2', next)
  g.revoke(a)
  assert.deepEqual([next, fresh].map(g.live), ['live', 'live'])
})

test('fail closed on cycles, wrong gateway and a stale parent, without replacing a live ancestor', t => {
  const g = gateway(t)
  const a = g.pair('phone', 'A1')
  const w = g.pair('watch', 'W1', a)
  const d = g.pair('display', 'D1', w)
  const bad = [
    g.approve('phone', 'self', a),
    g.approve('phone', 'cycle', d),
    g.approve('child', 'other gateway', { ...a, gateway: 'H' }),
    g.approve('child', 'other generation', { ...a, generation: 2 }),
    g.approve('child', 'other binding', { ...a, binding: w.binding }),
  ]
  g.reopen()
  for (const job of bad) assert.equal(enroll(job, peer(job.device), g.store()), 'revoked')
  assert.deepEqual([a, w, d].map(g.live), ['live', 'live', 'live'])
  assert.equal(revokeBinding(a, peer('other'), g.store()), 'mismatch')
  assert.equal(liveBinding(a, { gateway: 'H', device: a.device }, g.store()), 'mismatch')
  assert.equal(g.revoke({ ...a, generation: 0 }), 'mismatch')
  assert.equal(g.revoke({ ...a, binding: w.binding }), 'mismatch')
  assert.deepEqual([a, w, d].map(g.live), ['live', 'live', 'live'])
})

test('claimant fields cannot reparent a watch, and a stale notification cannot follow a replacement', t => {
  const g = gateway(t)
  const a = g.pair('phone', 'A1')
  const b = g.pair('other', 'B1')
  const request = { ...g.approve('watch', 'W1', a), parent: b }
  const installed = enroll(request, peer('watch'), g.store())
  assert.ok(typeof installed === 'object')
  const target = { ...peer('watch'), ...installed }
  const actions: string[] = []
  // Simulated consumers retain their original destination. A reconnect never retargets an old reference.
  function reconnect() {
    if (g.live(target) === 'live') actions.push(target.binding)
  }
  reconnect()
  g.revoke(a)
  const fresh = g.pair('watch', 'W2', b)
  g.reopen()
  reconnect()
  assert.equal(g.revoke(target), 'revoked')
  assert.deepEqual(actions, [target.binding])
  assert.deepEqual([fresh, b].map(g.live), ['live', 'live'])
})

test('interrupt revocation while invalidating a child and roll back the whole chain', t => {
  const g = gateway(t)
  const a = g.pair('phone', 'A1')
  const w = g.pair('watch', 'W1', a)
  const d = g.pair('display', 'D1', w)
  g.db.exec(`CREATE TEMP TRIGGER interrupt AFTER UPDATE ON device_enrollment
    WHEN NEW.kind='bindings' AND NEW.name='watch' BEGIN SELECT RAISE(ABORT, 'interrupted'); END`)
  assert.equal(g.revoke(a), 'unavailable')
  g.reopen()
  assert.deepEqual([a, w, d].map(g.live), ['live', 'live', 'live'])
  assert.equal(g.revoke(w), 'revoked')
  g.reopen()
  assert.deepEqual([a, w, d].map(g.live), ['live', 'revoked', 'revoked'])
})

test('race a pending enrollment against a revoke, lose the committed reply and retry a day later', t => {
  const g = gateway(t)
  const phone = g.pair('phone', 'A1')
  const watch = g.pair('watch', 'W1', phone)
  const pending = g.approve('tablet', 'T1', watch)
  const other = new DatabaseSync(g.path)
  t.after(() => other.close())
  const competing = withDependents(enrollmentStore(other, () => 699))
  const attempts: unknown[] = []
  const original = withDependents(enrollmentStore(g.db, () => {
    attempts.push(enroll(pending, peer('tablet'), competing))
    return 699
  }))
  const interrupted: EnrollmentStore = {
    transact(gateway, decide) {
      original.transact(gateway, decide)
      throw Error('reply lost')
    },
  }
  assert.equal(revokeBinding(phone, peer('phone'), interrupted), 'unavailable')
  assert.deepEqual(attempts, ['unavailable'])
  g.reopen()
  const next = enrollmentStore(g.db, () => 699 + 86400)
  next.transact('G', state => {
    assert.equal(state.bindings.get('phone')?.active, false)
    assert.equal(state.bindings.get('watch')?.active, false)
    assert.equal(state.bindings.has('tablet'), false)
    assert.equal(state.approvals.get('T1')?.status, 'revoked')
  })
  assert.equal(enroll(pending, peer('tablet'), next), 'revoked')
  assert.equal(revokeBinding(phone, peer('phone'), next), 'revoked')
  g.db.close()
  assert.equal(liveBinding(watch, peer('watch'), next), 'unavailable')
})
