import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { claim, ownsChild, type Claim, type ConditionalStore, type RepositoryState } from './claim.ts'
import { changeHolder } from './transfer.ts'

const lease = { repoId: 'R', workKey: '42', scopes: ['manifest', 'src/a'], holder: 'A', ttlMs: 10 }
type Overrides = Partial<typeof lease>

// Simulated single-writer store with its own clock. Starts with A holding
// generation 4 until time 10, after three earlier grants were released.
function fixture() {
  let state: RepositoryState = { leases: new Map(), receipts: new Map() }
  let now = 0
  const store: ConditionalStore = {
    transact(_repo, decide) {
      const draft = structuredClone(state)
      const result = decide(draft, now)
      state = draft
      return result
    },
  }
  const acquire = (expectedGeneration: string, op: string, more: Partial<Claim> = {}) =>
    claim({ ...lease, action: 'acquire', expectedGeneration, op, ...more }, store)
  for (const g of [0, 1, 2]) {
    acquire(String(g), 'grant' + g)
    acquire(String(g + 1), 'release' + g, { action: 'release' })
  }
  assert.deepEqual(acquire('3', 'grant3'), { generation: '4', expiresAtMs: 10 })
  return {
    acquire,
    store,
    reload: () => { state = deserialize(serialize(state)) },
    at: (ms: number) => { now = ms },
    renew: (expectedGeneration: string, op: string, more: Overrides = {}) =>
      changeHolder({ ...lease, ...more, expectedGeneration, op, action: 'renew' }, store),
    transfer: (expectedGeneration: string, op: string, nextHolder: string, more: Overrides = {}) =>
      changeHolder({ ...lease, ...more, expectedGeneration, op, action: 'transfer', nextHolder }, store),
    owner: () => {
      const { holder, generation, expiresAtMs, children } = state.leases.get('42')!
      return { holder, generation, expiresAtMs, children: [...children.keys()] }
    },
  }
}

test('renewal before expiry keeps the generation, replacement advances it and a late renewal loses', () => {
  const f = fixture()
  f.at(9)
  assert.deepEqual(f.renew('4', 'renew1'), { generation: '4', expiresAtMs: 19 })
  assert.deepEqual(f.renew('4', 'renew2', { ttlMs: 1 }), { generation: '4', expiresAtMs: 19 })
  assert.equal(f.acquire('4', 'early', { holder: 'B' }), 'lost')
  f.at(19)
  assert.equal(f.renew('4', 'atExpiry'), 'lost')
  assert.deepEqual(f.acquire('4', 'replace', { holder: 'B' }), { generation: '5', expiresAtMs: 29 })
  assert.equal(f.renew('4', 'late'), 'lost')
  assert.deepEqual(f.owner(), { holder: 'B', generation: '5', expiresAtMs: 29, children: [] })
})

test('a former holder that regains the work cannot renew its old generation', () => {
  const f = fixture()
  f.at(10)
  assert.deepEqual(f.acquire('4', 'replace', { holder: 'B' }), { generation: '5', expiresAtMs: 20 })
  assert.deepEqual(f.transfer('5', 'handback', 'A', { holder: 'B' }), { generation: '6', expiresAtMs: 20 })
  // A slow client still believes generation 4 is live. Holder name alone is not enough.
  assert.equal(f.renew('4', 'slow', { ttlMs: 100 }), 'lost')
  assert.deepEqual(f.owner(), { holder: 'A', generation: '6', expiresAtMs: 20, children: [] })
  assert.deepEqual(f.renew('6', 'current', { ttlMs: 12 }), { generation: '6', expiresAtMs: 22 })
})

test('a transfer with a lost reply resolves once and rejects a second successor', () => {
  const f = fixture()
  const granted = { generation: '5', expiresAtMs: 10 }
  f.transfer('4', 'T', 'B') // Drop the reply.
  f.at(3)
  assert.deepEqual(f.transfer('4', 'T', 'B'), granted)
  assert.equal(f.transfer('4', 'T', 'C'), 'conflict')
  assert.equal(f.transfer('4', 'U', 'C'), 'lost')
  assert.equal(f.renew('4', 'grant3'), 'conflict', 'operation keys are shared with claim')
  assert.deepEqual(f.owner(), { holder: 'B', ...granted, children: [] })
})

test('only the live holder of every scope can hand over, and only to someone else', () => {
  const f = fixture()
  assert.equal(f.transfer('4', 'steal', 'B', { holder: 'C' }), 'lost')
  assert.equal(f.renew('4', 'intruder', { holder: 'B' }), 'lost')
  assert.equal(f.transfer('4', 'partial', 'B', { scopes: ['manifest'] }), 'lost')
  assert.equal(f.transfer('4', 'unnamed', ''), 'conflict')
  assert.equal(f.transfer('4', 'self', 'A'), 'conflict')
  assert.equal(f.renew('4', 'ttl', { ttlMs: 0 }), 'conflict')
  assert.deepEqual(f.owner(), { holder: 'A', generation: '4', expiresAtMs: 10, children: [] })
  f.at(10)
  assert.equal(f.transfer('4', 'expired', 'B'), 'lost')
})

