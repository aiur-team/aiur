import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, openSync, closeSync, readSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { constants, DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { coverage, importSummary, importTrace, tracePositions, type Line, type Trace } from './import.ts'

const stream = { scope: { project: 'game', run: 'r1', attempt: 'a1' }, source: 'runner', epoch: 'e1' }
const event = (seq: number, change: Partial<Line> = {}): Line =>
  ({ ...stream, seq, revision: 1, occurredMs: seq, kind: 'step', data: 'step ' + seq, dataRef: 'log/' + seq, ...change })
const lines = (...events: Line[]) => Buffer.from(events.map(line => JSON.stringify(line) + '\n').join(''))
const none = { inserted: 0, superseded: 0, duplicate: 0, rejected: 0 }

// Simulated file. It serves whatever has been written so far.
const trace = (file: string, bytes: Uint8Array, fileEpoch = 'f1'): Trace =>
  ({ file, fileEpoch, read: async (offset, most) => bytes.subarray(offset, offset + most) })

function memory(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return db
}
const saved = (db: DatabaseSync) => db.prepare('SELECT position, seq, revision, entry, corrects FROM observations ORDER BY position')
  .all().map(({ position, seq, revision, entry, corrects }) => ({ position, seq, revision, entry: JSON.parse(String(entry)), corrects }))

test('feature: a growing log file is imported across restarts with a character split in two', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'trace-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'run.ndjson'), second = event(2, { data: 'clé → 🔑' })
  const file: Trace = { file: 'run', fileEpoch: 'f1', async read(offset, most) {
    const handle = openSync(path, 'r'), bytes = Buffer.alloc(most)
    try { return bytes.subarray(0, readSync(handle, bytes, 0, most, offset)) } finally { closeSync(handle) }
  } }
  async function run() {
    const db = new DatabaseSync(join(dir, 'telemetry.db'))
    try { return { result: await importTrace(file, db, 4096), observations: saved(db), found: coverage(stream, db) } } finally { db.close() }
  }
  const one = lines(event(1)), two = lines(second), cut = two.indexOf(Buffer.from('🔑')) + 2
  writeFileSync(path, one)
  appendFileSync(path, two.subarray(0, cut))
  assert.deepEqual((await run()).result, { ...none, state: 'imported', offset: one.length, inserted: 1 })
  assert.deepEqual((await run()).result, { ...none, state: 'waiting', offset: one.length })

  appendFileSync(path, two.subarray(cut))
  const { result, observations, found } = await run()
  assert.deepEqual(result, { ...none, state: 'imported', offset: one.length + two.length, inserted: 1 })
  assert.deepEqual(found, { first: 1, last: 2, events: 2, gaps: [] })
  // The same digest as an import that was never interrupted.
  const whole = memory(t)
  await importTrace(trace('copy', lines(event(1), second)), whole, 4096)
  assert.deepEqual(observations, saved(whole))
})

for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
  test(`resume a trace and fill a gap with returnArrays=${returnArrays}, readBigInts=${readBigInts}`, async t => {
    const db = new DatabaseSync(':memory:', { returnArrays, readBigInts })
    t.after(() => db.close())
    const sample = () => db.prepare('SELECT 1 AS n').get()
    const before = sample()
    const first = lines(event(1), event(3))
    const full = Buffer.concat([first, lines(event(2), event(3))])
    await importTrace(trace('log', first), db, 4096)
    assert.deepEqual(coverage(stream, db), { first: 1, last: 3, events: 2, gaps: [{ from: 2, to: 2 }] })
    assert.deepEqual(await importTrace(trace('log', full), db, 4096),
      { ...none, state: 'imported', offset: full.length, inserted: 1, duplicate: 1 })
    assert.deepEqual(coverage(stream, db), { first: 1, last: 3, events: 3, gaps: [] })
    assert.deepEqual(await importTrace(trace('log', full), db, 4096),
      { ...none, state: 'waiting', offset: full.length })
    assert.deepEqual(sample(), before)
  })
}

