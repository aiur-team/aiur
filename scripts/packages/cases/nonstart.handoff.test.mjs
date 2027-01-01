// Real installed owners, independent connections. The launch and billing services use a local SQLite fixture.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { reserve, spendSchema } from '@aiur/spend-limits/reserve'
import { releaseNonStart } from '@aiur/spend-limits/settle'

const intent = { key: 'deploy', intentDigest: 'draft' }
const job = { project: 'garden', run: 'build', account: 'alias', provider: 'local', initiative: 'lab',
  unit: 'turns', ceiling: '5', enforcementRef: 'hard-5', policyRev: 'v1', windows: ['first'] }

function grant(db, request) {
  const { project, provider, run, attempt, account, initiative, policyRev, enforcementRef, unit, ceiling } = request
  db.prepare("INSERT INTO spend_grants VALUES (?, ?, ?, ?, ?, 'payer', ?, ?, ?, ?, ?, 'verified', 1, 'blocked')")
    .run(project, provider, run, attempt, account, initiative, policyRev, enforcementRef, unit, ceiling)
}

function firstAdmission(db) {
  db.exec(spendSchema)
  db.exec(`INSERT INTO spend_policy VALUES (1, 'v1', 1, 1);
    INSERT INTO spend_windows VALUES ('cycle', 'first', 'v1', 'turns', '5', 'payer', NULL, NULL, NULL);
    CREATE TABLE provider (attempt TEXT PRIMARY KEY, outcome TEXT NOT NULL);
    CREATE TABLE billing (attempt TEXT PRIMARY KEY, final INTEGER NOT NULL);`)
  const { attempt } = reserveAttempt(intent, db)
  const request = { ...job, key: intent.key, attempt }
  grant(db, request)
  const { limitRef } = reserve(request, db)
  assert.ok(limitRef)
  const binding = { attempt, payload: { inputHash: 'brief', revision: 'draft', deadlineMs: 100, limitRef } }
  assert.deepEqual(reserveAttempt(intent, db, binding), { attempt, admitted: true })
  return binding
}

function refused(db, attempt) {
  const row = db.prepare('SELECT outcome FROM provider WHERE attempt=?').get(attempt)
  return row && JSON.parse(row.outcome)
}

async function recover(db, binding, replied = () => {}) {
  const result = await recoverAttempt(intent.key, 0, {
    reservations: db, sessions: { transact: (_, decide) => decide(undefined).result },
    access: () => 'result', refusal: async attempt => { const proof = refused(db, attempt); replied(); return proof },
    lookup: assert.fail, cancel: assert.fail,
  })
  if (result === 'uncertain') return result
  assert.equal(result.disposition, 'ProvenNonStart')
  const { attempt, requestRef } = result
  return releaseNonStart({ limitRef: binding.payload.limitRef, requestRef }, db, {
    permits: ref => ref === binding.payload.limitRef,
    refusal() {
      const proof = refused(db, attempt)
      const charge = db.prepare('SELECT final FROM billing WHERE attempt=?').get(attempt)
      if (!proof || charge?.final !== 0) return
      return { ...job, ...proof, account: 'payer', noCharge: true }
    },
  })
}

// Another writer takes the file as soon as the owner has replied, so Runner cannot confirm what it read.
async function recoverLocked(path, binding) {
  const reader = new DatabaseSync(path), writer = new DatabaseSync(path)
  let replies = 0
  try {
    const result = await recover(reader, binding, () => { replies++; writer.exec('BEGIN EXCLUSIVE') })
    return { result, replies }
  } finally {
    writer.close()
    reader.close()
  }
}

// An unknown result says nothing about the receipt. Look once more, for the same attempt, on a new connection.
async function reopen(path, binding) {
  const db = new DatabaseSync(path)
  try { return await recover(db, binding) } finally { db.close() }
}

const recheck = (results, look) => Promise.all(results.map(result => result === 'uncertain' ? look() : result))