test('renewal keeps child grants and transfer drops them with the old generation', () => {
  const f = fixture()
  f.acquire('4', 'child', { child: 'one', scopes: ['src/a'] })
  f.renew('4', 'renew', { ttlMs: 15 })
  assert.deepEqual(f.owner().children, ['one'])
  f.transfer('4', 'T', 'B')
  assert.deepEqual(f.owner().children, [])
  assert.equal(f.acquire('4', 'stale', { child: 'two', scopes: ['manifest'] }), 'lost')
  assert.deepEqual(f.acquire('5', 'fresh', { holder: 'B', child: 'two', scopes: ['src/a'] }), { generation: '5', expiresAtMs: 10 })
})

test('a recovered child needs its holder and cannot reuse a scope until a new generation', () => {
  const f = fixture()
  const child = { ...lease, expectedGeneration: '4', child: 'a', scopes: ['src/a'], ttlMs: 2 }
  assert.deepEqual(f.acquire('4', 'first', child), { generation: '4', expiresAtMs: 2 })
  assert.equal(ownsChild({ ...child, holder: 'B' }, f.store), false)
  f.at(2)
  assert.equal(f.acquire('4', 'overlap', { ...child, child: 'b' }), 'lost')
  assert.deepEqual(f.acquire('4', 'release', { action: 'release' }), { generation: '4', expiresAtMs: 2 })
  assert.deepEqual(f.acquire('4', 'next'), { generation: '5', expiresAtMs: 12 })
  const next = { ...child, expectedGeneration: '5' }
  assert.deepEqual(f.acquire('5', 'new-child', next), { generation: '5', expiresAtMs: 4 })
  assert.equal(ownsChild(child, f.store), false)
  assert.equal(ownsChild(next, f.store), true)
})

test('an overlong child request stays capped by the original parent expiry after renewal', () => {
  const f = fixture()
  const child = { ...lease, op: 'long', action: 'acquire', expectedGeneration: '4',
    child: 'build', scopes: ['src/a'], ttlMs: 100 } as const
  f.at(5)
  assert.deepEqual(claim(child, f.store), { generation: '4', expiresAtMs: 10 })
  f.at(9)
  assert.deepEqual(f.renew('4', 'extend'), { generation: '4', expiresAtMs: 19 })
  f.reload()
  assert.equal(ownsChild(child, f.store), true)
  f.at(10)
  assert.equal(ownsChild(child, f.store), false)
  f.at(9)
  assert.equal(ownsChild(child, f.store), false)
  f.at(11)
  assert.equal(f.acquire('4', 'overlap', { child: 'other', scopes: ['src/a'] }), 'lost')
  assert.deepEqual(f.acquire('4', 'disjoint', { child: 'other', scopes: ['manifest'] }),
    { generation: '4', expiresAtMs: 19 })
})

test('a released writer cannot renew beside the new ticket when the clock slips', () => {
  const f = fixture()
  const other = { workKey: '43', holder: 'B', scopes: ['manifest'] }
  f.at(1)
  assert.deepEqual(f.acquire('4', 'release', { action: 'release' }), { generation: '4', expiresAtMs: 1 })
  assert.deepEqual(f.acquire('0', 'other', other), { generation: '1', expiresAtMs: 11 })
  f.at(0)
  const slipped = f.renew('4', 'slipped')
  f.at(1)
  const both = [f.renew('4', 'again'), f.renew('1', 'current', other)]
  assert.deepEqual(both, ['lost', { generation: '1', expiresAtMs: 11 }])
  assert.equal(slipped, 'conflict')
  assert.equal(f.owner().expiresAtMs, 1)
})

test('a refusal at expiry survives an earlier clock and exact retries stay historical', () => {
  const f = fixture()
  f.at(10)
  assert.equal(f.renew('4', 'at-end'), 'lost')
  f.reload()
  f.at(9)
  assert.equal(f.renew('4', 'at-end'), 'lost')
  assert.deepEqual(f.acquire('3', 'grant3'), { generation: '4', expiresAtMs: 10 })
  assert.equal(f.renew('4', 'fresh'), 'conflict')
  assert.equal(f.transfer('4', 'handoff', 'B'), 'conflict')
  assert.equal(f.acquire('4', 'child', { child: 'build' }), 'conflict')
  assert.equal(f.acquire('4', 'release', { action: 'release' }), 'conflict')
  assert.deepEqual(f.owner(), { holder: 'A', generation: '4', expiresAtMs: 10, children: [] })
  f.at(10)
  assert.deepEqual(f.acquire('4', 'replacement', { holder: 'B' }), { generation: '5', expiresAtMs: 20 })
})