test('1,3 then 2,3 twice closes the gap with three observations', async t => {
  const db = memory(t)
  await importTrace(trace('a', lines(event(1), event(3))), db, 4096)
  assert.deepEqual(coverage(stream, db), { first: 1, last: 3, events: 2, gaps: [{ from: 2, to: 2 }] })
  // A mirror keeps the data somewhere else. It is still the same event.
  const overlap = lines(event(2), event(3, { dataRef: 'mirror/3' }))
  assert.deepEqual(await importTrace(trace('b', overlap), db, 4096), { ...none, state: 'imported', offset: overlap.length, inserted: 1, duplicate: 1 })
  assert.equal((await importTrace(trace('c', overlap), db, 4096)).duplicate, 2)
  assert.deepEqual(coverage(stream, db), { first: 1, last: 3, events: 3, gaps: [] })

  const before = saved(db)
  await importTrace(trace('d', lines(event(3, { revision: 2, data: 'corrected' }))), db, 4096)
  const after = saved(db)
  assert.deepEqual(after.slice(0, 3), before)
  assert.deepEqual([after[3].position, after[3].revision, after[3].corrects], [4, 2, 2])
  const more = [event(3, { revision: 4, data: 'again' }), event(3, { revision: 3, data: 'late' })]
  assert.deepEqual(await importTrace(trace('e', lines(...more)), db, 4096), { ...none, state: 'imported', offset: lines(...more).length, superseded: 2 })
  assert.deepEqual(saved(db).slice(4).map(r => [r.revision, r.corrects]), [[4, 4], [3, 4]])
  assert.equal(coverage(stream, db)?.events, 3)
  assert.equal(coverage({ ...stream, scope: { ...stream.scope, project: 'other' } }, db), null)
})

test('each correction points to the highest lower revision already on file', async t => {
  const db = memory(t)
  const rows = [3, 1, 4, 2].map(revision => event(1, { revision, data: 'v' + revision }))
  const expected = [[3, null], [1, null], [4, 1], [2, 2]]
  for (const [i, row] of rows.entries()) {
    const page = trace('part-' + i, lines(row))
    await importTrace(page, db, 4096)
    assert.equal((await importTrace(page, db, 4096)).state, 'waiting')
    assert.deepEqual(saved(db).map(r => [r.revision, r.corrects]), expected.slice(0, i + 1))
  }
  const replay = rows.map(row => ({ ...row, dataRef: 'mirror/' + row.revision }))
  const mirror = lines(...replay, { ...rows[1], data: 'disputed' })
  assert.deepEqual(await importTrace(trace('copy', mirror), db, 4096),
    { ...none, state: 'imported', offset: mirror.length, duplicate: 4, rejected: 1 })
  assert.deepEqual(saved(db).map(r => [r.revision, r.corrects]), expected)
})

test('a committed refusal from an older writer remains even if a mirror fills the gap', async t => {
  const db = memory(t)
  await importTrace(trace('newer', lines(event(1, { revision: 2 }))), db, 4096)
  const bytes = lines(event(1)), prior = trace('original', bytes)
  db.prepare('INSERT INTO imports VALUES (?, ?, ?)').run(prior.file, prior.fileEpoch, bytes.length)
  db.prepare('INSERT INTO rejected VALUES (?, ?, 0, ?)').run(prior.file, prior.fileEpoch, 'conflict')
  assert.equal((await importTrace(prior, db, 4096)).state, 'waiting')
  assert.deepEqual(saved(db).map(r => r.revision), [2])
  assert.equal((await importTrace(trace('mirror', bytes), db, 4096)).superseded, 1)
  assert.deepEqual(importSummary(prior, db, () => true), { offset: bytes.length, rejected: 1 })
  assert.deepEqual(saved(db).map(r => r.revision), [2, 1])
})

