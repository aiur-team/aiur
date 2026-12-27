import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { commitQueue, type QueueCommit, type QueueReceipt, type QueueWriter } from './commit.ts'
import { editQueue, type QueueStore } from './queue.ts'

const main = {
  queue: 'main', revision: 'r4', order: ['P/42', 'Q/42'], holds: ['Q/42'],
  weights: { P: 7, Q: 3 }, weeklyBps: { team: { P: 6000, Q: 4000 } },
  projects: { 'P/42': 'P', 'Q/42': 'Q' },
  accounts: ['team', 'desk'].map(alias => ({ alias, provider: 'one', accountRef: 'pool' })),
}
const share: QueueCommit = {
  queue: 'main', actor: 'Ada', key: 'K', expected: 'r4', preview: false, change: 'weeklyBps',
  order: main.order, holds: main.holds, weights: main.weights, weeklyBps: { team: { P: 4000, Q: 6000 } },
}
const move: QueueCommit = {
  ...share, actor: 'Bo', change: 'order', order: ['Q/42', 'P/42'], weeklyBps: main.weeklyBps,
}

// Two authenticated writers share one local file. Simulate the grants, dropped reply and crash point.
test('two editors preview r4. Recover the lost r5 receipt after restart and r6 without another queue read', t => {
  const root = mkdtempSync(join(tmpdir(), 'aiur-queue-'))
  const path = join(root, 'queue.sqlite')
  let db = new DatabaseSync(path)
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }) })
  db.exec('CREATE TABLE head(rev INTEGER, doc TEXT); CREATE TABLE seen(id TEXT PRIMARY KEY, receipt TEXT)')
  db.prepare('INSERT INTO head VALUES (4, ?)').run(JSON.stringify(main))
  const head = () => JSON.parse(db.prepare('SELECT doc FROM head').get()!.doc as string)
  const count = () => db.prepare('SELECT COUNT(*) AS count FROM seen').get()!.count
  let fault = 'lost', reads = 0
  function writer(actor: string): QueueWriter {
    return {
      transact(queue, decide) {
        db.exec('BEGIN IMMEDIATE')
        try {
          const result = decide({
            actor, allowed: id => id === queue && id === 'main',
            read() { reads++; return head() },
            get nextRevision() { return 'r' + db.prepare('SELECT rev + 1 AS n FROM head').get()!.n },
            receipt(id) {
              const row = db.prepare('SELECT receipt FROM seen WHERE id = ?').get(id)
              if (row) return JSON.parse(row.receipt as string)
            },
            save(id, next, receipt) {
              db.prepare('UPDATE head SET rev = rev + 1, doc = ?').run(JSON.stringify({ ...head(), ...next }))
              if (fault === 'crash') throw Error('interrupted before receipt')
              db.prepare('INSERT INTO seen VALUES (?, ?)').run(id, JSON.stringify(receipt))
            },
          })
          db.exec('COMMIT')
          if (fault === 'lost') throw Error('lost reply')
          return result
        } finally {
          if (db.isTransaction) db.exec('ROLLBACK')
        }
      },
    }
  }
  for (const edit of [share, move]) {
    assert.deepEqual(editQueue({ ...edit, preview: true }, { allowed: () => true, read: head }),
      { revision: 'r4', changed: [edit.change] })
  }
  assert.equal(commitQueue(share, writer('Ada')), 'unavailable')
  assert.equal(head().revision, 'r5')
  assert.deepEqual(head().weeklyBps, share.weeklyBps)
  const first = JSON.parse(db.prepare('SELECT receipt FROM seen').get()!.receipt as string)
  assert.deepEqual(first, { queue: 'main', actor: 'Ada', key: 'K', digest: first.digest, revision: 'r5' })
  assert.match(first.digest, /^[a-f0-9]{64}$/)
  db.close()
  db = new DatabaseSync(path)
  fault = ''
  assert.equal(commitQueue(move, writer('Bo')), 'conflict')
  const reviewed = { ...move, expected: 'r5', weeklyBps: share.weeklyBps }
  fault = 'crash'
  assert.equal(commitQueue(reviewed, writer('Bo')), 'unavailable')
  assert.deepEqual([head().revision, count()], ['r5', 1])
  fault = ''
  assert.equal(typeof commitQueue(reviewed, writer('Bo')), 'object')
  const before = reads
  assert.deepEqual(commitQueue(share, writer('Ada')), first)
  assert.equal(reads, before)
  assert.deepEqual(head(), { ...main, revision: 'r6', order: move.order, weeklyBps: share.weeklyBps })
  assert.equal(count(), 2)
})

