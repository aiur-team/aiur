import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { inspectPush, type PushReceipt, type ReceiptReader } from './receipt.ts'

// Synthetic senders, handles and receipts. No relay runs, and no provider or phone is contacted.
const push = { handle: 'h_A', key: 'K' }
const queued: PushReceipt = { ...push, status: 202, sentAt: 100, delivery: 'queued' }

function relay(row: unknown = queued, change: Partial<ReceiptReader> = {}) {
  const asked: string[] = []
  const source: ReceiptReader = {
    permits: (caller, handle) => { asked.push('permits ' + caller + ' ' + handle); return caller === 'ann' && handle === 'h_A' },
    find: (handle, key) => { asked.push('find ' + handle + ' ' + key); return row as PushReceipt },
    now: () => 130,
    ...change,
  }
  return { source, asked }
}

test('a queued 202 is accepted by the relay and unknown at the provider', () => {
  const { source, asked } = relay()
  assert.deepEqual(inspectPush(push, 'ann', source), { admission: 'accepted', provider: 'unknown', observedAt: 130 })
  assert.deepEqual(asked, ['permits ann h_A', 'find h_A K'])
})

test('another sender, a removed handle and a malformed request are denied without a lookup', () => {
  for (const [input, caller] of [[push, 'bob'], [{ ...push, handle: 'h_B' }, 'ann']] as const) {
    const { source, asked } = relay()
    assert.equal(inspectPush(input, caller, source), 'denied')
    assert.deepEqual(asked, ['permits ' + caller + ' ' + input.handle])
  }
  // Nobody is asked about a malformed request, even where every sender is permitted.
  for (const [input, caller] of [
    [{ ...push, key: '' }, 'ann'], [{ ...push, handle: ' ' }, 'ann'],
    [{ handle: 'h_A' }, 'ann'], [{ ...push, key: 7 }, 'ann'], [{ ...push, key: '\ud800' }, 'ann'], [null, 'ann'], [push, ''],
  ] as [typeof push, string][]) {
    const source = { permits: () => assert.fail('asked'), find: () => assert.fail('looked'), now: () => 130 }
    assert.equal(inspectPush(input, caller, source), 'denied')
  }
  // Only a clear yes is a permission.
  for (const answer of [undefined, 1, 'yes', Promise.resolve(true)]) {
    const { source, asked } = relay(queued, { permits: () => answer as unknown as boolean })
    assert.deepEqual([inspectPush(push, 'ann', source), asked], ['denied', []])
  }
})

test('only a clear provider answer is reported. Everything else stays unknown', () => {
  const expected: [string, object][] = [
    ['queued', { provider: 'unknown' }], ['delivered', { provider: 'accepted' }], ['gone', { provider: 'gone' }],
    ['rejected', { provider: 'failed' }], ['retry', { provider: 'unknown', hint: 'retryable' }],
    // The relay stores this for a refusal and for a lost connection.
    ['error', { provider: 'unknown' }],
    ['displayed', { provider: 'unknown' }], ['constructor', { provider: 'unknown' }], ['', { provider: 'unknown' }],
  ]
  for (const [delivery, provider] of expected) {
    assert.deepEqual(inspectPush(push, 'ann', relay({ ...queued, delivery }).source), { admission: 'accepted', ...provider, observedAt: 130 }, delivery)
  }
})

test('a missing, expired or future receipt proves nothing, and the time is the time of the look', () => {
  const nothing = { admission: 'unknown', provider: 'unknown' }
  const at = (now: number, delivery = 'delivered') => inspectPush(push, 'ann', relay({ ...queued, delivery }, { now: () => now }).source)
  assert.deepEqual(inspectPush(push, 'ann', relay(null).source), { ...nothing, observedAt: 130 })
  assert.deepEqual(at(100), { admission: 'accepted', provider: 'accepted', observedAt: 100 })
  assert.deepEqual(at(86_499, 'retry'), { admission: 'accepted', provider: 'unknown', hint: 'retryable', observedAt: 86_499 })
  assert.deepEqual(at(86_500, 'retry'), { ...nothing, observedAt: 86_500 })
  assert.deepEqual(at(99), { ...nothing, observedAt: 99 })
})