test('a line over the limit stops the import before it, and a replaced file starts over', async t => {
  const db = memory(t), one = lines(event(1)), long = Buffer.from('{"data":"' + 'x'.repeat(5000)), asked: number[][] = []
  const file = trace('a', Buffer.concat([one, long])), read = file.read
  file.read = async (offset, most) => { asked.push([offset, most]); return read(offset, most) }
  assert.equal((await importTrace(file, db, one.length + 9)).state, 'imported')
  for (let again = 0; again < 2; again++) {
    assert.deepEqual(await importTrace(file, db, one.length + 9), { ...none, state: 'oversized', offset: one.length })
  }
  assert.deepEqual(asked, [0, one.length, one.length].map(offset => [offset, one.length + 9]))

  const kept = saved(db), next = event(1, { epoch: 'e2' })
  assert.equal((await importTrace(trace('a', lines(next), 'f2'), db, 4096)).inserted, 1)
  assert.deepEqual(saved(db).slice(0, 1), kept)
  assert.deepEqual(coverage({ ...stream, epoch: 'e2' }, db), { first: 1, last: 1, events: 1, gaps: [] })
  assert.deepEqual(await importTrace(trace('a', one), db, 4096), { ...none, state: 'waiting', offset: one.length })
})

test('a bad line is recorded where it is and does not hide the next one', async t => {
  const db = memory(t), good = lines(event(1))
  const bad: [Buffer, string][] = [[Buffer.from('{broken\n'), 'malformed'], [Buffer.from('\n'), 'malformed'], [Buffer.from('null\n'), 'malformed'],
    [Buffer.from(JSON.stringify(event(5, { data: '\xff' })) + '\n', 'latin1'), 'malformed'], [Buffer.from(JSON.stringify({ ...event(5), data: 5 }) + '\n'), 'malformed'],
    [lines(event(5, { data: 'x\ud800' })), 'malformed'],
    [lines(event(5, { source: ' ' })), 'unattributed'], [lines(event(1, { data: 'changed' })), 'conflict']]
  const bytes = Buffer.concat([good, ...bad.map(([line]) => line), lines(event(2))])
  assert.deepEqual(await importTrace(trace('a', bytes), db, 4096), { ...none, state: 'imported', offset: bytes.length, inserted: 2, rejected: bad.length })
  let offset = good.length
  const expected = bad.map(([line, reason]) => { const at = offset; offset += line.length; return { offset: at, reason } })
  assert.deepEqual(db.prepare('SELECT offset, reason FROM rejected ORDER BY offset').all().map(row => ({ ...row })), expected)
  assert.deepEqual(coverage(stream, db), { first: 1, last: 2, events: 2, gaps: [] })
})

test('feature: recover a rejected correction after the committed page reply is lost', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'import-reply-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'history.db')
  const bytes = lines(event(1), event(2), event(1, { data: 'different' }))
  const copy = trace('replay', bytes)
  const owner = new DatabaseSync(path)
  try { await importTrace(copy, owner, 4096) } finally { owner.close() }
  const reader = new DatabaseSync(path)
  t.after(() => reader.close())
  const retry = await importTrace(copy, reader, 4096)
  assert.deepEqual(retry, { ...none, state: 'waiting', offset: bytes.length })
  assert.deepEqual(coverage(stream, reader), { first: 1, last: 2, events: 2, gaps: [] })
  const before = saved(reader)
  const summary = importSummary(copy, reader, () => true)
  assert.deepEqual(summary, { offset: bytes.length, rejected: 1 })
  assert.notEqual(retry.rejected, summary.rejected)
  assert.deepEqual(saved(reader), before)
})

test('the reader checks permission twice for one exact generation and exposes only two counts', async t => {
  const db = memory(t)
  const id = { file: 'logs/one', fileEpoch: 'old' }
  const permits = (key: Readonly<typeof id>) => key.file === id.file && key.fileEpoch === id.fileEpoch
  const bytes = Buffer.concat([lines(event(1), event(2, { source: '' })), Buffer.from('{\n')])
  await importTrace(trace(id.file, bytes, id.fileEpoch), db, bytes.length)
  const current = trace(id.file, lines(event(3)), 'new')
  await importTrace(current, db, 4096)
  assert.deepEqual(importSummary(id, db, permits), { offset: bytes.length, rejected: 2 })
  assert.deepEqual(importSummary(current, db, () => true), { offset: lines(event(3)).length, rejected: 0 })
  for (const other of [current, { ...id, file: 'logs/two' }]) {
    assert.throws(() => importSummary(other, db, permits), /not authorized/)
  }
  assert.equal(importSummary({ ...id, fileEpoch: 'future' }, db, () => true), null)
  const mutable = { ...id }
  let checks = 0
  assert.throws(() => importSummary(mutable, db, key => {
    assert.deepEqual(key, id)
    mutable.fileEpoch = 'new'
    return ++checks === 1
  }), /not authorized/)
  assert.equal(checks, 2)
  assert.throws(() => importSummary(id, db, () => { throw new Error('private grant') }), /^Error: not authorized$/)
  const empty = memory(t)
  assert.throws(() => importSummary(id, empty, () => false), /not authorized/)
  assert.throws(() => importSummary(id, empty, permits), /no such table/)
  assert.throws(() => importSummary({ ...id, fileEpoch: ' ' }, db, permits), /missing file identity/)
})

