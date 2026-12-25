import assert from 'node:assert/strict'
import test from 'node:test'
import { prepare, type Observation } from './profile.ts'

// Synthetic selected-target receipts. No worker, upload or sandbox is started.
const local = { kind: 'local', host: 'alpha', boot: 'b1', grant: 'g1' } as const
const hosted = {
  kind: 'hosted', service: 'cloud', tenantRef: 't', projectRef: 'p',
  connectionRevision: 'c1', isolationEvidence: 'e1',
} as const
const profile = {
  workspaceRef: 'checkout-1', profileHash: 'policy-1', access: 'read', network: 'none',
  memoryBytes: '9007199254740993', cpuMillis: 500, deadlineMs: 5000,
} as const
const request = { ...profile, target: local }
const receipt: Observation = {
  target: local, binding: 'worker-1', expiresAtMs: 6000, effective: profile,
  enforcement: { access: 'tree', network: 'tree', memoryBytes: 'tree', cpuMillis: 'tree', deadlineMs: 'tree' },
}

test('command-only and cooperative controls cannot enforce the worker tree', () => {
  for (const field of ['memoryBytes', 'cpuMillis', 'deadlineMs', 'access', 'network'] as const) {
    for (const level of ['command', 'cooperative', undefined]) {
      const enforcement = { ...receipt.enforcement, [field]: level }
      assert.deepEqual(prepare(request, { ...receipt, enforcement }, 100), {
        kind: 'unsupported', fields: [field],
      })
    }
  }
})

test('matching settings bind the current host, policy and earliest expiry', () => {
  const result = prepare(request, receipt, 100)
  assert.equal(result.kind, 'bound')
  assert.equal(result.binding, 'worker-1')
  assert.equal(result.expiresAtMs, 5000)
  assert.match(result.effectiveHash, /^[0-9a-f]{64}$/)
  assert.deepEqual(prepare(request, receipt, 101), result)
  const shorter = prepare(request, { ...receipt, expiresAtMs: 300 }, 100)
  assert.equal(shorter.kind, 'bound')
  assert.equal(shorter.expiresAtMs, 300)
  assert.notEqual(shorter.effectiveHash, result.effectiveHash)
  const reboot = { ...local, boot: 'b2' }
  assert.equal(prepare({ ...request, target: reboot }, receipt, 100).kind, 'stale')
  const rebound = prepare({ ...request, target: reboot }, { ...receipt, target: reboot }, 100)
  assert.equal(rebound.kind, 'bound')
  assert.notEqual(rebound.effectiveHash, result.effectiveHash)
  assert.equal(prepare(request, receipt, 5000).kind, 'stale')
  assert.equal(prepare(request, { ...receipt, expiresAtMs: 100 }, 100).kind, 'stale')
})

test('resource support cannot compensate for broader rights or a different workspace', () => {
  const effective = { ...profile, access: 'workspace', network: 'approved',
    memoryBytes: '9007199254740994', cpuMillis: 501, deadlineMs: 5001 } as const
  assert.deepEqual(prepare(request, { ...receipt, effective }, 100), {
    kind: 'unsupported', fields: ['access', 'network', 'memoryBytes', 'cpuMillis', 'deadlineMs'],
  })
  for (const change of [{ workspaceRef: 'other' }, { profileHash: 'other' }]) {
    assert.equal(prepare(request, { ...receipt, effective: { ...profile, ...change } }, 100).kind, 'stale')
  }
})

test('a hosted move needs its own proof before upload', () => {
  const move = { ...request, target: hosted }
  assert.equal(prepare(move, receipt, 100).kind, 'stale')
  assert.equal(prepare(move, null, 100).kind, 'unsupported')
  const remote = { ...receipt, target: hosted, binding: 'remote-1' }
  assert.equal(prepare(move, remote, 100).kind, 'bound')
  for (const change of [{ tenantRef: 'other' }, { projectRef: 'other' },
    { connectionRevision: 'c2' }, { isolationEvidence: 'e2' }]) {
    assert.equal(prepare(move, { ...remote, target: { ...hosted, ...change } }, 100).kind, 'stale')
  }
})

test('only explicit hosted policy can waive omitted limits', () => {
  const reduced = { ...profile, memoryBytes: undefined, cpuMillis: undefined }
  const observed = { ...receipt, effective: reduced }
  assert.deepEqual(prepare({ ...reduced, target: local }, observed, 100),
    { kind: 'unsupported', fields: ['memoryBytes', 'cpuMillis'] })
  const move = { ...reduced, target: hosted }
  const remote = { ...observed, target: hosted }
  assert.equal(prepare(move, remote, 100).kind, 'unsupported')
  const waived = { ...remote, optional: { memoryBytes: true, cpuMillis: true } }
  assert.equal(prepare(move, waived, 100).kind, 'bound')
  assert.equal(prepare({ ...profile, target: hosted }, waived, 100).kind, 'unsupported')
  assert.equal(prepare({ ...move, cpuMillis: 0 }, waived, 100).kind, 'unsupported')
})
