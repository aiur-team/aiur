import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { Worker } from 'node:worker_threads'
import { enroll, type EnrollmentStore } from './enroll.ts'
import { revokeBinding } from './revoke.ts'
import { enrollmentStore } from './store.ts'

const peer = { gateway: 'G', device: 'phone' }
const request = { ...peer, approvalRef: 'X', operationId: 'K' }
const approval = { ...peer, issuedAt: 100, expiresAt: 700, status: 'approved' } as const

function fixture(t: TestContext, options?: { returnArrays: boolean, readBigInts: boolean }) {
  const root = mkdtempSync(join(tmpdir(), 'pairing-'))
  const path = join(root, 'pairings.db')
  const connections: DatabaseSync[] = []
  function open() {
    const db = new DatabaseSync(path, options ?? {})
    connections.push(db)
    return db
  }
  t.after(() => {
    for (const db of connections) if (db.isOpen) db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const db = open()
  const store = enrollmentStore(db, () => 699)
  store.transact('G', state => {
    state.approvals.set('X', approval)
    state.approvals.set('Y', approval)
    state.approvals.set('Z', { ...approval, device: 'other' })
  })
  return { db, path, open, store }
}

for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
  test(`reopen enrollment with SQLite returnArrays=${returnArrays}, readBigInts=${readBigInts}`, t => {
    const { db, open, store } = fixture(t, { returnArrays, readBigInts })
    const callerRead = (connection: DatabaseSync) => connection.prepare('SELECT 1 AS n').get()
    const before = callerRead(db)
    const first = enroll(request, peer, store)
    assert.ok(typeof first === 'object')
    assert.equal(first.generation, 1)

    const remote = { ...peer, gateway: 'H' }
    const other = { ...request, ...remote }
    assert.equal(enroll(other, remote, store), 'mismatch')
    store.transact('H', state => state.approvals.set('X', { ...approval, ...remote }))
    const second = enroll(other, remote, store)
    assert.ok(typeof second === 'object')
    assert.notEqual(second.binding, first.binding)
    assert.deepEqual(callerRead(db), before)
    db.close()

    const next = open(), recovered = enrollmentStore(next, () => 900)
    assert.deepEqual(callerRead(next), before)
    assert.deepEqual(enroll(request, peer, recovered), first)
    assert.equal(enroll({ ...request, approvalRef: 'Y' }, peer, recovered), 'mismatch')
    assert.equal(enroll({ ...request, operationId: 'second' }, peer, recovered), 'used')
    assert.equal(revokeBinding({ ...peer, ...first }, peer, recovered), 'revoked')
    next.close()

    const last = open(), reopened = enrollmentStore(last, () => 901)
    assert.equal(enroll(request, peer, reopened), 'revoked')
    assert.deepEqual(enroll(other, remote, reopened), second)
    assert.deepEqual(callerRead(last), before)
  })
}

test('lose the committed reply, reopen and recover only the same peer, approval and operation', t => {
  const { db, open, store } = fixture(t)
  const interrupted: EnrollmentStore = {
    transact(gateway, decide) {
      store.transact(gateway, decide)
      throw Error('reply lost after commit')
    },
  }
  assert.equal(enroll(request, peer, interrupted), 'unavailable')
  db.close()
  const recovered = enrollmentStore(open(), () => 900)
  assert.equal(enroll({ ...request, approvalRef: 'Y' }, peer, recovered), 'mismatch')
  const other = { ...peer, device: 'other' }
  assert.equal(enroll({ ...request, ...other, approvalRef: 'Z' }, other, recovered), 'mismatch')
  const result = enroll(request, peer, recovered)
  assert.ok(typeof result === 'object')
  assert.equal(result.generation, 1)
  assert.deepEqual(enroll(request, peer, recovered), result)
  assert.equal(enroll({ ...request, operationId: 'second' }, peer, recovered), 'used')
  recovered.transact('G', state => {
    assert.deepEqual([...state.approvals.values()].map(a => a.status).sort(), ['approved', 'approved', 'used'])
    assert.deepEqual([...state.receipts], [['K', { ...request, ...result }]])
    assert.deepEqual([...state.bindings], [['phone', { ...peer, ...result, active: true }]])
  })
})

test('interrupt each write, including the used mark, and retry after reopening', t => {
  for (const [kind, action] of [['approvals', 'UPDATE'], ['bindings', 'INSERT'], ['receipts', 'INSERT']]) {
    const { db, open, store } = fixture(t)
    db.exec(`CREATE TEMP TRIGGER interrupt AFTER ${action} ON device_enrollment
      WHEN NEW.kind='${kind}' BEGIN SELECT RAISE(ABORT, 'interrupted'); END`)
    assert.equal(enroll(request, peer, store), 'unavailable', kind)
    assert.equal(db.isTransaction, false)
    db.close()
    const next = enrollmentStore(open(), () => 699)
    next.transact('G', state => {
      assert.deepEqual(state.approvals.get('X'), approval)
      assert.equal(state.bindings.size, 0)
      assert.equal(state.receipts.size, 0)
    })
    const only = enroll(request, peer, next)
    assert.ok(typeof only === 'object')
    assert.equal(only.generation, 1)
  }
})

test('two launchers redeem one approval, lose the answers and recover one winner after expiry', async t => {
  const { path, db, open } = fixture(t)
  db.close()
  const start = new Int32Array(new SharedArrayBuffer(4))
  const source = `import { DatabaseSync } from 'node:sqlite'
    import { parentPort, workerData } from 'node:worker_threads'
    import { enroll } from ${JSON.stringify(new URL('./enroll.ts', import.meta.url).href)}
    import { enrollmentStore } from ${JSON.stringify(new URL('./store.ts', import.meta.url).href)}
    const { path, start, job, peer } = workerData
    const db = new DatabaseSync(path, { timeout: 5000 })
    parentPort.postMessage('ready')
    Atomics.wait(start, 0, 0, 10000)
    const result = enroll(job, peer, enrollmentStore(db, () => 699))
    db.close()
    parentPort.postMessage(typeof result === 'object' ? 'lost' : result)`
  const jobs = [request, { ...request, operationId: 'L' }]
  const workers = jobs.map(job => new Worker(new URL('data:text/javascript,' + encodeURIComponent(source)), {
    workerData: { path, start, job, peer },
  }))
  t.after(async () => { await Promise.all(workers.map(worker => worker.terminate())) })
  await Promise.all(workers.map(worker => once(worker, 'message')))
  const replies = workers.map(worker => once(worker, 'message').then(([message]) => message))
  Atomics.store(start, 0, 1)
  Atomics.notify(start, 0)
  const answers = await Promise.all(replies)
  assert.deepEqual(answers.toSorted(), ['lost', 'used'])
  const winner = jobs[answers.indexOf('lost')]
  const next = enrollmentStore(open(), () => 700)
  assert.equal(enroll(jobs[answers.indexOf('used')], peer, next), 'used')
  const result = enroll(winner, peer, next)
  assert.ok(typeof result === 'object')
  assert.equal(result.generation, 1)
  assert.deepEqual(enroll(winner, peer, next), result)
  next.transact('G', state => {
    assert.equal(state.bindings.size, 1)
    assert.deepEqual([...state.receipts], [[winner.operationId, { ...winner, ...result }]])
  })
})

test('take the lock before sampling time, reject nested writers and preserve another transaction', t => {
  const { db, store, open } = fixture(t)
  const contender = open()
  const locked: boolean[] = []
  const timed = enrollmentStore(db, () => {
    locked.push(db.isTransaction)
    assert.throws(() => contender.exec('BEGIN IMMEDIATE'), /locked/)
    return 700
  })
  assert.equal(enroll(request, peer, timed), 'expired')
  assert.deepEqual(locked, [true])
  db.exec('BEGIN IMMEDIATE')
  assert.equal(enroll(request, peer, store), 'unavailable')
  assert.equal(db.isTransaction, true)
  assert.equal(enroll(request, peer, enrollmentStore(contender, () => 699)), 'unavailable')
  db.exec('ROLLBACK')
  assert.ok(typeof enroll(request, peer, store) === 'object')
})

test('reject a delayed asynchronous decision without consuming an approval', t => {
  const { store } = fixture(t)
  assert.throws(() => store.transact('G', async state => {
    state.approvals.set('X', { ...approval, status: 'used' })
    await Promise.resolve()
  }), /synchronous/)
  assert.ok(typeof enroll(request, peer, store) === 'object')
})

test('a receipt cannot be rewritten, reassigned or issued twice under one approval', t => {
  const { store, db } = fixture(t)
  const only = enroll(request, peer, store)
  assert.ok(typeof only === 'object')
  for (const receipt of [
    { ...request, ...only, approvalRef: 'Y' },
    { ...request, ...only, operationId: 'new' },
  ]) {
    assert.throws(() => store.transact('G', state => {
      state.receipts.set(receipt.operationId, receipt)
    }))
    assert.equal(db.isTransaction, false)
  }
  assert.deepEqual(enroll(request, peer, store), only)
  assert.equal(enroll({ ...request, operationId: 'new' }, peer, store), 'used')
})

test('gateway isolation, denied changes and exact retries do not update records', t => {
  const { db, store } = fixture(t)
  const query = () => db.prepare('SELECT total_changes() AS writes').get()?.writes
  const saved = enroll(request, peer, store)
  assert.ok(typeof saved === 'object')
  const before = query()
  const remote = { ...peer, gateway: 'H' }
  assert.equal(enroll({ ...request, ...remote }, remote, store), 'mismatch')
  assert.deepEqual(enroll(request, peer, store), saved)
  assert.throws(() => store.transact('G', s => s.bindings.clear()))
  assert.throws(() => store.transact('H', s => s.approvals.set('X', approval)))
  assert.equal(query(), before)
  db.close()
  assert.equal(enroll(request, peer, store), 'unavailable')
})