test('an unreadable refusal is not a clean import', async t => {
  const db = memory(t), page = trace('editor', Buffer.from('bad\n'))
  await importTrace(page, db, 100)
  const read = () => importSummary(page, db, () => true)
  assert.deepEqual(read(), { offset: 4, rejected: 1 })
  db.exec('CREATE TEMP VIEW rejected AS SELECT file, epoch, NULL AS offset, reason FROM main.rejected')
  assert.throws(read, /unusable position/)
  db.exec('DROP VIEW temp.rejected')
  assert.deepEqual(read(), { offset: 4, rejected: 1 })

  // Node 24.10 added column authorization. Earlier readers exercise the same missing position above.
  if (typeof db.setAuthorizer !== 'function') return
  for (const refusal of [constants.SQLITE_DENY, constants.SQLITE_IGNORE]) {
    db.setAuthorizer((action, table, column) =>
      action === constants.SQLITE_READ && table === 'rejected' && column === 'offset'
        ? refusal : constants.SQLITE_OK)
    assert.throws(read)
  }
  db.setAuthorizer(null)
  assert.deepEqual(read(), { offset: 4, rejected: 1 })
})

test('the same saved prefix supplies both totals across simultaneous writers', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'import-cuts-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'trace.db'), writer = new DatabaseSync(file), reader = new DatabaseSync(file)
  t.after(() => { reader.close(); writer.close() })
  writer.exec('PRAGMA journal_mode = WAL')
  const first = lines(event(1)), both = Buffer.concat([first, Buffer.from('!\n')])
  const original = trace('input', first)
  await importTrace(original, writer, 4096)
  const read = () => importSummary(original, reader, () => true)
  reader.exec('BEGIN')
  assert.deepEqual(read(), { offset: first.length, rejected: 0 })
  await importTrace(trace('input', both), writer, 4096)
  assert.deepEqual(read(), { offset: first.length, rejected: 0 })
  reader.exec('COMMIT')
  assert.deepEqual(read(), { offset: both.length, rejected: 1 })
  writer.exec('UPDATE imports SET offset=1')
  assert.throws(read, /unusable position/)
  writer.exec('UPDATE imports SET offset=-1')
  assert.throws(read, /unusable position/)
})

test('bounded: every three-line split recovers the same counts on both sides of a generation change', async t => {
  let checked = 0, missed = 0
  const good = lines(event(1)), bad = Buffer.from('!\n')
  for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
    const db = new DatabaseSync(':memory:', { returnArrays, readBigInts })
    t.after(() => db.close())
    const mode = () => db.prepare('SELECT 1 AS value').get()
    const before = mode()
    for (let mask = 0; mask < 8; mask++) for (let split = 0; split <= 3; split++) {
      const file = String(mask) + '-' + split
      const all = [0, 1, 2].map(i => mask & (1 << i) ? bad : good)
      const copies = [all.slice(0, split), all.slice(split)]
      for (const [epoch, batch] of copies.entries()) {
        const copy = trace(file, Buffer.concat(batch), String(epoch))
        await importTrace(copy, db, 4096)
      }
      for (const [epoch, batch] of copies.entries()) {
        const bytes = Buffer.concat(batch), copy = trace(file, bytes, String(epoch))
        const retry = await importTrace(copy, db, 4096)
        const rejected = batch.filter(part => part === bad).length
        const want = bytes.length ? { offset: bytes.length, rejected } : null
        assert.deepEqual(importSummary(copy, db, () => true), want)
        if (retry.rejected !== rejected) missed++
        checked++
      }
    }
    assert.deepEqual(mode(), before)
  }
  assert.deepEqual([checked, missed], [256, 136])
})