async function race(t, path, actions) {
  const flag = new Int32Array(new SharedArrayBuffer(4))
  const workers = actions.map(action => new Worker(new URL(import.meta.url), { workerData: { action, path, flag } }))
  t.after(async () => { await Promise.all(workers.map(w => w.terminate())) })
  await Promise.all(workers.map(w => once(w, 'message')))
  const replies = workers.map(w => once(w, 'message').then(([reply]) => reply))
  Atomics.store(flag, 0, 1)
  Atomics.notify(flag, 0)
  return Promise.all(replies)
}

if (!isMainThread) {
  const { action, path, flag } = workerData
  const db = new DatabaseSync(path, { timeout: 5000 })
  parentPort.postMessage('ready')
  assert.notEqual(Atomics.wait(flag, 0, 0, 10000), 'timed-out')
  const result = action.binding ? await recover(db, action.binding) : reserve(action.request, db)
  db.close()
  parentPort.postMessage(result)
} else {
test('two callers recover a lost admission across a reset and free capacity for just one new worker', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'nonstart-')), path = join(dir, 'owner.db')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const first = new DatabaseSync(path)
  const binding = firstAdmission(first)
  first.close()
  const { attempt, payload } = binding
  const db = new DatabaseSync(path)
  t.after(() => db.close())
  db.exec("UPDATE spend_windows SET name='second', policyRev='v2'; UPDATE spend_policy SET revision='v2'")
  const next = ['a', 'b'].map(key => {
    const fresh = reserveAttempt({ key, intentDigest: 'replacement' }, db)
    const request = { ...job, key, attempt: fresh.attempt, policyRev: 'v2', windows: ['second'] }
    grant(db, request)
    return { request }
  })
  assert.equal(await recover(db, binding), 'uncertain')
  assert.equal(reserve(next[0].request, db), 'exhausted')
  const proof = { ...payload, attempt, intentDigest: intent.intentDigest, requestRef: 'refusal-1',
    nonStart: 'denied', disposition: 'ProvenNonStart', fenced: 'attempt' }
  db.prepare('INSERT INTO provider VALUES (?, ?)').run(attempt, JSON.stringify(proof))
  assert.equal(await recover(db, binding), 'uncertain')
  assert.equal(reserve(next[0].request, db), 'exhausted')
  db.prepare('INSERT INTO billing VALUES (?, 0)').run(attempt)
  const expected = { requestRef: proof.requestRef, released: '5' }
  // Everything is proven now, but a reader that cannot confirm it releases nothing. Each look asks once and ends.
  for (let look = 0; look < 2; look++) assert.deepEqual(await recoverLocked(path, binding), { result: 'uncertain', replies: 1 })
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='spend_non_starts'").get(), undefined)
  assert.equal(reserve(next[0].request, db), 'exhausted')

  const both = await race(t, path, [{ binding }, { binding }])
  assert.ok(both.some(result => result !== 'uncertain'), 'one caller must settle it')
  assert.deepEqual(await recheck(both, () => reopen(path, binding)), [expected, expected])

  // The same race with its rare order fixed: one caller succeeds, then the other cannot confirm.
  const late = await recoverLocked(path, binding)
  assert.deepEqual(late, { result: 'uncertain', replies: 1 })
  const split = [await reopen(path, binding), late.result]
  assert.deepEqual(await recheck(split, () => reopen(path, binding)), [expected, expected])
  // Without the second look, or while the file stays locked, the unknown stays visible.
  assert.deepEqual(await recheck(split, () => 'uncertain'), [expected, 'uncertain'])
  assert.deepEqual(await recheck(split, async () => (await recoverLocked(path, binding)).result), [expected, 'uncertain'])
  assert.equal(db.prepare('SELECT count(*) AS n FROM spend_non_starts').get().n, 1)
  assert.deepEqual(reserveAttempt(intent, db, binding), { attempt, admitted: false })
  const replies = await race(t, path, next)
  assert.equal(replies.filter(reply => reply.held === '5').length, 1)
  assert.equal(replies.filter(reply => reply === 'exhausted').length, 1)
  assert.deepEqual(await recover(db, binding), expected)
  assert.equal(db.prepare('SELECT count(*) AS n FROM spend_holds WHERE open=1').get().n, 1)
  assert.equal(db.prepare('SELECT available FROM spend_windows').get().available, '5')
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='spend_settlements'").get(), undefined)
})
}
