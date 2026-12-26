import assert from 'node:assert/strict'
import test from 'node:test'
import { claim, type Claim, type ConditionalStore, type RepositoryState } from './claim.ts'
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