test('a failed save keeps neither the page nor its position', async t => {
  const db = memory(t), bytes = lines(event(1), event(2))
  await importTrace(trace('start', Buffer.alloc(0)), db, 10)
  for (const table of ['observations', 'imports']) {
    const when = table === 'observations' ? 'WHEN NEW.seq = 2' : ''
    db.exec(`CREATE TRIGGER full BEFORE INSERT ON ${table} ${when} BEGIN SELECT RAISE(ABORT, 'disk full'); END`)
    await assert.rejects(importTrace(trace('a', bytes), db, 4096), /unavailable|disk full/)
    assert.deepEqual([saved(db), db.isTransaction], [[], false])
    db.exec('DROP TRIGGER full')
  }
  assert.equal((await importTrace(trace('a', bytes), db, 4096)).inserted, 2)
})

test('a failed setup releases the journal, and works once repaired', async t => {
  const db = memory(t), bytes = lines(event(1))
  // The name of one table is already taken by an index.
  db.exec('CREATE TABLE other (id INTEGER); CREATE INDEX rejected ON other (id)')
  await assert.rejects(importTrace(trace('a', bytes), db, 4096), /rejected/)
  assert.equal(db.isTransaction, false)
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE name='imports'").get()?.n, 0)
  db.exec('DROP INDEX rejected')
  assert.equal((await importTrace(trace('a', bytes), db, 4096)).inserted, 1)
})

test('a position outside the file format is refused before reading or saving', async t => {
  const db = memory(t), bytes = lines(event(1)), untouched = { ...trace('a', bytes), read: async () => assert.fail('read') }
  await importTrace(trace('a', Buffer.alloc(0)), db, 10)
  db.exec("INSERT INTO imports VALUES ('a', 'f1', -1)")
  await assert.rejects(importTrace(untouched, db, 4096), /unusable position/)
  // The next position would no longer be an exact number.
  db.prepare('UPDATE imports SET offset=?').run(BigInt(Number.MAX_SAFE_INTEGER))
  await assert.rejects(importTrace({ ...trace('a', bytes), read: async () => bytes }, db, 4096), /unusable position/)
  assert.deepEqual([saved(db), db.isTransaction], [[], false])
})

test('two importers of one file save each page once', async t => {
  const db = memory(t), bytes = lines(event(1), event(2), event(1, { data: 'changed' }))
  const both = await Promise.all([1, 2].map(() => importTrace(trace('a', bytes), db, 4096)))
  assert.deepEqual(both, [{ ...none, state: 'imported', offset: bytes.length, inserted: 2, rejected: 1 },
    { ...none, state: 'moved', offset: bytes.length }])
})

test('an unusable request or an oversized reply is refused', async t => {
  const db = memory(t), bytes = lines(event(1))
  for (const most of [0, 1.5, NaN]) await assert.rejects(importTrace(trace('a', bytes), db, most), /invalid page size/)
  for (const name of [' ', 'a\ud800']) {
    await assert.rejects(importTrace(trace(name, bytes), db, 10), /missing file identity/)
    await assert.rejects(importTrace(trace('a', bytes, name), db, 10), /missing file identity/)
  }
  await assert.rejects(importTrace({ ...trace('a', bytes), read: async () => bytes }, db, 10), /larger than requested/)
})