// Simulate queue grants independently from the feature editor and BO-25 reservations.
function fixture() {
  const state = {
    head: structuredClone(main) as NonNullable<ReturnType<QueueStore['read']>>,
    actor: 'Ada', queue: 'main', grants: new Set(['feature:edit', 'queue:edit']),
    receipts: new Map<string, QueueReceipt>(), reads: 0, lookups: 0, saves: 0, reserved: 20,
    during: (_step: string) => {},
  }
  const writer: QueueWriter = {
    transact(queue, decide) {
      return decide({
        get actor() { return state.actor },
        allowed: id => queue === id && id === state.queue && state.grants.has('queue:edit'),
        receipt(id) { state.lookups++; state.during('receipt'); return state.receipts.get(id) },
        read() { state.reads++; state.during('read'); return state.head },
        get nextRevision() { state.during('revision'); return 'r' + (5 + state.saves) },
        save(id, next, receipt) {
          state.head = { ...state.head, ...next }
          state.receipts.set(id, receipt)
          state.saves++
        },
      })
    },
  }
  return { state, writer }
}

test('append B exactly once despite a stale tracker. Bind receipt to actor, queue, named change and full input', () => {
  const { state, writer } = fixture()
  state.head = { ...state.head, order: ['P/42'] }
  const append: QueueCommit = { ...share, change: 'order', weeklyBps: main.weeklyBps }
  const first = commitQueue(append, writer)
  assert.ok(typeof first === 'object')
  const receipt = { ...first }
  first.revision = 'modified'
  assert.equal(commitQueue({ ...append, key: 'other', order: ['P/42'] }, writer), 'conflict')
  for (const change of [
    { expected: 'r5' }, { change: 'hold' as const }, { holds: [] }, { weights: { P: 6, Q: 4 } },
    { order: ['Q/42', 'P/42'] }, { weeklyBps: share.weeklyBps },
  ]) assert.equal(commitQueue({ ...append, ...change }, writer), 'conflict')
  assert.deepEqual(commitQueue({ ...append, weights: { Q: 3, P: 7 } }, writer), receipt)
  state.actor = 'Bo'
  assert.equal(commitQueue(append, writer), 'denied')
  assert.equal(commitQueue({ ...append, actor: 'Bo' }, writer), 'conflict')
  state.actor = 'Ada'
  state.queue = 'second'
  assert.equal(commitQueue(append, writer), 'denied')
  assert.equal(commitQueue({ ...append, queue: 'second' }, writer), 'conflict')
  assert.deepEqual(state.head.order, ['P/42', 'Q/42'])
  assert.equal(state.saves, 1)
})

test('a feature grant alone cannot read or commit. A revoked grant blocks both receipt lookup and recovery', () => {
  const { state, writer } = fixture()
  state.grants.delete('queue:edit')
  assert.equal(commitQueue(share, writer), 'denied')
  assert.deepEqual([state.reads, state.lookups, state.saves], [0, 0, 0])
  state.grants.add('queue:edit')
  const original = commitQueue(share, writer)
  assert.ok(typeof original === 'object')
  state.grants.clear()
  assert.equal(commitQueue(share, writer), 'denied')
  assert.deepEqual([state.reads, state.lookups, state.saves], [1, 1, 1])
  state.grants.add('queue:edit')
  state.during = () => state.grants.clear()
  assert.equal(commitQueue(share, writer), 'denied')
  state.during = () => {}
  state.grants.add('queue:edit')
  assert.deepEqual(commitQueue(share, writer), original)
})

test('a grant change during commit prevents further reads and writes', () => {
  for (const step of ['receipt', 'read', 'revision']) {
    const { state, writer } = fixture()
    state.during = phase => { if (phase === step) state.actor = 'Bo' }
    assert.equal(commitQueue(share, writer), 'denied')
    assert.equal(state.reads, step === 'receipt' ? 0 : 1)
    assert.equal(state.saves, 0)
  }
})

