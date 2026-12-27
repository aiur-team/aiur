import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { inspectPush } from './receipt.ts'
import { retainedReceipts } from './retained.ts'

// Copied from the V0 relay at 9fa063c5, store/sqlite/schema.ex. Only the two tables that matter here.
const tables = `CREATE TABLE handles (
    handle TEXT PRIMARY KEY, platform TEXT, push_token TEXT, app_topic TEXT,
    environment TEXT, send_secret_sha256 BLOB, created_at INTEGER, last_used_at INTEGER,
    gone INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE sends (
    handle TEXT, idempotency_key TEXT, status INTEGER, created_at INTEGER, delivery TEXT,
    PRIMARY KEY(handle, idempotency_key));`

// Synthetic handles and senders on a real file. No relay runs, and no provider or phone is contacted.
function relay(t: TestContext, schema = tables, mode = 'WAL', settings = { returnArrays: false, readBigInts: false }) {
  const folder = mkdtempSync(join(tmpdir(), 'push-retained-')), file = join(folder, 'relay.db')
  t.after(() => rmSync(folder, { recursive: true }))
  const writer = new DatabaseSync(file)
  writer.exec('PRAGMA journal_mode=' + mode + ';' + schema)
  const reader = new DatabaseSync(file, { ...settings, readOnly: true })
  t.after(() => { for (const db of [reader, writer]) if (db.isOpen) db.close() })
  const world = { now: 130, owners: { H1: 'ann', H2: 'ann' } as Record<string, unknown> }
  const source = retainedReceipts(reader, (caller, handle) => world.owners[handle] === caller, () => world.now)
  return {
    writer, reader, world, source,
    register: (...handles: string[]) => { for (const handle of handles) writer.prepare('INSERT INTO handles (handle) VALUES (?)').run(handle) },
    save: (handle: string, delivery: unknown, sentAt: unknown = 100, status: unknown = 202) =>
      writer.prepare('INSERT INTO sends VALUES (?, ?, ?, ?, ?)').run(handle, 'K', status as number, sentAt as number, delivery as string),
    look: (handle: string, caller = 'ann') => inspectPush({ handle, key: 'K' }, caller, source),
  }
}

for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
  test(`read retained receipts with caller settings returnArrays=${returnArrays}, readBigInts=${readBigInts}`, t => {
    const { reader, register, save, look, world } = relay(t, tables, 'WAL', { returnArrays, readBigInts })
    register('H1', 'H2')
    save('H1', 'delivered')
    save('H2', 'error')
    const rows = () => reader.prepare('SELECT * FROM sends ORDER BY handle').all()
    const before = rows()

    assert.equal(look('H1', 'bob'), 'denied')
    assert.deepEqual(look('H1'), { admission: 'accepted', provider: 'accepted', observedAt: 130 })
    assert.deepEqual(look('H2'), { admission: 'accepted', provider: 'unknown', observedAt: 130 })
    world.now = 86_500
    assert.deepEqual(look('H1'), { admission: 'unknown', provider: 'unknown', observedAt: 86_500 })
    assert.deepEqual(rows(), before)
  })
}

test('a stored retry is a hint until 86,399 seconds, and at 86,400 nothing is known although the row is still there', t => {
  const { world, register, save, look, writer } = relay(t)
  register('H1')
  save('H1', 'retry')
  world.now = 100 + 86_399
  assert.deepEqual(look('H1'), { admission: 'accepted', provider: 'unknown', hint: 'retryable', observedAt: 86_499 })
  world.now++
  assert.deepEqual(look('H1'), { admission: 'unknown', provider: 'unknown', observedAt: 86_500 })
  assert.equal(writer.prepare('SELECT count(*) AS n FROM sends').get()!.n, 1)
})

test('two devices with one key keep their own answers, and looking changes no row', t => {
  const { register, save, look, writer } = relay(t)
  register('H1', 'H2')
  save('H1', 'queued')
  save('H2', 'delivered')
  const rows = () => JSON.stringify([writer.prepare('SELECT * FROM sends').all(), writer.prepare('SELECT * FROM handles').all()])
  const before = rows()
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(look('H1'), { admission: 'accepted', provider: 'unknown', observedAt: 130 })
    assert.deepEqual(look('H2'), { admission: 'accepted', provider: 'accepted', observedAt: 130 })
  }
  assert.equal(rows(), before)
})

test('another key on the same device is another alert, and a key that the relay never saw is unknown', t => {
  const { register, save, look, writer } = relay(t), unknown = { admission: 'unknown', provider: 'unknown', observedAt: 130 }
  register('H1')
  assert.deepEqual(look('H1'), unknown)
  writer.exec("INSERT INTO sends VALUES ('H1', 'L', 202, 100, 'delivered')")
  assert.deepEqual(look('H1'), unknown)
  save('H1', 'rejected')
  assert.deepEqual(look('H1'), { admission: 'accepted', provider: 'failed', observedAt: 130 })
})