// Every choice of three imported files, each any subset of events 1, 2, 3 and a
// correction of 3, in that order. The expected answer comes from a plain list.
async function checkImports(run: typeof importTrace) {
  const all = [event(1), event(2), event(3), event(3, { revision: 2, data: 'corrected' })]
  const subsets = Array.from({ length: 16 }, (_, bits) => all.filter((_, index) => bits & 1 << index))
  let histories = 0
  for (const a of subsets) for (const b of subsets) for (const c of subsets) {
    const db = new DatabaseSync(':memory:'), kept: Line[] = []
    for (const [index, file] of [a, b, c].entries()) {
      const expected = { ...none }
      for (const line of file) {
        const known = kept.filter(({ seq }) => seq === line.seq)
        if (known.includes(line)) expected.duplicate++
        else { expected[known.length ? 'superseded' : 'inserted']++; kept.push(line) }
      }
      const { state, offset, ...counts } = await run(trace('file ' + index, lines(...file)), db, 4096)
      assert.deepEqual(counts, expected)
      assert.deepEqual([state, offset], [file.length ? 'imported' : 'waiting', lines(...file).length])
      const seen = [1, 2, 3].filter(seq => kept.some(line => line.seq === seq))
      assert.deepEqual(coverage(stream, db), !seen.length ? null : { first: seen[0], last: seen.at(-1), events: seen.length,
        gaps: seen.includes(1) && seen.includes(3) && !seen.includes(2) ? [{ from: 2, to: 2 }] : [] })
      assert.deepEqual(saved(db).map(({ seq, revision }) => [seq, revision]), kept.map(({ seq, revision }) => [seq, revision]))
    }
    db.close()
    histories++
  }
  return histories
}

// Every byte at which a log of three lines can stop growing for a while, with a
// page that fits exactly one line, one more byte, or everything.
async function checkCuts(run: typeof importTrace) {
  const parts = [event(1), event(2, { data: 'clé 🔑' }), event(3)].map(line => lines(line)), bytes = Buffer.concat(parts)
  const longest = Math.max(...parts.map(part => part.length)), ends = [0, 1, 2, 3].map(n => Buffer.concat(parts.slice(0, n)).length)
  let cuts = 0
  for (let cut = 0; cut <= bytes.length; cut++) for (const most of [longest, longest + 1, bytes.length + 1]) {
    const db = new DatabaseSync(':memory:')
    for (const visible of [cut, bytes.length]) {
      const whole = ends.findLastIndex(end => end <= visible)
      for (let turn = 0; turn < 4; turn++) await run(trace('a', bytes.subarray(0, visible)), db, most)
      assert.deepEqual(saved(db).map(({ seq }) => seq), [1, 2, 3].slice(0, whole))
      assert.deepEqual({ ...await run(trace('a', bytes.subarray(0, visible)), db, most) }, { ...none, state: 'waiting', offset: ends[whole] })
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM rejected').get()?.n, 0)
    db.close()
    cuts++
  }
  return [cuts, bytes.length]
}

test('bounded: every overlap of three small files and every place a line can be cut', async () => {
  assert.equal(await checkImports(importTrace), 16 ** 3)
  const [cuts, length] = await checkCuts(importTrace)
  assert.equal(cuts, (length + 1) * 3)
})

test('negative control: the same checks catch three wrong importers', async () => {
  // One position shared by all files, a repeat saved as a new stream, and a
  // partial line taken as finished.
  await assert.rejects(checkImports((file, db, most) => importTrace({ ...file, file: 'shared' }, db, most)), assert.AssertionError)
  await assert.rejects(checkImports((file, db, most) => importTrace({ ...file, read: async (offset, size) =>
    Buffer.from(Buffer.from(await file.read(offset, size)).toString().replaceAll('"e1"', JSON.stringify(file.file))) }, db, most)), assert.AssertionError)
  await assert.rejects(checkCuts((file, db, most) => importTrace({ ...file, read: async (offset, size) => {
    const page = await file.read(offset, size - 1)
    return page.length && page.at(-1) !== 10 ? Buffer.concat([page, Buffer.from('\n')]) : page
  } }, db, most)), assert.AssertionError)
})

test('a saved progress gap survives later import and a correction', async t => {
  const db = memory(t)
  const pin = { through: 2, permits: () => true }
  await importTrace(trace('start', lines(event(1), event(3))), db, 4096)
  const then = coverage(stream, db)
  await importTrace(trace('mirror', lines(event(2), event(3), event(3, { revision: 2, data: 'corrected' }))), db, 4096)
  assert.deepEqual(coverage(stream, db), { first: 1, last: 3, events: 3, gaps: [] })
  assert.deepEqual(coverage(stream, db, pin), then)
  assert.equal(coverage(stream, db, { ...pin, through: 0 }), null)
})

test('feature: reconnect to the same saved progress positions after a correction', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'progress-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'journal.db')
  const page = { through: 'latest' as const, after: 0, limit: 1, permits: () => true }
  const first = new DatabaseSync(file)
  t.after(() => { if (first.isOpen) first.close() })
  const progress = event(3, { kind: 'progress', data: '60%', dataRef: 'private' })
  const foreign = { ...stream.scope, project: 'other' }
  const start = { position: 1, seq: 1, revision: 1 }
  await importTrace(trace('start', lines(event(1), event(2, { scope: foreign }), progress, event(4, { scope: foreign }))), first, 4096)
  const old = tracePositions(stream, first, page)
  first.close()
  assert.deepEqual(old, { through: 3, rows: [start] })

  const db = new DatabaseSync(file, { returnArrays: true, readBigInts: true })
  t.after(() => db.close())
  await importTrace(trace('more', lines(event(2), progress, { ...progress, revision: 2, data: '40%' })), db, 4096)
  const second = { position: 3, seq: 3, revision: 1 }
  const next = { ...page, through: old.through, after: old.rows[0].position }
  assert.deepEqual(tracePositions(stream, db, next), { through: 3, rows: [second] })
  assert.deepEqual(tracePositions(stream, db, { ...next, after: 3 }).rows, [])
  assert.deepEqual(coverage(stream, db, next)?.gaps, [{ from: 2, to: 2 }])
  assert.deepEqual(tracePositions(stream, db, { ...page, limit: 10 }), { through: 6, rows: [
    start, second, { position: 5, seq: 2, revision: 1 }, { position: 6, seq: 3, revision: 2 },
  ] })
})

