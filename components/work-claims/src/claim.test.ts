import assert from 'node:assert/strict'
import test from 'node:test'
import { claim, type Claim, type ConditionalStore, type RepositoryState } from './claim.ts'

// Synchronous single-writer fixture. Publish the entire candidate state only
// after the decision succeeds, using the time at entry to the transaction.
function fixture() {
  const repos = new Map<string, RepositoryState>()
  let now = 0
  const store: ConditionalStore = {
    transact(repo, decide) {
      const draft = structuredClone(repos.get(repo) ?? { leases: new Map(), receipts: new Map() })
      const result = decide(draft, now)
      repos.set(repo, draft)
      return result
    },
  }
  return { run: (request: Claim) => claim(request, store), advance: (ms: number) => { now += ms } }
}

const a: Claim = {
  repoId: 'R', workKey: '42', scopes: ['manifest', 'src/a'], holder: 'manual',
  action: 'acquire', expectedGeneration: '0', op: 'O', ttlMs: 10,
}
const first = { generation: '1', expiresAtMs: 10 }

test('manual and automatic pickups compete once, isolated by repository', async () => {
  const { run } = fixture()
  const b = { ...a, holder: 'automatic', op: 'B' }
  const results = await Promise.all([a, b].map(async request => {
    await Promise.resolve()
    return run(request)
  }))
  assert.deepEqual(results, [first, 'lost'])
  assert.deepEqual(run({ ...a, repoId: 'other' }), first)
})

test('replay binds normalized scopes and TTL without extending expiry or reviving a lease', () => {
  const { run, advance } = fixture()
  assert.deepEqual(run(a), first)
  advance(3)
  assert.equal(run({ ...a, ttlMs: 100 }), 'conflict')
  assert.deepEqual(run({ ...a, scopes: ['src/a', 'manifest'] }), first)
  const release = { ...a, action: 'release', expectedGeneration: '1', op: 'release' } as const
  assert.equal(run({ ...release, holder: 'intruder', op: 'bad' }), 'lost')
  assert.deepEqual(run(release), { generation: '1', expiresAtMs: 3 })
  assert.equal(run({ ...a, op: 'stale' }), 'lost')
  assert.deepEqual(run({ ...a, expectedGeneration: '1', op: 'new' }), { generation: '2', expiresAtMs: 13 })
  assert.deepEqual(run(a), first)
  advance(10)
  assert.deepEqual(run({ ...a, expectedGeneration: '2', op: 'again' }), { generation: '3', expiresAtMs: 23 })
})

test('cross-ticket publication scope is all or nothing', () => {
  const { run } = fixture()
  assert.deepEqual(run(a), first)
  const other = { ...a, workKey: '43', scopes: ['src/b', 'manifest'], op: 'other' }
  assert.equal(run(other), 'lost')
  assert.deepEqual(run({ ...other, op: 'retry', scopes: ['src/b'] }), first)
})

test('child grants stay inside the current parent and disjoint from siblings', () => {
  const { run } = fixture()
  assert.deepEqual(run(a), first)
  const child = { ...a, expectedGeneration: '1', child: 'one', scopes: ['manifest'], op: '1' }
  assert.equal(run({ ...child, expectedGeneration: '0', op: 'old' }), 'lost')
  assert.equal(run({ ...child, scopes: ['other'], op: 'outside' }), 'lost')
  assert.deepEqual(run(child), first)
  assert.equal(run({ ...child, child: 'two', op: 'overlap' }), 'lost')
  assert.deepEqual(run({ ...child, child: 'two', op: '2', scopes: ['src/a'] }), first)
})