test('a receipt that is saved during the look is not from the future', () => {
  let clock = 129
  const { source } = relay(queued, { find: () => ({ ...queued, sentAt: ++clock }), now: () => clock })
  assert.deepEqual(inspectPush(push, 'ann', source), { admission: 'accepted', provider: 'unknown', observedAt: 130 })
})

test('a broken store, clock or row is unavailable, never an empty answer', () => {
  const locked = () => { throw Error('database is locked') }
  for (const change of [{ permits: locked }, { find: locked }, { now: locked }, { now: () => NaN }, { now: () => -1 }]) {
    assert.equal(inspectPush(push, 'ann', relay(queued, change).source), 'unavailable')
  }
  for (const odd of [
    { handle: 'h_B' }, { key: 'L' }, { status: 503 }, { status: '202' }, { sentAt: 1.5 }, { sentAt: -1 }, { sentAt: '100' }, { delivery: null },
  ]) assert.equal(inspectPush(push, 'ann', relay({ ...queued, ...odd }).source), 'unavailable', JSON.stringify(odd))
  for (const row of [undefined, false, 'queued', Promise.resolve(queued)]) {
    assert.equal(inspectPush(push, 'ann', relay(queued, { find: () => row as unknown as PushReceipt }).source), 'unavailable')
  }
})

// The tables and stages of the V0 relay, on a real file. Its production adapter is #9316.
function stored(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'push-relay-')), file = join(folder, 'relay.db')
  t.after(() => rmSync(folder, { recursive: true }))
  const writer = new DatabaseSync(file)
  writer.exec(`CREATE TABLE handles (handle TEXT PRIMARY KEY, sender TEXT);
    CREATE TABLE sends (handle TEXT, idempotency_key TEXT, status INTEGER, created_at INTEGER, delivery TEXT, PRIMARY KEY (handle, idempotency_key));
    INSERT INTO handles VALUES ('h_A', 'ann'), ('h_B', 'ann');
    INSERT INTO sends VALUES ('h_A', 'K', 202, 100, 'queued'), ('h_B', 'K', 202, 110, 'delivered');`)
  const reader = new DatabaseSync(file, { readOnly: true })
  t.after(() => { reader.close(); writer.close() })
  const source: ReceiptReader = {
    permits: (caller, handle) => reader.prepare('SELECT 1 FROM handles WHERE handle=? AND sender=?').get(handle, caller) !== undefined,
    find: (handle, key) => (reader.prepare(`SELECT handle, idempotency_key AS key, status, created_at AS sentAt, delivery
      FROM sends WHERE handle=? AND idempotency_key=?`).get(handle, key) as PushReceipt | undefined) ?? null,
    now: () => 130,
  }
  return { writer, source, look: (handle: string, caller = 'ann') => inspectPush({ handle, key: 'K' }, caller, source) }
}

test('read-only SQLite: a lost provider answer stays unknown for that device only, and looking changes nothing', t => {
  const { writer, look } = stored(t)
  const rows = () => JSON.stringify(writer.prepare('SELECT * FROM sends').all()), before = rows()
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(look('h_A'), { admission: 'accepted', provider: 'unknown', observedAt: 130 })
    assert.deepEqual(look('h_B'), { admission: 'accepted', provider: 'accepted', observedAt: 130 })
    assert.equal(look('h_A', 'bob'), 'denied')
  }
  assert.equal(rows(), before)
  writer.exec("UPDATE sends SET delivery='error' WHERE handle='h_A'")
  assert.deepEqual(look('h_A'), { admission: 'accepted', provider: 'unknown', observedAt: 130 })
  writer.exec("DELETE FROM sends WHERE handle='h_A'")
  assert.deepEqual(look('h_A'), { admission: 'unknown', provider: 'unknown', observedAt: 130 })
  writer.exec("DELETE FROM handles WHERE handle='h_A'")
  assert.equal(look('h_A'), 'denied')
})

test('read-only SQLite: a locked store is unavailable, and the same look works after the lock', t => {
  const { writer, look } = stored(t)
  writer.exec('BEGIN EXCLUSIVE')
  assert.equal(look('h_B'), 'unavailable')
  writer.exec('COMMIT')
  assert.deepEqual(look('h_B'), { admission: 'accepted', provider: 'accepted', observedAt: 130 })
})