for (const kind of ['acquire', 'child', 'renew', 'transfer', 'release', 'lost'] as const) {
  test('an exact ' + kind + ' replay alone observes expiry across restart', () => {
    const f = fixture()
    function operation() {
      switch (kind) {
        case 'acquire': return f.acquire('3', 'grant3')
        case 'child': return f.acquire('4', 'child', { child: 'one' })
        case 'renew': return f.renew('4', 'renew')
        case 'transfer': return f.transfer('4', 'move', 'B')
        case 'release': return f.acquire('1', 'release0', { action: 'release' })
        case 'lost': return f.renew('3', 'old')
      }
    }
    const generation = kind === 'transfer' ? '5' : '4'
    const holder = kind === 'transfer' ? 'B' : 'A'
    const receipt = kind === 'lost' ? 'lost' : kind === 'release'
      ? { generation: '1', expiresAtMs: 0 } : { generation, expiresAtMs: 10 }
    assert.deepEqual(operation(), receipt)
    f.at(10)
    assert.deepEqual(operation(), receipt)
    f.reload()
    f.at(9)
    assert.equal(f.renew(generation, 'fresh', { holder }), 'conflict')
    assert.equal(f.owner().expiresAtMs, 10)
    f.at(NaN)
    assert.deepEqual(operation(), receipt)
    f.at(10)
    assert.equal(f.renew(generation, 'at-expiry', { holder }), 'lost')
  })
}

test('an exact transfer replay needs no clock and never restores a previous holder', () => {
  const f = fixture()
  f.at(2)
  const grant = { generation: '5', expiresAtMs: 12 }
  assert.deepEqual(f.transfer('4', 'handoff', 'B'), grant)
  assert.deepEqual(f.transfer('5', 'back', 'A', { holder: 'B' }), { generation: '6', expiresAtMs: 12 })
  f.reload()
  f.at(NaN)
  assert.deepEqual(f.transfer('4', 'handoff', 'B'), grant)
  assert.equal(f.renew('6', 'renew'), 'conflict')
  f.at(1)
  assert.equal(f.transfer('6', 'other', 'B'), 'conflict')
  assert.deepEqual(f.owner(), { holder: 'A', generation: '6', expiresAtMs: 12, children: [] })
  f.at(3)
  assert.deepEqual(f.renew('6', 'renew'), { generation: '6', expiresAtMs: 13 })
})

test('an unknown stored expiry neither grants rights nor establishes that a scope is free', () => {
  for (const expiry of [NaN, Number.MAX_SAFE_INTEGER + 1]) {
    const state: RepositoryState = { leases: new Map(), receipts: new Map() }
    const store: ConditionalStore = { transact: (_, decide) => decide(state, 0) }
    const first = { ...lease, action: 'acquire', op: 'first', expectedGeneration: '0' } as const
    assert.deepEqual(claim(first, store), { generation: '1', expiresAtMs: 10 })
    state.leases.get(lease.workKey)!.expiresAtMs = expiry
    assert.equal(changeHolder({ ...lease, action: 'renew', op: 'renew', expectedGeneration: '1' }, store), 'lost')
    assert.equal(claim({ ...first, child: 'build', op: 'child', expectedGeneration: '1' }, store), 'lost')
    assert.equal(claim({ ...first, holder: 'B', workKey: '43', op: 'other' }, store), 'lost')
    assert.equal(state.leases.size, 1)
  }
})

test('child admission after restart requires both trustworthy time and the original live grant', () => {
  const readings = [0, 1, 2, 9, 10, 11, NaN]
  for (const ttlMs of [2, 10, 30]) for (const step of ['renew', 'refuse', 'replay', 'transfer']) {
    for (const seen of readings) for (const now of readings) {
      const f = fixture()
      const child = { ...lease, ttlMs, expectedGeneration: '4', child: 'job' }
      const original = f.acquire('4', 'start', child)
      assert.deepEqual(original, { generation: '4', expiresAtMs: ttlMs === 2 ? 2 : 10 })
      f.at(seen)
      if (step === 'transfer') f.transfer('4', 'move', 'B')
      if (step === 'renew') f.renew('4', 'keep')
      if (step === 'refuse') f.renew('4', 'wrong', { holder: 'B' })
      if (step === 'replay') assert.deepEqual(f.acquire('4', 'start', child), original)
      f.reload()
      f.at(now)
      const transferred = step === 'transfer' && seen < 10
      const reliable = Number.isNaN(seen) || now >= seen
      const allowed = !transferred && reliable && now < ttlMs && now < 10
      assert.equal(ownsChild(child, f.store), allowed, [ttlMs, step, seen, now].join('/'))
    }
  }
})