test('a locked store is unavailable, and the same look works after the lock', t => {
  const { register, save, look, writer } = relay(t, tables, 'DELETE')
  register('H1')
  save('H1', 'delivered')
  writer.exec('BEGIN EXCLUSIVE')
  assert.equal(look('H1'), 'unavailable')
  writer.exec('COMMIT')
  assert.deepEqual(look('H1'), { admission: 'accepted', provider: 'accepted', observedAt: 130 })
})

test('while the relay writes, only what it has committed is shown', t => {
  const { register, save, look, writer } = relay(t)
  register('H1')
  save('H1', 'queued')
  writer.exec("BEGIN IMMEDIATE; UPDATE sends SET delivery='delivered'")
  assert.deepEqual(look('H1'), { admission: 'accepted', provider: 'unknown', observedAt: 130 })
  writer.exec('ROLLBACK')
  assert.deepEqual(look('H1'), { admission: 'accepted', provider: 'unknown', observedAt: 130 })
})

test('an open transaction on this connection could show an old state, so it is unavailable', t => {
  const { register, save, look, writer, reader, source } = relay(t)
  register('H1')
  save('H1', 'delivered')
  reader.exec('BEGIN')
  reader.prepare('SELECT * FROM handles').all()
  writer.exec("DELETE FROM handles; DELETE FROM sends")
  assert.equal(look('H1'), 'unavailable')
  assert.throws(() => source.find('H1', 'K'))
  reader.exec('COMMIT')
  assert.equal(look('H1'), 'denied')
})

test('a device that the provider reported as gone still shows this to its sender, until the handle is deleted', t => {
  const { register, save, look, writer } = relay(t)
  register('H1')
  save('H1', 'queued')
  // The two updates of the V0 relay after such an answer.
  writer.exec("UPDATE handles SET gone=1; UPDATE sends SET delivery='gone'")
  assert.deepEqual(look('H1'), { admission: 'accepted', provider: 'gone', observedAt: 130 })
  writer.exec('DELETE FROM handles')
  assert.equal(look('H1'), 'denied')
})

test('only the sender that the host names for a registered handle is let in', t => {
  const { register, save, look, world, reader } = relay(t)
  register('H1', 'H3')
  save('H1', 'delivered')
  save('H2', 'delivered')
  // H2 has an owner but is not registered. H3 is registered but has no owner.
  assert.deepEqual([look('H1', 'bob'), look('H2'), look('H3'), look("' OR 1=1 --")], ['denied', 'denied', 'denied', 'denied'])
  for (const answer of [1, 'yes', Promise.resolve(true)]) {
    assert.equal(inspectPush({ handle: 'H1', key: 'K' }, 'ann', retainedReceipts(reader, () => answer as never, () => 130)), 'denied')
  }
  world.owners.H1 = 'bob'
  assert.equal(look('H1'), 'denied')
  // A refused sender costs no read of the store, and a host that cannot answer gives no permission.
  reader.close()
  assert.equal(look('H1'), 'denied')
  assert.equal(inspectPush({ handle: 'H1', key: 'K' }, 'ann', retainedReceipts(reader, () => { throw Error('offline') })), 'unavailable')
})

test('another schema or an impossible row is unavailable, never an empty answer', t => {
  const loose = 'CREATE TABLE handles (handle TEXT); CREATE TABLE sends (handle TEXT, idempotency_key TEXT, status, created_at, delivery);'
  for (const schema of ['', tables.replace('sends', 'other'), tables.replace('delivery TEXT', 'result TEXT'), tables.replace('created_at INTEGER, delivery', 'at INTEGER, delivery')]) {
    const { look, writer } = relay(t, schema)
    if (schema) writer.exec("INSERT INTO handles (handle) VALUES ('H1')")
    assert.equal(look('H1'), 'unavailable', schema)
  }
  for (const [delivery, sentAt, status] of [[null, 100, 202], ['queued', '100', 202], ['queued', 1.5, 202], ['queued', 2n ** 60n, 202], ['queued', 100, 503], ['queued', 100, null]]) {
    const { register, save, look } = relay(t, loose)
    register('H1')
    save('H1', delivery, sentAt, status)
    assert.equal(look('H1'), 'unavailable')
  }
  // Without the unique key of V0 nobody knows which row is right.
  const twice = relay(t, loose)
  twice.register('H1')
  twice.save('H1', 'queued')
  twice.save('H1', 'delivered')
  assert.equal(twice.look('H1'), 'unavailable')
  twice.reader.close()
  assert.equal(twice.look('H1'), 'unavailable')
})

test('without a given clock it uses this machine, in whole seconds like the relay', t => {
  const { register, save, reader } = relay(t), before = Math.floor(Date.now() / 1000)
  register('H1')
  save('H1', 'delivered', before)
  const answer = inspectPush({ handle: 'H1', key: 'K' }, 'ann', retainedReceipts(reader, () => true))
  assert.ok(typeof answer === 'object' && answer.provider === 'accepted')
  assert.ok(answer.observedAt >= before && answer.observedAt <= Date.now() / 1000)
})