test('revalidate the reviewed field only. A move cannot lift a hold and aliased shares cannot overbook one pool', () => {
  const { state, writer } = fixture()
  for (const change of [
    { ...move, actor: 'Ada', holds: [] }, { change: 'weights' }, { change: 'unknown' },
    { weeklyBps: { team: { P: 6000 }, desk: { Q: 5000 } } },
    { change: 'hold', holds: [], weeklyBps: main.weeklyBps },
    { change: 'release', holds: ['Q/42', 'P/42'], weeklyBps: main.weeklyBps },
    { change: 'hold', holds: ['P/42'], weeklyBps: main.weeklyBps },
    { actor: '' }, { preview: true }, { key: '' }, { expected: '' }, { order: ['42'] }, { holds: [() => 1] },
  ]) assert.equal(commitQueue({ ...share, ...change } as QueueCommit, writer), 'invalid')
  assert.deepEqual(state.head, main)
  assert.equal(state.receipts.size, 0)
  const hold: QueueCommit = { ...share, change: 'hold', holds: ['Q/42', 'P/42'], weeklyBps: main.weeklyBps }
  assert.equal(typeof commitQueue(hold, writer), 'object')
  assert.equal(typeof commitQueue({ ...hold, expected: 'r5', key: 'release', change: 'release', holds: [] }, writer), 'object')
  assert.deepEqual(state.head.holds, [])
})

test('restoring 7:3 at r6 cannot revive r4. Check both orders of competing editors and retain prior reservations', () => {
  for (const [one, two] of [[share, move], [move, share]]) {
    const { writer, state } = fixture()
    state.actor = one.actor
    const receipt = commitQueue(one, writer)
    assert.ok(typeof receipt === 'object')
    state.actor = two.actor
    assert.equal(commitQueue(two, writer), 'conflict')
    state.actor = one.actor
    assert.deepEqual(commitQueue(one, writer), receipt)
    assert.equal(state.reserved, 20)
    assert.equal(state.saves, 1)
  }
  const { writer, state } = fixture()
  const first: QueueCommit = { ...share, change: 'weights', weights: { P: 6, Q: 4 }, weeklyBps: main.weeklyBps }
  assert.equal(typeof commitQueue(first, writer), 'object')
  assert.equal(typeof commitQueue({ ...first, key: 'back', expected: 'r5', weights: main.weights }, writer), 'object')
  assert.equal(commitQueue({ ...first, key: 'unseen' }, writer), 'conflict')
  assert.deepEqual(state.head, { ...main, revision: 'r6' })
})

test('optional sidecar metadata does not change the reviewed input or its receipt', () => {
  const { writer, state } = fixture()
  const extra = { ...share, sidecar: 'button', digest: 'caller supplied' }
  const original = commitQueue(extra, writer)
  assert.ok(typeof original === 'object')
  assert.deepEqual(commitQueue(share, writer), original)
  assert.equal(state.saves, 1)
  assert.deepEqual(state.head, { ...main, revision: 'r5', weeklyBps: share.weeklyBps })
})

test('64 combinations of identity, scope, permission, replay, content and revision preserve every refusal', () => {
  let checked = 0
  const either = [true, false]
  for (const actor of either) for (const queue of either) for (const grant of either) {
    for (const replay of either) for (const same of either) for (const fresh of either) {
      const { writer, state } = fixture()
      const initial = replay ? commitQueue(share, writer) : undefined
      const before = structuredClone({ head: state.head, receipts: state.receipts })
      if (!actor) state.actor = 'other'
      if (!queue) state.queue = 'second'
      if (!grant) state.grants.clear()
      const proposal = {
        ...share, expected: fresh ? 'r4' : 'r3',
        weeklyBps: same ? share.weeklyBps : { team: { P: 5000, Q: 5000 } },
      }
      const decision = commitQueue(proposal, writer)
      if (actor && queue && grant && !replay && fresh) {
        assert.ok(typeof decision === 'object')
        assert.deepEqual(state.head, { ...main, revision: 'r5', weeklyBps: proposal.weeklyBps })
        assert.equal(state.receipts.size, 1)
      } else {
        const expected = !actor || !queue || !grant ? 'denied' : replay && fresh && same ? initial : 'conflict'
        assert.deepEqual(decision, expected)
        assert.deepEqual({ head: state.head, receipts: state.receipts }, before)
      }
      checked++
    }
  }
  assert.equal(checked, 64)
})
