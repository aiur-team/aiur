import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { applyMeasurement, usage, type Measurement } from '../group-usage/events.ts'
import type { ReserveRequest } from './quote.ts'
import { reserve, spendSchema } from './reserve.ts'
import { releaseNonStart, settle, type SettlementSource } from './settle.ts'

const identity = { project: 'P', provider: 'service', run: 'R', attempt: '2', account: 'Q', unit: 'turns' }
const request: ReserveRequest = { ...identity, key: 'k', account: 'login', initiative: 'lab', windows: ['short-1', 'week-1'],
  policyRev: 'v1', ceiling: '5', enforcementRef: 'bound-5' }

function open(t: TestContext, path: string) {
  const db = new DatabaseSync(path)
  t.after(() => { if (db.isOpen) db.close() })
  return db
}

function seed(db: DatabaseSync) {
  db.exec(spendSchema)
  db.exec(`INSERT INTO spend_policy VALUES (1, 'v1', 1, 2);
    INSERT INTO spend_grants VALUES ('P', 'service', 'R', '2', 'login', 'Q', 'lab', 'v1', 'bound-5', 'turns', '5', 'verified', 1, 'blocked');
    INSERT INTO spend_windows VALUES ('short', 'short-1', 'v1', 'turns', '5', 'Q', NULL, NULL, NULL),
      ('lab', 'week-1', 'v1', 'turns', '7', NULL, NULL, NULL, 'lab')`)
}

function owner(t: TestContext, path = ':memory:') {
  const db = open(t, path)
  seed(db)
  const hold = reserve(request, db)
  assert.ok(typeof hold === 'object')
  return { db, limitRef: hold.limitRef }
}

// Measurements and corrections use the actual Usage Ledger. The runner's terminal proof is a local fixture.
function measure(db: DatabaseSync, amount: number | null, version = 1, change: Partial<Measurement> = {}) {
  const receipt = applyMeasurement({ ...identity, kind: 'event', stream: 'worker', event: 1, epoch: 1,
    version, amount, ...change }, db)
  assert.ok(typeof receipt === 'object' && receipt.usageRef)
  return receipt.usageRef
}

function source(db: DatabaseSync, limitRef: string, usageRef: string): SettlementSource {
  return {
    stop: () => ({ ...identity, limitRef, stopped: true, stopReceipt: 'stop-2' }),
    currentUsage: () => usage.attempt({ usageRef }, { db, permits: project => project === 'P' }),
  }
}

function balances(db: DatabaseSync) {
  const query = db.prepare('SELECT available FROM spend_windows ORDER BY name')
  query.setReturnArrays(false)
  return query.all().map(row => row.available)
}

for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
  test(`reserve and settle once with SQLite returnArrays=${returnArrays}, readBigInts=${readBigInts}`, t => {
    const db = new DatabaseSync(':memory:', { returnArrays, readBigInts })
    t.after(() => db.close())
    const hostRead = () => db.prepare('SELECT 1 AS n').get()
    const before = hostRead()
    seed(db)
    const hold = reserve(request, db)
    assert.ok(typeof hold === 'object', String(hold))
    assert.equal(hold.held, '5')
    assert.deepEqual(reserve(request, db), hold)
    const next = nextRequest(db, '2')
    assert.equal(reserve(next, db), 'exhausted')
    assert.equal(db.prepare('SELECT 1 FROM spend_holds WHERE open=1').all().length, 1)

    for (let i = 0; i < 2; i++) {
      assert.deepEqual(record(db, hold.limitRef, 3), { charged: '3', released: '2' })
      assert.deepEqual(balances(db), ['2', '4'])
      assert.equal(db.prepare('SELECT 1 FROM spend_holds WHERE open=1').all().length, 0)
      assert.equal(db.prepare('SELECT 1 FROM spend_settlements').all().length, 1)
    }
    assert.equal(reserve(request, db), 'stale')
    assert.equal(typeof reserve(next, db), 'object')
    assert.deepEqual(hostRead(), before)
  })
}

