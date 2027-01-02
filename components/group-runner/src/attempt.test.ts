import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { inspectAdmission, reserveAttempt } from './attempt.ts'

const intent = { key: 'K', intentDigest: 'subscription' }
const payload = { inputHash: 'X', revision: 'R', deadlineMs: 500, limitRef: 'L' }
const coordinated = { work: 'ticket', generation: 'G', child: 'child' }

for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
  test(`admit once with caller settings returnArrays=${returnArrays}, readBigInts=${readBigInts}`, t => {
    const db = new DatabaseSync(':memory:', { returnArrays, readBigInts })
    t.after(() => db.close())
    const sample = () => db.prepare('SELECT 1 AS n').get()
    const before = sample()
    const original = reserveAttempt(intent, db)
    assert.ok(typeof original !== 'string')
    const binding = { ...original, payload }
    assert.equal(inspectAdmission(intent, db, binding), 'reserved')
    assert.deepEqual(reserveAttempt(intent, db, binding), { ...original, admitted: true })
    assert.equal(inspectAdmission(intent, db, binding), 'admitted')
    assert.deepEqual(reserveAttempt(intent, db, binding), { ...original, admitted: false })
    const changed = { ...binding, payload: { ...payload, revision: 'other' } }
    assert.equal(reserveAttempt(intent, db, changed), 'conflict')
    assert.deepEqual(sample(), before)
  })
}

test('direct reservation survives reconnect and binds every prepared field once', t => {
  const dir = mkdtempSync(join(tmpdir(), 'attempt-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'attempts.db')
  const first = new DatabaseSync(path)
  const original = reserveAttempt(intent, first)
  first.close()
  const db = new DatabaseSync(path)
  t.after(() => db.close())
  assert.ok(typeof original !== 'string')
  assert.deepEqual(reserveAttempt(intent, db), original)
  assert.equal(reserveAttempt({ ...intent, intentDigest: 'hosted-api' }, db), 'conflict')
  const bind = { ...original, payload }
  assert.equal(inspectAdmission(intent, db, bind), 'reserved')
  assert.deepEqual(reserveAttempt(intent, db, bind), { ...original, admitted: true })
  for (const change of [{ deadlineMs: 900 }, { limitRef: 'M' }, { revision: 'S' }, { inputHash: 'Y' }]) {
    const changed = { ...bind, payload: { ...payload, ...change } }
    assert.equal(inspectAdmission(intent, db, changed), 'unknown')
    assert.equal(reserveAttempt(intent, db, changed), 'conflict')
  }
  assert.deepEqual(reserveAttempt(intent, db, bind), { ...original, admitted: false })
})

// Negative control: reserveAttempt without its db.isTransaction check admits twice here.
test('an open transaction is refused, so a rollback cannot undo an admission', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const original = reserveAttempt(intent, db)
  assert.ok(typeof original !== 'string')
  const bind = { ...original, payload }
  db.exec('BEGIN')
  assert.equal(reserveAttempt({ ...intent, key: 'other' }, db), 'denied')
  assert.equal(reserveAttempt(intent, db, bind), 'denied')
  db.exec('ROLLBACK')
  assert.deepEqual(reserveAttempt(intent, db, bind), { ...original, admitted: true })
})

// Negative control: replacing the attempt comparison with `if (!binding)` admits the wrong id here.
test('another attempt id neither admits nor recovers a reservation', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const original = reserveAttempt(intent, db)
  assert.ok(typeof original !== 'string')
  const bind = { ...original, payload }, wrong = { ...bind, attempt: 'other' }
  assert.equal(reserveAttempt(intent, db, wrong), 'conflict')
  assert.equal(inspectAdmission(intent, db, bind), 'reserved')
  assert.deepEqual(reserveAttempt(intent, db, bind), { ...original, admitted: true })
  assert.equal(reserveAttempt(intent, db, wrong), 'conflict')
})