test('a missing saved position is not silently replaced by the closest available progress', async t => {
  const db = memory(t)
  const other = { ...stream.scope, project:'other' }
  await importTrace(trace('start', lines(event(1), event(2,{scope:other}), event(3))), db, 4096)
  for (const through of [2,4]) {
    const page = { through, after:0, limit:5, permits:()=>true }
    assert.throws(()=>tracePositions(stream,db,page), /position unavailable/)
    assert.throws(()=>coverage(stream,db,page), /position unavailable/)
  }
  assert.deepEqual(tracePositions(stream,db,{through:0,after:0,limit:1,permits:()=>true}),{through:0,rows:[]})
})

test('each historical read checks the current grant for the entire stream and cut', async t => {
  const db = memory(t)
  await importTrace(trace('a', lines(event(1), event(3), event(2))), db, 4096)
  const page = { through: 2, after: 0, limit: 1,
    permits: (who: typeof stream, cut: number | 'latest') => cut === 2 && who.source === stream.source &&
      who.epoch === stream.epoch && who.scope.project === stream.scope.project &&
      who.scope.run === stream.scope.run && who.scope.attempt === stream.scope.attempt }
  const unauthorized = { ...page, permits: () => false }
  const empty = memory(t)
  assert.throws(() => tracePositions(stream, empty, unauthorized), /not authorized/)
  assert.throws(() => coverage(stream, empty, unauthorized), /not authorized/)
  const denied = (who: typeof stream, read: Parameters<typeof tracePositions>[2]) => {
    assert.throws(() => tracePositions(who, db, read), /not authorized/)
    assert.throws(() => coverage(who, db, read), /not authorized/)
  }
  assert.equal(tracePositions(stream, db, page).through, 2)
  for (const field of ['project', 'run', 'attempt']) denied({ ...stream, scope: { ...stream.scope, [field]: 'other' } }, page)
  denied({ ...stream, source: 'other' }, page)
  denied({ ...stream, epoch: 'other' }, page)
  denied(stream, { ...page, through: 3 })
  denied(stream, { ...page, through: 'latest' })
  denied(stream, { ...page, after: 1, permits: () => false })
  denied(stream, { ...page, permits: () => { throw Error('unavailable') } })
  let checks = 0
  denied(stream, { ...page, permits: () => ++checks % 2 === 1 })
  for (const bad of [{ after: -1 }, { after: 3 }, { limit: 0 }, { limit: 0.5 }, { through: NaN }])
    assert.throws(() => tracePositions(stream, db, { ...page, ...bad }), /invalid/)
})