test('an unticketed five-unit hold charges three and releases two once across restart', t => {
  const dir = mkdtempSync(join(tmpdir(), 'settle-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'owner.db'), { db, limitRef } = owner(t, path)
  const usageRef = measure(db, 3), r = { limitRef, usageRef, stopReceipt: 'stop-2' }
  const expected = { charged: '3', released: '2' }
  assert.deepEqual(settle(r, db, source(db, limitRef, usageRef)), expected)
  db.close()
  const reopened = open(t, path)
  assert.deepEqual(balances(reopened), ['2', '4'])
  assert.equal(reserve(request, reopened), 'stale')
  assert.deepEqual(settle(r, reopened, source(reopened, limitRef, usageRef)), expected)
  assert.deepEqual(balances(reopened), ['2', '4'])
})

test('a stop from the previous attempt cannot release the current hold', t => {
  const { db, limitRef } = owner(t), usageRef = measure(db, 3)
  const r = { limitRef, usageRef, stopReceipt: 'stop-1' }, actual = source(db, limitRef, usageRef)
  const prior = { ...identity, attempt: '1', limitRef, stopped: true, stopReceipt: 'stop-1' }
  assert.equal(settle(r, db, { ...actual, stop: () => prior }), 'conflict')
  assert.deepEqual(reserve(request, db), { limitRef, held: '5' })
  assert.deepEqual(balances(db), ['5', '7'])
  assert.deepEqual(settle({ ...r, stopReceipt: 'stop-2' }, db, actual), { charged: '3', released: '2' })
})

test('a corrected event posts only the increase, then rejects the older snapshot', t => {
  const { db, limitRef } = owner(t)
  const first = { limitRef, usageRef: measure(db, 3), stopReceipt: 'stop-2' }
  assert.deepEqual(settle(first, db, source(db, limitRef, first.usageRef)), { charged: '3', released: '2' })
  const corrected = { ...first, usageRef: measure(db, 4, 2) }
  const current = source(db, limitRef, corrected.usageRef)
  for (let replay = 0; replay < 2; replay++) {
    assert.deepEqual(settle(corrected, db, current), { charged: '4', released: '1' })
    assert.deepEqual(balances(db), ['1', '3'])
  }
  assert.equal(settle(first, db, current), 'conflict')
  assert.deepEqual(db.prepare('SELECT delta FROM spend_settlements ORDER BY position').all().map(row => row.delta), ['3', '1'])
})

test('missing or running proof and incomplete usage leave all five held', t => {
  const { db, limitRef } = owner(t)
  const r = { limitRef, usageRef: measure(db, null), stopReceipt: 'stop-2' }
  const incomplete = source(db, limitRef, r.usageRef)
  assert.equal(settle(r, db, incomplete), 'uncertain')
  const complete = { ...r, usageRef: measure(db, 3, 2) }
  const current = source(db, limitRef, complete.usageRef)
  const running = { ...identity, limitRef, stopped: false, stopReceipt: 'stop-2' }
  for (const proof of [undefined, running]) {
    assert.equal(settle(complete, db, { ...current, stop: () => proof }), 'uncertain')
  }
  assert.deepEqual(reserve(request, db), { limitRef, held: '5' })
  assert.deepEqual(balances(db), ['5', '7'])
})

test('a window reassigned to another account, project, provider or initiative cannot pay an old charge', t => {
  for (const column of ['account', 'project', 'provider', 'initiative', 'unit']) {
    const { db, limitRef } = owner(t), usageRef = measure(db, 3)
    db.exec(`UPDATE spend_windows SET ${column}='someone else' WHERE pool='short'`)
    assert.equal(settle({ limitRef, usageRef, stopReceipt: 'stop-2' }, db, source(db, limitRef, usageRef)), 'uncertain', column)
    assert.deepEqual(reserve(request, db), { limitRef, held: '5' })
    assert.deepEqual(balances(db), ['5', '7'])
  }
})

test('stop proof and the measurement independently match every field of the original canonical scope', t => {
  const { db, limitRef } = owner(t), usageRef = measure(db, 3)
  const r = { limitRef, usageRef, stopReceipt: 'stop-2' }
  const correct = source(db, limitRef, usageRef)
  const actual = correct.currentUsage(limitRef, 'stop-2')
  assert.ok(typeof actual === 'object' && actual.complete)
  const terminal = correct.stop(limitRef)!
  for (const field of ['project', 'provider', 'run', 'attempt', 'account', 'unit']) {
    const forgedStop = { ...terminal, [field]: 'other' }
    assert.equal(settle(r, db, { ...correct, stop: () => forgedStop }), 'conflict', field)
    const wrongUsage: typeof actual = { ...actual, [field]: 'other' }
    assert.equal(settle(r, db, { ...correct, currentUsage: () => wrongUsage }), 'conflict', field)
  }
  assert.equal(settle(r, db, { ...correct, stop: () => ({ ...terminal, limitRef: 'other' }) }), 'conflict')
  assert.equal(settle({ ...r, stopReceipt: 'other' }, db, correct), 'conflict')
  assert.equal(settle({ ...r, usageRef: 'other' }, db, correct), 'conflict')
  assert.equal(settle({ ...r, limitRef: 'other' }, db, correct), 'conflict')
  assert.deepEqual(balances(db), ['5', '7'])
  // A reassignment of the login in today's grants cannot change the payer of the stored hold.
  db.exec("UPDATE spend_grants SET account='R', provider='other'")
  assert.deepEqual(settle(r, db, correct), { charged: '3', released: '2' })
})

function nextRequest(db: DatabaseSync, ceiling = '1') {
  const next = { ...request, key: 'other', run: 'S', enforcementRef: 'bound-next', ceiling }
  db.prepare(`INSERT INTO spend_grants VALUES
    ('P', 'service', 'S', '2', 'login', 'Q', 'lab', 'v1', 'bound-next', 'turns', ?, 'verified', 1, 'blocked')`).run(ceiling)
  return next
}

function record(db: DatabaseSync, limitRef: string, amount: number, version = 1) {
  const usageRef = measure(db, amount, version)
  return settle({ limitRef, usageRef, stopReceipt: 'stop-2' }, db, source(db, limitRef, usageRef))
}

function accepting(db: DatabaseSync) {
  return db.prepare('SELECT accepting FROM spend_policy').get()!.accepting
}

test('a correction that still fits leaves the exact remainder available to a new attempt', t => {
  const { db, limitRef } = owner(t)
  assert.deepEqual(record(db, limitRef, 3), { charged: '3', released: '2' })
  assert.deepEqual(record(db, limitRef, 4, 2), { charged: '4', released: '1' })
  const next = nextRequest(db)
  assert.equal(accepting(db), 1)
  assert.equal(typeof reserve(next, db), 'object')
  assert.deepEqual(record(db, limitRef, 4, 2), { charged: '4', released: '1' })
  assert.deepEqual(balances(db), ['1', '3'])
})

test('a late charge cannot reclaim units committed elsewhere or exceed a tighter current share silently', t => {
  for (const reason of ['used', 'tighter']) {
    const { db, limitRef } = owner(t)
    assert.deepEqual(record(db, limitRef, 3), { charged: '3', released: '2' })
    if (reason === 'used') {
      assert.equal(typeof reserve(nextRequest(db, '2'), db), 'object')
    } else db.exec("UPDATE spend_windows SET available='0' WHERE pool='lab'")
    assert.deepEqual(record(db, limitRef, 4, 2), { charged: '4', released: '1' })
    assert.equal(accepting(db), 0)
    assert.deepEqual(balances(db), reason === 'used' ? ['1', '3'] : ['1', '0'])
    assert.equal(db.prepare('SELECT blocked FROM spend_settlements WHERE position=2').get()!.blocked, 1)
  }
})

test('overruns are charged in full and a lower correction does not reopen disputed funds', t => {
  const { db, limitRef } = owner(t), next = nextRequest(db)
  db.exec("UPDATE spend_windows SET available='10'")
  assert.deepEqual(record(db, limitRef, 6), { charged: '6', released: '0' })
  assert.deepEqual(balances(db), ['4', '4'])
  assert.equal(accepting(db), 0)
  assert.equal(reserve(next, db), 'stale')
  assert.equal(record(db, limitRef, 3, 2), 'conflict')
  assert.equal(record(db, limitRef, 3, 2), 'conflict')
  assert.deepEqual(balances(db), ['4', '4'])
  assert.deepEqual(db.prepare('SELECT reported, charged, delta, blocked FROM spend_settlements ORDER BY position').all()
    .map(row => [row.reported, row.charged, row.delta, row.blocked]), [['6', '6', '6', 1], ['3', '6', '0', 1]])
})

test('a reset never moves a settlement or its correction into the new window', t => {
  const { db, limitRef } = owner(t)
  db.exec("UPDATE spend_windows SET name='short-2', available='12' WHERE pool='short'")
  assert.deepEqual(record(db, limitRef, 3), { charged: '3', released: '2' })
  assert.deepEqual(balances(db), ['12', '4'])
  assert.equal(accepting(db), 1)
  for (let retry = 0; retry < 2; retry++) {
    assert.deepEqual(record(db, limitRef, 4, 2), { charged: '4', released: '1' })
    assert.deepEqual(balances(db), ['12', '3'])
    assert.equal(accepting(db), 0) // No current evidence of unused capacity in the old short window.
  }
  const rows = db.prepare(`SELECT name, delta FROM spend_settlements JOIN spend_exposure USING (limitRef)
    ORDER BY name, position`).all()
  assert.deepEqual(rows.map(row => [row.name, row.delta]), [
    ['short-1', '3'], ['short-1', '1'], ['week-1', '3'], ['week-1', '1'],
  ])
})

test('an incomplete, forbidden, stale or malformed measurement cannot be selected as a final bill', t => {
  const { db, limitRef } = owner(t)
  const usageRef = measure(db, 1), current = measure(db, 3, 2)
  const r = { limitRef, usageRef: current, stopReceipt: 'stop-2' }
  const live = source(db, limitRef, current)
  assert.equal(settle({ ...r, usageRef }, db, live), 'conflict')
  const result = live.currentUsage(limitRef, 'stop-2')
  assert.ok(typeof result === 'object' && result.complete)
  for (const bad of ['unavailable', 'forbidden', { complete: false }, { ...result, snapshot: '' },
    ...['', '01', '-1', '1.0', '1e3', '3\n', 3, null].map(actual => ({ ...result, actual }))]) {
    const faulty = { ...live, currentUsage: () => bad } as SettlementSource
    assert.equal(settle(r, db, faulty), 'uncertain')
  }
  assert.deepEqual(reserve(request, db), { limitRef, held: '5' })
  assert.deepEqual(settle(r, db, live), { charged: '3', released: '2' })
})

test('a failed retirement or journal append rolls back all debits and dispute flags', t => {
  const { db, limitRef } = owner(t)
  db.exec(`CREATE TRIGGER unavailable BEFORE UPDATE OF open ON spend_holds
    BEGIN SELECT RAISE(ABORT, 'disk full'); END`)
  assert.equal(record(db, limitRef, 3), 'uncertain')
  assert.equal(db.isTransaction, false)
  assert.deepEqual(balances(db), ['5', '7'])
  assert.deepEqual(reserve(request, db), { limitRef, held: '5' })
  db.exec('DROP TRIGGER unavailable')
  assert.deepEqual(record(db, limitRef, 3), { charged: '3', released: '2' })
  db.exec(`CREATE TRIGGER unavailable BEFORE INSERT ON spend_settlements
    BEGIN SELECT RAISE(IGNORE); END`)
  assert.equal(record(db, limitRef, 6, 2), 'uncertain')
  assert.deepEqual(balances(db), ['2', '4'])
  assert.equal(accepting(db), 1)
  assert.equal(db.prepare('SELECT count(*) AS n FROM spend_settlements').get()!.n, 1)
  db.exec('DROP TRIGGER unavailable')
  assert.deepEqual(record(db, limitRef, 6, 2), { charged: '6', released: '0' })
  assert.equal(accepting(db), 0)
})

test('a competing settlement cannot read evidence until the first writer commits', t => {
  const dir = mkdtempSync(join(tmpdir(), 'settle-lock-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'owner.db'), { db, limitRef } = owner(t, path), other = open(t, path)
  const usageRef = measure(db, 3), r = { limitRef, usageRef, stopReceipt: 'stop-2' }
  const first = source(db, limitRef, usageRef), second = source(other, limitRef, usageRef)
  const calls: unknown[] = []
  const stop = (ref: string) => {
    calls.push(settle(r, other, { ...second, stop: () => { calls.push('crossed'); return undefined } }))
    return first.stop(ref)
  }
  assert.equal(settle(r, null, first), 'uncertain')
  assert.equal(settle(r, db, { ...first, stop: () => { throw Error('offline') } }), 'uncertain')
  db.exec('BEGIN IMMEDIATE')
  assert.equal(settle(r, db, first), 'uncertain')
  assert.ok(db.isTransaction)
  db.exec('ROLLBACK')
  const receipt = { charged: '3', released: '2' }
  assert.deepEqual(settle(r, db, { ...first, stop }), receipt)
  assert.deepEqual(calls, ['uncertain'])
  assert.deepEqual(settle(r, other, second), receipt)
  assert.deepEqual(balances(other), ['2', '4'])
})

// Independent whole-turn arithmetic for every pair of original and revised readings through one unit over the cap.
test('all 49 reading pairs conserve the hold through original, correction and duplicated deliveries', t => {
  let histories = 0
  for (let a = 0; a <= 6; a++) for (let b = 0; b <= 6; b++) {
    const { db, limitRef } = owner(t)
    const charged = Math.max(a, b)
    const initial = { charged: String(a), released: String(Math.max(0, 5 - a)) }
    const revised = b < a ? 'conflict' : { charged: String(b), released: String(Math.max(0, 5 - b)) }
    for (let replay = 0; replay < 2; replay++) assert.deepEqual(record(db, limitRef, a), initial)
    for (let replay = 0; replay < 2; replay++) assert.deepEqual(record(db, limitRef, b, 2), revised)
    assert.deepEqual(balances(db), [String(Math.max(0, 5 - charged)), String(7 - charged)])
    assert.equal(accepting(db), b < a || charged > 5 ? 0 : 1)
    const entries = db.prepare('SELECT delta FROM spend_settlements ORDER BY position').all()
    assert.deepEqual(entries.map(row => row.delta), [String(a), String(charged - a)])
    histories++
  }
  assert.equal(histories, 49)
})

test('separate ledger events can total more than a safe JS integer without rounding the release', t => {
  const { db } = owner(t)
  const large = nextRequest(db, '9007199254740994')
  // The first five-unit hold stays open alongside the large one.
  db.exec("UPDATE spend_windows SET available='9007199254740999'")
  const hold = reserve(large, db)
  assert.ok(typeof hold === 'object')
  const { limitRef } = hold
  const worker = { run: large.run, stream: 'second-worker' }
  measure(db, Number.MAX_SAFE_INTEGER, 1, worker)
  const usageRef = measure(db, 2, 1, { ...worker, event: 2 })
  const current = source(db, limitRef, usageRef)
  const stop = { ...current.stop(limitRef)!, run: large.run, stopReceipt: 'stop-S' }
  const r = { limitRef, usageRef, stopReceipt: 'stop-S' }
  assert.deepEqual(settle(r, db, { ...current, stop: () => stop }), { charged: '9007199254740993', released: '1' })
  assert.deepEqual(balances(db), ['6', '6'])
  assert.equal(accepting(db), 1)
})

test('an increase after one pool retires cannot silently spend its old headroom', t => {
  const { db, limitRef } = owner(t)
  assert.deepEqual(record(db, limitRef, 3), { charged: '3', released: '2' })
  db.exec("DELETE FROM spend_windows WHERE pool='lab'; UPDATE spend_policy SET windowCount=1")
  const correction = { charged: '4', released: '1' }
  assert.deepEqual(record(db, limitRef, 4, 2), correction)
  assert.equal(accepting(db), 0)
  assert.deepEqual(record(db, limitRef, 4, 2), correction)
  assert.deepEqual(balances(db), ['1'])
  assert.equal(db.prepare('SELECT blocked FROM spend_settlements WHERE position=2').get()!.blocked, 1)
})

const noStart = (limitRef: string) => ({ ...identity, limitRef, requestRef: 'verified', enforcementRef: request.enforcementRef,
  policyRev: request.policyRev, disposition: 'ProvenNonStart', fenced: 'attempt', noCharge: true } as const)

test('a lost non-start response recovers across windows without posting usage or increasing the balance', t => {
  const dir = mkdtempSync(join(tmpdir(), 'never-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'owner.db'), { db, limitRef } = owner(t, path)
  const proof = noStart(limitRef), ref = { limitRef, requestRef: proof.requestRef }
  const host = { refusal: () => proof, permits: () => true }
  const next = nextRequest(db, '5')
  db.exec("UPDATE spend_windows SET name='short-2' WHERE pool='short'")
  const fresh = { ...next, windows: ['short-2', 'week-1'] }
  assert.equal(reserve(fresh, db), 'exhausted')
  const other = open(t, path)
  const results: unknown[] = []
  const refusal = () => {
    results.push(releaseNonStart(ref, other, host))
    results.push(reserve(fresh, other))
    return proof
  }
  const expected = { requestRef: 'verified', released: '5' }
  assert.deepEqual(releaseNonStart(ref, db, { ...host, refusal }), expected)
  assert.deepEqual(results, ['uncertain', 'unavailable'])
  db.close()
  assert.deepEqual(releaseNonStart(ref, other, host), expected)
  assert.equal(releaseNonStart(ref, other, { ...host, permits: () => false }), 'uncertain')
  assert.equal(releaseNonStart({ ...ref, requestRef: 'other' }, other, host), 'conflict')
  const different = { ...proof, requestRef: 'replacement' }
  assert.equal(releaseNonStart(different, other, { ...host, refusal: () => different }), 'conflict')
  assert.equal(reserve(request, other), 'stale')
  assert.equal(typeof reserve(fresh, other), 'object')
  assert.deepEqual(balances(other), ['5', '7'])
  assert.equal(other.prepare('SELECT count(*) AS n FROM spend_non_starts').get()?.n, 1)
  assert.equal(other.prepare("SELECT 1 FROM sqlite_master WHERE name IN ('spend_settlements', 'usage_ledger', 'measurements', 'assignments')").get(), undefined)
  assert.equal(record(other, limitRef, 3), 'conflict')
})

test('a failed receipt append rolls back the retirement even after a policy replacement', t => {
  const { db, limitRef } = owner(t)
  const proof = noStart(limitRef)
  const source = { permits: () => true, refusal: () => proof }
  const fresh = { ...nextRequest(db, '5'), policyRev: 'v2', windows: ['short-2', 'week-2'] }
  db.exec(`UPDATE spend_policy SET revision='v2';
    UPDATE spend_windows SET name=replace(name,'-1','-2'), policyRev='v2';
    DELETE FROM spend_grants WHERE run='R';
    UPDATE spend_grants SET policyRev='v2';
    CREATE TABLE spend_non_starts (limitRef TEXT PRIMARY KEY, requestRef TEXT NOT NULL) STRICT;
    CREATE TRIGGER fail_append BEFORE INSERT ON spend_non_starts BEGIN SELECT RAISE(FAIL, 'unavailable'); END;`)
  assert.equal(reserve(fresh, db), 'exhausted')
  assert.equal(releaseNonStart(proof, db, source), 'uncertain')
  assert.equal(db.isTransaction, false)
  assert.equal(db.prepare('SELECT open FROM spend_holds').get()?.open, 1)
  assert.equal(db.prepare('SELECT 1 FROM spend_non_starts').get(), undefined)
  assert.equal(reserve(fresh, db), 'exhausted')
  db.exec('DROP TRIGGER fail_append')
  const changed = { ...proof, policyRev: 'v2' }
  assert.equal(releaseNonStart(changed, db, { ...source, refusal: () => changed }), 'conflict')
  assert.deepEqual(releaseNonStart(proof, db, source), { requestRef: 'verified', released: '5' })
  assert.equal(typeof reserve(fresh, db), 'object')
  assert.deepEqual(balances(db), ['5', '7'])
})

test('missing, unscoped or stale proof and revoked writers never retire an open exposure', t => {
  const { db, limitRef } = owner(t)
  const proof = noStart(limitRef), ref = { limitRef, requestRef: proof.requestRef }
  const host = { refusal: () => proof, permits: () => true }
  for (const field of ['project', 'run', 'attempt', 'account', 'unit', 'provider', 'enforcementRef', 'policyRev', 'requestRef', 'limitRef']) {
    assert.equal(releaseNonStart(ref, db, { ...host, refusal: () => ({ ...proof, [field]: 'other' }) }), 'conflict', field)
  }
  for (const value of [undefined, { ...proof, noCharge: undefined }, { ...proof, fenced: 'single' },
    { ...proof, disposition: 'Started' }, { ...proof, noCharge: false }]) {
    assert.equal(releaseNonStart(ref, db, { ...host, refusal: () => value as typeof proof }), 'uncertain')
  }
  let allowed = true
  assert.equal(releaseNonStart(ref, db, {
    refusal: () => { allowed = false; return proof }, permits: () => allowed,
  }), 'uncertain')
  assert.deepEqual(reserve(request, db), { limitRef, held: '5' })
  assert.deepEqual(record(db, limitRef, 3), { charged: '3', released: '2' })
  assert.equal(releaseNonStart(ref, db, host), 'conflict')
})

test('receipts also require current evidence when a measured settlement is replayed', t => {
  const { db, limitRef } = owner(t)
  const usageRef = measure(db, 3), r = { limitRef, usageRef, stopReceipt: 'stop-2' }
  const trusted = source(db, limitRef, usageRef)
  assert.deepEqual(settle(r, db, trusted), { charged: '3', released: '2' })
  assert.equal(settle(r, db, { ...trusted, stop: () => undefined }), 'uncertain')
  assert.equal(settle(r, db, { ...trusted, currentUsage: () => 'forbidden' }), 'uncertain')
  assert.deepEqual(balances(db), ['2', '4'])
})
