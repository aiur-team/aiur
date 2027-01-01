import assert from 'node:assert/strict'
import test from 'node:test'
import { claim, ownsChild, type Claim, type ConditionalStore, type RepositoryState } from './claim.ts'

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
  return { run: (request: Claim) => claim(request, store), advance: (ms: number) => { now += ms }, leases: () => structuredClone(repos.get('R')?.leases) }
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

test('an incomplete return leaves both files reserved until all of them come back', () => {
  for (const holder of ['manual', 'automatic']) for (const returned of a.scopes) {
    const { run, advance, leases } = fixture(), own = { ...a, holder }
    assert.deepEqual(run(own), first)
    const before = leases()
    advance(3)
    const release = { ...own, action: 'release', expectedGeneration: '1', op: 'release' } as const
    assert.equal(run({ ...release, scopes: [returned], op: 'partial' }), 'lost')
    const other = { ...a, workKey: '43', holder: 'other' }
    for (const scope of a.scopes) assert.equal(run({ ...other, scopes: [scope], op: 'take ' + scope }), 'lost')
    // The replay is history, so compare the current lease too.
    assert.deepEqual(run(own), first)
    assert.deepEqual(leases(), before)
    assert.deepEqual(run({ ...release, scopes: [...a.scopes].reverse() }), { generation: '1', expiresAtMs: 3 })
    assert.deepEqual(run({ ...other, op: 'both' }), { generation: '1', expiresAtMs: 13 })
  }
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

test('the latest decision applies across tickets, including refusals, but only in that repository', () => {
  const { run, advance } = fixture()
  assert.deepEqual(run(a), first)
  advance(10)
  const other = { ...a, workKey: '43', scopes: ['src/b'], op: 'other' }
  assert.equal(run({ ...other, expectedGeneration: '1', op: 'stale' }), 'lost')
  advance(-1)
  assert.equal(run(other), 'conflict')
  assert.deepEqual(run({ ...other, repoId: 'independent' }), { generation: '1', expiresAtMs: 19 })
  advance(1)
  assert.deepEqual(run(other), { generation: '1', expiresAtMs: 20 })
})

test('a missing or unsafe clock cannot grant ownership, and history can still be read', () => {
  const state: RepositoryState = { leases: new Map(), receipts: new Map() }
  let now = 0
  const store: ConditionalStore = { transact: (_, decide) => decide(state, now) }
  for (now of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, undefined as unknown as number]) {
    assert.equal(claim(a, store), 'conflict')
    assert.equal(state.leases.size, 0)
  }
  now = 0
  assert.deepEqual(claim(a, store), first)
  const child = { ...a, child: 'one', op: 'child', expectedGeneration: '1' }
  now = NaN
  assert.deepEqual(claim(a, store), first)
  assert.equal(claim(child, store), 'conflict')
  now = 1
  // An adapter that drops the saved time on reload cannot establish current authority.
  delete state.observedAtMs
  assert.deepEqual(claim(a, store), first)
  assert.equal(claim(child, store), 'conflict')
  assert.equal(state.leases.get(a.workKey)?.children.size, 0)
})

test('missing child evidence is never replaced by the longer parent lease', () => {
  const state: RepositoryState = { leases: new Map(), receipts: new Map() }
  const store: ConditionalStore = { transact: (_, decide) => decide(state, 0) }
  assert.deepEqual(claim(a, store), first)
  const child = { ...a, expectedGeneration: '1', child: 'short', op: 'short', ttlMs: 1 }
  assert.deepEqual(claim(child, store), { generation: '1', expiresAtMs: 1 })
  assert.equal(ownsChild(child, store), true)
  assert.equal(ownsChild({ ...child, scopes: new Array<string>(1) }, store), false)
  assert.equal(ownsChild({ ...child, scopes: [] }, store), false)
  const parent = state.leases.get(a.workKey)!
  Reflect.deleteProperty(parent.children.get(child.child)!, 'expiresAtMs')
  assert.equal(ownsChild(child, store), false)
  Reflect.deleteProperty(parent, 'children')
  assert.equal(ownsChild(child, store), false)
})