test('two coordinated callers share a reservation and only one simulated admission', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const request = { ...intent, coordinated }
  const original = reserveAttempt(request, db)
  assert.ok(typeof original !== 'string')
  assert.equal(reserveAttempt({ ...request, key: 'duplicate wake' }, db), 'conflict')
  const grant = { ...original, ...coordinated, owned: true, holdsClear: true, host: true, spend: true }
  const bind = { ...original, payload, grant }
  assert.equal(inspectAdmission(request, db, { ...original, payload }), 'reserved')
  assert.equal(inspectAdmission(request, db, { ...bind, grant: { ...grant, spend: false } }), 'reserved')
  assert.equal(inspectAdmission(intent, db, bind), 'unknown')
  assert.equal(inspectAdmission(request, db, { ...bind, attempt: 'other' }), 'unknown')
  for (const change of [{ key: 'other' }, { intentDigest: 'other' },
    ...['work', 'generation', 'child'].map(field => ({ coordinated: { ...coordinated, [field]: 'other' } }))]) {
    assert.equal(inspectAdmission({ ...request, ...change }, db, bind), 'unknown')
  }
  for (const change of [{ owned: false }, { holdsClear: undefined }, { host: false }, { spend: false },
    { work: 'other' }, { generation: 'old' }, { child: 'another' }, { attempt: 'other' }]) {
    assert.equal(reserveAttempt(request, db, { ...bind, grant: { ...grant, ...change } }), 'denied')
  }
  const calls = await Promise.all([1, 2].map(async () => {
    await Promise.resolve()
    return reserveAttempt(request, db, bind)
  }))
  assert.deepEqual(calls, [{ ...original, admitted: true }, { ...original, admitted: false }])
  // The first reply is lost, then the grant is revoked. The admission still stands.
  const revoked = { ...bind, grant: { ...grant, spend: false } }
  assert.equal(inspectAdmission(request, db, revoked), 'admitted')
  assert.equal(inspectAdmission(request, db, { ...original, payload }), 'admitted')
  assert.equal(inspectAdmission(intent, db, revoked), 'unknown')
  assert.deepEqual(reserveAttempt(request, db, revoked), { ...original, admitted: false })
  assert.equal(reserveAttempt(request, db, { ...revoked, payload: { ...payload, deadlineMs: 900 } }), 'conflict')
  // Independent fake provider evidence, separate from admission.
  const started = new Set<string>()
  function confirm(receipt: { attempt: string, status: 'queued' | 'started' }) {
    if (receipt.attempt === originalId && receipt.status === 'started') started.add(receipt.attempt)
  }
  const originalId = original.attempt
  confirm({ ...original, status: 'queued' })
  assert.equal(started.size, 0)
  confirm({ ...original, status: 'started' })
  confirm({ ...original, status: 'started' })
  assert.equal(started.size, 1)
  const other = { ...request, key: 'other', coordinated: { ...coordinated, work: 'second' } }
  assert.equal(reserveAttempt(other, db, bind), 'conflict')
  assert.equal(typeof reserveAttempt(other, db), 'object')
})

// SQLite returns rows and change counts in these forms. Each caller picks its own.
const plain = { returnArrays: false, readBigInts: false }, custom = { returnArrays: true, readBigInts: true }
for (const late of [plain, custom]) for (const early of [plain, custom]) {
  const name = (settings: typeof plain) => settings === plain ? 'default' : 'array and BigInt'
  test(`a caller with ${name(early)} rows wins between the lookup and the update of one with ${name(late)} rows`, t => {
    const dir = mkdtempSync(join(tmpdir(), 'attempt-')), path = join(dir, 'attempts.db')
    const db = new DatabaseSync(path, late), winner = new DatabaseSync(path, early)
    t.after(() => {
      for (const open of [db, winner]) open.close()
      rmSync(dir, { recursive: true, force: true })
    })
    const samples = () => [db, winner].map(open => open.prepare('SELECT 1 AS n').get())
    const before = samples()
    const original = reserveAttempt(intent, db)
    assert.ok(typeof original !== 'string')
    const bind = { ...original, payload }
    const wins: unknown[] = []
    // The other caller runs at the exact handoff, after the lookup and before the update.
    const slow = {
      isTransaction: false,
      exec: (sql: string) => db.exec(sql),
      prepare(sql: string) {
        if (sql.startsWith('UPDATE')) wins.push(reserveAttempt(intent, winner, bind))
        return db.prepare(sql)
      },
    } as unknown as DatabaseSync
    assert.deepEqual(reserveAttempt(intent, slow, bind), { ...original, admitted: false })
    assert.deepEqual(wins, [{ ...original, admitted: true }])
    for (const open of [db, winner]) assert.deepEqual(reserveAttempt(intent, open, bind), { ...original, admitted: false })
    assert.deepEqual(samples(), before)
  })
}

test('an invalid binding never turns into a reservation or creates a database', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  type Binding = NonNullable<Parameters<typeof reserveAttempt>[2]>
  for (const invalid of [null, false, {}, { attempt: 'a' }, { attempt: 'a', payload: null },
    { attempt: 'a', payload: { ...payload, deadlineMs: 0 } }]) {
    assert.equal(reserveAttempt(intent, db, invalid as Binding), 'denied')
    assert.equal(inspectAdmission(intent, db, invalid as Binding), 'unknown')
  }
  assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE name='attempts'").get(), undefined)
})

