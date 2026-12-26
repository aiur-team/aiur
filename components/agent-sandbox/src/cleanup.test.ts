import assert from 'node:assert/strict'
import test from 'node:test'
import { finish, type Capacity, type Host, type Tree, type TreeState } from './cleanup.ts'

const tree: Tree = { host: 'alpha', boot: 'b1', grant: 'build-1', binding: 'X' }
const seen = (treeEmpty: boolean, released: boolean) => ({ kind: 'observed', host: 'alpha', boot: 'b1', binding: 'X', treeEmpty, released })
const unknown = { kind: 'cleanupUnknown', binding: 'X' }

// Simulated host and capacity owner. No process is started or stopped.
function machine() {
  const f = {
    state: { ...tree, members: 2, sealed: true } as TreeState | null,
    // The worker's build slot and the session that stays resident are separate grants.
    reserved: new Map([['build-1', 'X'], ['resident-1', 'S']]),
    receipts: new Map<string, Tree>(), stops: 0, frees: 0,
    fail: '' as '' | 'stop' | 'observe' | 'lookup' | 'before' | 'reply',
  }
  const key = (t: Tree) => JSON.stringify([t.host, t.boot, t.grant, t.binding])
  const host: Host = {
    async stop() { f.stops++; if (f.fail === 'stop') throw new Error('timeout') },
    async observe() { if (f.fail === 'observe') throw new Error('observer restarting'); return f.state },
  }
  const capacity: Capacity = {
    async released(t) { if (f.fail === 'lookup') throw new Error('offline'); return f.receipts.get(key(t)) ?? null },
    async release(t) {
      if (f.fail === 'before') throw new Error('offline')
      if (!f.receipts.has(key(t))) {
        if (f.reserved.get(t.grant) !== t.binding) throw new Error('grant belongs to another worker')
        f.reserved.delete(t.grant)
        f.frees++
        f.receipts.set(key(t), t)
      }
      if (f.fail === 'reply') throw new Error('reply lost')
      return f.receipts.get(key(t))!
    },
  }
  return Object.assign(f, { capacity, finish: (target = tree) => finish(target, host, capacity) })
}

test('a parent exit with a helper alive keeps the slot, and an empty tree releases it once', async () => {
  const f = machine()
  f.state!.members = 1
  assert.deepEqual(await f.finish(), seen(false, false))
  assert.ok(f.reserved.has('build-1'))
  // The count reached zero, but the host still lets a child join.
  Object.assign(f.state!, { members: 0, sealed: false })
  assert.deepEqual(await f.finish(), seen(false, false))
  f.state!.sealed = true
  assert.deepEqual(await f.finish(), seen(true, true))
  assert.deepEqual(await f.finish(), seen(true, true))
  assert.deepEqual([f.frees, [...f.reserved.keys()]], [1, ['resident-1']])
  assert.equal(f.stops, 3, 'a finished tree is not stopped again')
})

test('a lost release reply stays unconfirmed until the saved release is found', async () => {
  const f = machine()
  f.state!.members = 0
  f.fail = 'reply'
  assert.deepEqual(await f.finish(), seen(true, false))
  // A new observer starts while the capacity owner is offline.
  f.fail = 'lookup'
  assert.deepEqual(await f.finish(), seen(true, false))
  f.fail = ''
  // The host has since forgotten the tree.
  f.state = null
  assert.deepEqual(await f.finish(), seen(true, true))
  assert.equal(f.frees, 1)
})

test('a release that never arrived is sent again', async () => {
  const f = machine()
  f.state!.members = 0
  f.fail = 'before'
  assert.deepEqual(await f.finish(), seen(true, false))
  assert.ok(f.reserved.has('build-1'))
  f.fail = ''
  assert.deepEqual(await f.finish(), seen(true, true))
  assert.equal(f.frees, 1)
})

test('unknown cleanup keeps the slot through an observer restart', async () => {
  const f = machine()
  f.fail = 'observe'
  assert.deepEqual(await f.finish(), unknown)
  f.fail = ''
  for (const state of [null, { ...tree, members: NaN, sealed: true }, { ...tree, members: -1, sealed: true }]) {
    f.state = state
    assert.deepEqual(await f.finish(), unknown)
  }
  // A blank name is refused before the host is asked to stop anything.
  const stops = f.stops
  f.state = { ...tree, grant: ' ', members: 0, sealed: true }
  assert.deepEqual(await f.finish({ ...tree, grant: ' ' }), unknown)
  assert.equal(f.stops, stops)
  assert.equal(f.frees, 0)
  // A lost stop reply does not matter once the host confirms the tree is empty.
  f.state = { ...tree, members: 0, sealed: true }
  f.fail = 'stop'
  assert.deepEqual(await f.finish(), seen(true, true))
})

test('an empty tree from another boot, grant, host or binding frees nothing', async () => {
  for (const change of [{ boot: 'b0' }, { grant: 'build-0' }, { host: 'beta' }, { binding: 'W' }]) {
    const f = machine()
    f.state = { ...tree, ...change, members: 0, sealed: true }
    assert.deepEqual(await f.finish(), unknown)
    f.receipts.set(JSON.stringify(Object.values(tree)), { ...tree, ...change })
    assert.deepEqual(await f.finish(), unknown, 'a mismatched release is not accepted')
    assert.equal(f.frees, 0)
  }
  // An old worker's cleanup arrives after its grant went to a new worker.
  const f = machine()
  f.reserved.set('build-1', 'Y')
  f.state!.members = 0
  assert.deepEqual(await f.finish(), seen(true, false))
  assert.equal(f.reserved.get('build-1'), 'Y')
  // The owner answers with a release for a different tree.
  f.capacity.release = async t => ({ ...t, binding: 'Y' })
  assert.deepEqual(await f.finish(), seen(true, false))
})
