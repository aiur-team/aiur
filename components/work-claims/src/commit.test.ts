import assert from 'node:assert/strict'
import test from 'node:test'
import { claim, type ConditionalStore, type RepositoryState } from './claim.ts'
import { commitEffect, type Commit, type Destination } from './commit.ts'
import { changeHolder } from './transfer.ts'

const lease = { repoId: 'R', workKey: '42', scopes: ['pr', 'src/a'], holder: 'A', ttlMs: 10 }
const publish: Commit = { repoId: 'R', workKey: '42', scope: 'pr', holder: 'A', generation: '4', op: 'publish', digest: 'd1' }

// A simulated destination that owns the leases, the effects, the receipts and the clock.
// A holds generation 4 until time 10. gate pauses a commit after the caller sent it.
function fixture() {
  const authority: RepositoryState = { leases: new Map(), receipts: new Map() }
  const receipts = new Map<string, Commit>()
  const f = {
    now: 0, effects: [] as string[], receipts, calls: 0,
    gate: async () => {}, after: () => {},
    destination: {
      fenced: true,
      async transact(repoId, decide) {
        f.calls++
        await f.gate()
        assert.equal(repoId, 'R')
        const { write, result } = decide(structuredClone({ leases: authority.leases, receipts }), f.now)
        if (write) {
          receipts.set(write.op, write)
          f.effects.push(write.scope + ':' + write.digest)
        }
        f.after()
        return result
      },
    } as Destination,
    commit: (change: Partial<Commit> = {}) => commitEffect({ ...publish, ...change }, f.destination),
    claims: { transact: (_repo, decide) => decide(authority, f.now) } as ConditionalStore,
    acquire: (expectedGeneration: string, op: string, more = {}) =>
      claim({ ...lease, action: 'acquire', expectedGeneration, op, ...more }, f.claims),
    transfer: () => changeHolder({ ...lease, expectedGeneration: '4', op: 'move', action: 'transfer', nextHolder: 'B' }, f.claims),
    saved: () => [f.effects.length, receipts.size],
  }
  for (const g of [0, 1, 2]) {
    f.acquire(String(g), 'grant' + g)
    f.acquire(String(g + 1), 'release' + g, { action: 'release' })
  }
  assert.deepEqual(f.acquire('3', 'grant3'), { generation: '4', expiresAtMs: 10 })
  return f
}

test('a holder replaced while its commit waits writes nothing, and the new holder can commit', async () => {
  const f = fixture()
  f.gate = async () => { if (f.calls === 1) assert.deepEqual(f.transfer(), { generation: '5', expiresAtMs: 10 }) }
  assert.equal(await f.commit(), 'lost')
  assert.deepEqual(f.saved(), [0, 0])
  // The new holder is not enough with the old generation, and the old holder is not enough with the new one.
  assert.equal(await f.commit({ holder: 'B' }), 'lost')
  assert.equal(await f.commit({ generation: '5' }), 'lost')
  const next = { ...publish, holder: 'B', generation: '5' }
  assert.deepEqual(await f.commit(next), { receipt: next })
  assert.deepEqual(f.effects, ['pr:d1'])
  // The first worker resumes again under the same key and cannot claim that result.
  assert.equal(await f.commit(), 'conflict')
  assert.deepEqual(f.saved(), [1, 1])
})

test('waiting until exact expiry loses, even with an unchanged generation', async () => {
  for (const [time, expected] of [[9, 1], [10, 0], [11, 0]]) {
    const f = fixture()
    f.gate = async () => { f.now = time }
    assert.deepEqual(await f.commit(), expected ? { receipt: publish } : 'lost')
    assert.deepEqual(f.saved(), [expected, expected])
  }
})

test('a revoked grant publishes nothing, while separately granted repair continues', async () => {
  const f = fixture()
  assert.ok(typeof f.acquire('0', 'repair', { workKey: 'base-fix', scopes: ['repair'], holder: 'C' }) === 'object')
  f.gate = async () => { if (f.calls === 1) f.acquire('4', 'revoke', { action: 'release' }) }
  assert.equal(await f.commit(), 'lost')
  assert.deepEqual(f.saved(), [0, 0])
  const repair = { ...publish, workKey: 'base-fix', scope: 'repair', holder: 'C', generation: '1', op: 'fix' }
  assert.deepEqual(await f.commit(repair), { receipt: repair })
  assert.deepEqual(f.effects, ['repair:d1'])
})

test('a destination that cannot fence the write is never asked to write', async () => {
  const f = fixture()
  for (const fenced of [false, undefined]) {
    f.destination.fenced = fenced as boolean
    assert.equal(await f.commit(), 'unsupported')
  }
  assert.equal(f.calls, 0)
  f.destination.fenced = true
  for (const time of [NaN, undefined]) {
    f.now = time as number
    assert.equal(await f.commit(), 'unsupported')
  }
  assert.deepEqual(f.saved(), [0, 0])
})

test('a lost reply is recovered once by its key, and changed content conflicts', async () => {
  const f = fixture()
  f.after = () => { throw new Error('connection lost') }
  assert.equal(await f.commit(), 'uncertain')
  f.after = () => {}
  f.now = 10
  // The receipt is history. It is returned after expiry and after a handover, without a second effect.
  assert.deepEqual(await f.commit(), { receipt: publish })
  assert.deepEqual(f.acquire('4', 'replace', { holder: 'B' }), { generation: '5', expiresAtMs: 20 })
  assert.deepEqual(await f.commit(), { receipt: publish })
  for (const change of [{ digest: 'd2' }, { scope: 'src/a' }, { holder: 'B' }, { generation: '5' }, { workKey: '43' }])
    assert.equal(await f.commit(change), 'conflict', JSON.stringify(change))
  assert.equal(await f.commit({ op: 'again' }), 'lost')
  assert.deepEqual(f.saved(), [1, 1])
})

test('two hosts racing one operation commit one effect', async () => {
  const f = fixture()
  const both = Promise.withResolvers<void>()
  f.gate = async () => { if (f.calls === 2) both.resolve(); await both.promise }
  assert.deepEqual(await Promise.all([f.commit(), f.commit()]), [{ receipt: publish }, { receipt: publish }])
  assert.deepEqual(f.saved(), [1, 1])
})

test('unknown work, a scope outside the lease and incomplete requests write nothing', async () => {
  const f = fixture()
  assert.equal(await f.commit({ workKey: '43' }), 'lost')
  assert.equal(await f.commit({ scope: 'src/b' }), 'lost')
  const calls = f.calls
  for (const change of [{ repoId: '' }, { workKey: ' ' }, { scope: '' }, { holder: '' }, { op: '' }, { digest: '' }, { generation: '0' }, { generation: '04' }])
    assert.equal(await f.commit(change), 'conflict', JSON.stringify(change))
  assert.equal(f.calls, calls)
  assert.deepEqual(f.saved(), [0, 0])
})

test('an earlier lease snapshot would let the old holder write, so fenced has to be true', async () => {
  // A known bad destination. It claims to be fenced but decides on a copy read before the wait.
  const f = fixture()
  let stale: RepositoryState['leases']
  f.claims.transact('R', ({ leases }) => { stale = structuredClone(leases); return 'lost' })
  f.transfer()
  const writes: Commit[] = []
  const bad: Destination = { fenced: true, async transact(_repo, decide) {
    const { write, result } = decide({ leases: stale, receipts: new Map() }, 0)
    if (write) writes.push(write)
    return result
  } }
  assert.deepEqual(await commitEffect(publish, bad), { receipt: publish })
  assert.equal(writes.length, 1)
  assert.equal(await f.commit(), 'lost')
})