test('unrecoverable identities cannot reserve a key or take a coordinated slot', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  for (const key of ['', ' \t', 'key\0tail', '\ud800', '\udc00', 1 as unknown as string]) {
    assert.equal(reserveAttempt({ ...intent, key }, db), 'denied')
    assert.equal(reserveAttempt({ ...intent, key, coordinated }, db), 'denied')
  }
  for (const intentDigest of [' ', '\ud800', '\udc00']) {
    assert.equal(reserveAttempt({ ...intent, intentDigest }, db), 'denied')
  }
  for (const field of ['work', 'generation', 'child']) {
    assert.equal(reserveAttempt({ ...intent, coordinated: { ...coordinated, [field]: ' ' } }, db), 'denied')
  }
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='attempts'").get(), undefined)
})

test('a malformed request cannot bind an existing reservation with a replacement character', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const request = { key: '\ufffd', intentDigest: '\ufffd' }
  const held = reserveAttempt(request, db)
  assert.ok(typeof held !== 'string')
  const bind = { ...held, payload }
  for (const field of ['key', 'intentDigest']) {
    assert.equal(reserveAttempt({ ...request, [field]: '\ud800' }, db, bind), 'denied')
    assert.equal(inspectAdmission({ ...request, [field]: '\ud800' }, db, bind), 'unknown')
  }
  for (const field of ['inputHash', 'revision', 'limitRef']) {
    assert.equal(reserveAttempt(request, db, { ...held, payload: { ...payload, [field]: '\t' } }), 'denied')
  }
  assert.deepEqual(reserveAttempt(request, db, bind), { ...held, admitted: true })
  assert.deepEqual(reserveAttempt(request, db, bind), { ...held, admitted: false })
})

test('inspection never creates a table, writes a row or relies on ambiguous state', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => { if (db.isOpen) db.close() })
  assert.equal(inspectAdmission(intent, db, { attempt: 'none', payload }), 'unknown')
  assert.equal(db.prepare('SELECT name FROM sqlite_schema').get(), undefined)
  const original = reserveAttempt(intent, db)
  assert.ok(typeof original !== 'string')
  const bind = { ...original, payload }
  const inspect = () => inspectAdmission(intent, db, bind)
  db.exec('PRAGMA query_only=ON')
  assert.equal(inspect(), 'reserved')
  assert.equal(inspectAdmission(intent, db, { ...original, payload: { ...payload, deadlineMs: 0 } }), 'unknown')
  db.exec('BEGIN')
  assert.equal(inspect(), 'unknown')
  assert.ok(db.isTransaction)
  db.exec('ROLLBACK; PRAGMA query_only=OFF')
  assert.equal(db.prepare('SELECT total_changes() AS n').get()?.n, 1)
  db.exec("UPDATE attempts SET binding='broken'")
  assert.equal(inspect(), 'unknown')
  db.exec('DELETE FROM attempts')
  assert.equal(inspect(), 'unknown')
  db.close()
  assert.equal(inspect(), 'unknown')
})

test('two current readers see the admission despite a pinned WAL iterator and a restored copy misses it', t => {
  const dir = mkdtempSync(join(tmpdir(), 'inspect-'))
  const path = join(dir, 'attempts.db'), copy = join(dir, 'copy.db')
  const writer = new DatabaseSync(path)
  const readers: DatabaseSync[] = []
  const open = (file: string) => {
    const db = new DatabaseSync(file, { readOnly: true })
    readers.push(db)
    return db
  }
  t.after(() => {
    for (const db of [...readers, writer]) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const original = reserveAttempt(intent, writer)
  assert.ok(typeof original !== 'string')
  const bind = { ...original, payload }
  copyFileSync(path, copy)
  const first = open(path)
  writer.exec('BEGIN EXCLUSIVE')
  assert.equal(inspectAdmission(intent, first, bind), 'unknown')
  writer.exec('ROLLBACK; PRAGMA journal_mode=WAL')
  writer.exec('BEGIN')
  assert.equal(inspectAdmission(intent, writer, bind), 'unknown')
  writer.exec('ROLLBACK')
  const second = open(path), restored = open(copy)
  const cursor = first.prepare('SELECT binding FROM attempts').iterate()
  try {
    assert.equal(cursor.next().done, false)
    for (const db of [first, second]) assert.equal(inspectAdmission(intent, db, bind), 'reserved')
    assert.deepEqual(reserveAttempt(intent, writer, bind), { ...original, admitted: true })
    assert.equal(first.isTransaction, false)
    assert.equal(first.prepare('SELECT binding FROM attempts').get()?.binding, null)
    for (const db of [first, second]) assert.equal(inspectAdmission(intent, db, bind), 'admitted')
    assert.equal(inspectAdmission(intent, restored, bind), 'reserved')
    assert.deepEqual(reserveAttempt(intent, writer, bind), { ...original, admitted: false })
  } finally { cursor.return?.() }
})
