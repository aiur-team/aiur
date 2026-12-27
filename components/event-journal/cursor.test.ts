import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { read } from './cursor.ts'
import { appendFact } from './retained.ts'
import { publish, subscribe, type Fact, type Stream } from './topics.ts'

const ready = { project: 'acme/game', origin: 'A', topic: 'build.ready' }
const yes = () => true
type Cursor = Parameters<typeof read>[0]['after']

function memory(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => { if (db.isOpen) db.close() })
  return db
}

// Fill the real journal. Event N is the Nth fact, so its ID names its sequence.
function fill(db: DatabaseSync, last: number, keep = 100, stream = ready) {
  let generation = ''
  for (let id = 1; id <= last; id++) {
    const saved = appendFact({ ...stream, eventId: String(id), digest: 'sha256:' + id, ref: 'build/' + id }, db, keep)
    assert.ok(typeof saved !== 'string')
    generation = saved.streamGeneration
  }
  return (sequence: number) => ({ streamGeneration: generation, sequence })
}

const ids = (result: ReturnType<typeof read>) => typeof result === 'string' ? result
  : 'gap' in result ? { gap: result.gap.oldest } : { ids: result.events.map(fact => fact.eventId), through: result.through }

for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
  test(`append and resume with caller settings returnArrays=${returnArrays}, readBigInts=${readBigInts}`, t => {
    const db = new DatabaseSync(':memory:', { returnArrays, readBigInts })
    t.after(() => db.close())
    const sample = () => db.prepare('SELECT 1 AS n').get()
    const before = sample()
    const page = (after: Cursor) => ids(read({ ...ready, after, limit: 1 }, db, yes))
    assert.equal(page(null), 'liveOnly')

    const at = fill(db, 3, 2)
    const third = { ...ready, eventId: '3', digest: 'sha256:3', ref: 'build/3' }
    assert.deepEqual(appendFact(third, db, 2), { ...at(3), duplicate: true })
    assert.equal(appendFact({ ...third, digest: 'changed' }, db, 2), 'conflict')
    assert.deepEqual(page(at(0)), { gap: 2 })
    assert.deepEqual(page(at(1)), { ids: ['2'], through: 2 })
    assert.deepEqual(page(at(2)), { ids: ['3'], through: 3 })
    assert.deepEqual(page(at(3)), { ids: [], through: 3 })

    db.exec('UPDATE streams SET last=2')
    assert.equal(page(at(2)), 'corrupt')
    assert.deepEqual(sample(), before)
  })
}

test('feature: a listener that lost its connection catches up once, then follows live', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cursor-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'journal.db'), writer = new DatabaseSync(path)
  const stream: Stream = { bindings: new Set(), append: fact => appendFact(fact, writer, 100) }
  const applied: string[] = [], send = (id: string) => publish(stream,
    { ...ready, eventId: id, digest: 'sha256:' + id, ref: 'build/' + id, retain: true })
  const stop = subscribe(stream, ready, fact => { applied.push(fact.eventId) })
  const first = send('1')
  assert.ok(typeof first !== 'string' && first.streamGeneration)
  let after: Cursor = { streamGeneration: first.streamGeneration, sequence: 1 }
  stop()
  send('2'); send('3'); send('4')
  writer.close()

  // Another process opens the journal and pages through what was missed.
  const reader = new DatabaseSync(path)
  t.after(() => reader.close())
  for (let events: Fact[] | undefined; !events || events.length;) {
    const page = read({ ...ready, after, limit: 2 }, reader, yes)
    assert.ok(typeof page !== 'string' && 'events' in page)
    events = page.events
    applied.push(...events.map(fact => fact.eventId))
    after = { streamGeneration: page.streamGeneration, sequence: page.through }
  }
  assert.deepEqual(applied, ['1', '2', '3', '4'])
})

test('an expired cursor is a gap at 9 and a limit of one returns only 9', t => {
  const db = memory(t), at = fill(db, 11, 3)
  assert.deepEqual(read({ ...ready, after: at(6), limit: 5 }, db, yes),
    { gap: { streamGeneration: at(0).streamGeneration, oldest: 9 } })
  assert.deepEqual(read({ ...ready, after: at(8), limit: 1 }, db, yes), {
    events: [{ ...ready, eventId: '9', digest: 'sha256:9', ref: 'build/9' }],
    streamGeneration: at(0).streamGeneration, through: 9,
  })
  // A first read is told when the beginning has gone, and can start at the gap.
  assert.deepEqual(ids(read({ ...ready, after: null, limit: 5 }, db, yes)), { gap: 9 })
  assert.deepEqual(ids(read({ ...ready, after: at(11), limit: 5 }, db, yes)), { ids: [], through: 11 })
})

test('after a gap, a fresh snapshot and the kept facts leave nothing out', t => {
  // The source holds the latest value of each item. Facts 1 to 8 have expired.
  const db = memory(t), at = fill(db, 11, 3), source = new Map([['door', 5], ['key', 11]])
  const found = read({ ...ready, after: at(6), limit: 5 }, db, yes)
  assert.ok(typeof found !== 'string' && 'gap' in found)
  const view = new Map(source)
  // One more change lands after the snapshot was taken.
  source.set('door', 12)
  appendFact({ ...ready, eventId: '12', digest: 'sha256:12', ref: 'door' }, db, 4)
  const { streamGeneration, oldest } = found.gap
  const next = read({ ...ready, after: { streamGeneration, sequence: oldest - 1 }, limit: 5 }, db, yes)
  assert.deepEqual(ids(next), { ids: ['9', '10', '11', '12'], through: 12 })
  assert.ok(typeof next !== 'string' && 'events' in next)
  for (const { ref } of next.events) if (source.has(ref)) view.set(ref, source.get(ref)!)
  assert.deepEqual(view, source)
})

test('a topic without saved facts is live only', t => {
  const db = memory(t), live = { ...ready, topic: 'build.progress', after: null, limit: 5 }
  assert.equal(read(live, undefined, yes), 'liveOnly')
  assert.equal(read(live, db, yes), 'liveOnly')
  fill(db, 1)
  assert.equal(read(live, db, yes), 'liveOnly')
})

test('cursor 12 cannot continue in a replaced journal that holds 1 to 15', t => {
  const old = fill(memory(t), 12)(12), replaced = memory(t), at = fill(replaced, 15)
  const gap = { gap: { streamGeneration: at(0).streamGeneration, oldest: 1 } }
  assert.deepEqual(read({ ...ready, after: old, limit: 5 }, replaced, yes), gap)
  // An older copy of the same journal has not reached this cursor yet.
  assert.deepEqual(read({ ...ready, after: at(16), limit: 5 }, replaced, yes), gap)
})

test('a damaged page is refused whole and reads normally after repair', t => {
  const db = memory(t), at = fill(db, 11), request = { ...ready, after: at(8), limit: 3 }
  const good = { ids: ['9', '10', '11'], through: 11 }
  for (const column of ['event', 'digest', 'ref']) {
    const value = db.prepare(`SELECT ${column} AS value FROM facts WHERE sequence=10`).get()!.value
    for (const damage of ['', ' ']) {
      db.prepare(`UPDATE facts SET ${column}=? WHERE sequence=10`).run(damage)
      assert.equal(read(request, db, yes), 'corrupt')
    }
    db.prepare(`UPDATE facts SET ${column}=? WHERE sequence=10`).run(value)
    assert.deepEqual(ids(read(request, db, yes)), good)
  }
  db.exec('DELETE FROM facts WHERE sequence=11')
  assert.equal(read(request, db, yes), 'corrupt')
  assert.deepEqual(ids(read({ ...request, limit: 2 }, db, yes)), { ids: ['9', '10'], through: 10 })
  db.exec('DROP TABLE facts')
  assert.equal(read(request, db, yes), 'corrupt')
})

test('a retained fact past the recorded end invalidates a gap, a partial page and an empty page', t => {
  const db = memory(t), at = fill(db, 10, 2), other = { ...ready, origin: 'B' }
  const neighbour = fill(db, 11, 2, other)
  const setEnd = db.prepare('UPDATE streams SET last=? WHERE generation=?')
  const page = (after: Cursor) => ids(read({ ...ready, after, limit: 1 }, db, yes))

  setEnd.run(9, at(0).streamGeneration)
  for (const after of [null, at(8), at(9)]) assert.equal(page(after), 'corrupt')
  assert.deepEqual(ids(read({ ...other, after: neighbour(10), limit: 1 }, db, yes)), { ids: ['11'], through: 11 })

  setEnd.run(10, at(0).streamGeneration)
  assert.deepEqual(page(null), { gap: 9 })
  assert.deepEqual(page(at(8)), { ids: ['9'], through: 9 })
  assert.deepEqual(page(at(9)), { ids: ['10'], through: 10 })
})

test('a stream record that cannot be right is corrupt', t => {
  for (const damage of ["UPDATE streams SET last=2", "UPDATE streams SET last=0", "UPDATE facts SET sequence=0 WHERE sequence=1",
    "UPDATE streams SET generation=' '; UPDATE facts SET generation=' '"]) {
    const db = memory(t), at = fill(db, 11, 3)
    if (damage.includes('sequence=1')) db.exec('UPDATE facts SET sequence=1 WHERE sequence=9')
    db.exec(damage)
    // A gap would send the caller to a position that does not exist.
    assert.equal(read({ ...ready, after: at(1), limit: 1 }, db, yes), 'corrupt', damage)
  }
})

test('the access check cannot change what is read', t => {
  const old = fill(memory(t), 12)(12), db = memory(t), at = fill(db, 15), after = { ...old }
  const request = { ...ready, after, limit: 5 }
  const result = read(request, db, stream => {
    after.streamGeneration = at(0).streamGeneration
    request.topic = 'review.ready'
    try { (stream as { topic: string }).topic = 'review.ready' } catch { /* It is frozen. */ }
    return true
  })
  assert.deepEqual(ids(result), { gap: 1 })
})

test('a fact that is not committed yet is never shown', t => {
  const db = memory(t), at = fill(db, 1)
  db.exec("BEGIN; UPDATE streams SET last=2; INSERT INTO facts SELECT generation, 2, '2', 'sha256:2', 'build/2' FROM streams")
  assert.throws(() => read({ ...ready, after: at(1), limit: 5 }, db, yes), { message: 'read inside a transaction' })
  db.exec('ROLLBACK')
  assert.deepEqual(ids(read({ ...ready, after: at(1), limit: 5 }, db, yes)), { ids: [], through: 1 })
})

test('a damaged file is corrupt, and a locked one is not mistaken for it', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cursor-')), path = join(dir, 'journal.db')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const writer = new DatabaseSync(path), reader = new DatabaseSync(path)
  const request = { ...ready, after: fill(writer, 3)(1), limit: 5 }
  writer.exec('BEGIN EXCLUSIVE')
  assert.throws(() => read(request, reader, yes), /locked/)
  writer.exec('COMMIT')
  assert.deepEqual(ids(read(request, reader, yes)), { ids: ['2', '3'], through: 3 })
  writer.close()
  reader.close()
  // Keep the header and schema page. Overwrite every page that holds rows.
  writeFileSync(path, readFileSync(path).fill(0xff, 4096))
  const damaged = new DatabaseSync(path)
  t.after(() => damaged.close())
  assert.equal(read(request, damaged, yes), 'corrupt')
})

test('lost access hides every result, even when it is withdrawn during the read', t => {
  const db = memory(t), at = fill(db, 11, 3), asked: unknown[] = []
  const no = (stream: unknown) => { asked.push(stream); return false }
  const refused = { message: 'read not allowed' }
  for (const after of [null, at(6), at(9)]) {
    assert.throws(() => read({ ...ready, after, limit: 1 }, db, no), refused)
  }
  assert.throws(() => read({ ...ready, topic: 'build.progress', after: null, limit: 1 }, db, no), refused)
  assert.deepEqual(asked[0], ready)
  // An unawaited check is not a yes.
  assert.throws(() => read({ ...ready, after: null, limit: 1 }, db, (async () => true) as unknown as typeof yes), refused)

  // Without access the journal is not even opened.
  const untouched = { prepare() { assert.fail('read without access') } } as unknown as DatabaseSync
  assert.throws(() => read({ ...ready, after: at(6), limit: 1 }, untouched, no), refused)

  let allowed = true
  const revoking = { prepare(sql: string) { allowed = false; return db.prepare(sql) } } as unknown as DatabaseSync
  assert.throws(() => read({ ...ready, after: at(6), limit: 1 }, revoking, () => allowed), refused)
})

test('a page is capped and an unusable request is refused', t => {
  const db = memory(t), at = fill(db, 1002, 2000), page = read({ ...ready, after: null, limit: 1e9 }, db, yes)
  assert.ok(typeof page !== 'string' && 'events' in page)
  assert.deepEqual([page.events.length, page.through], [1000, 1000])
  for (const limit of [0, -1, 1.5, NaN]) {
    assert.throws(() => read({ ...ready, after: null, limit }, db, yes), { message: 'invalid limit' })
  }
  for (const after of [at(-1), at(1.5), { sequence: 1 }, { streamGeneration: ' ', sequence: 1 }, undefined] as Cursor[]) {
    assert.throws(() => read({ ...ready, after, limit: 1 }, db, yes), { message: 'invalid after' })
  }
  // SQLite would read the stream named with the replacement character.
  fill(db, 1, 1, { ...ready, topic: 'build\ufffd' })
  for (const [key, value] of [['topic', 'build\ud800'], ['project', ' '], ['origin', undefined]] as const) {
    assert.throws(() => read({ ...ready, [key]: value, after: null, limit: 1 }, db, () => assert.fail('asked')), { message: 'invalid ' + key })
  }
})

// Every journal of one to four facts, keeping one to four, whole or with one
// saved fact missing. Every cursor from 0 to 5 that belongs to this stream, a
// neighbour in another project, origin or topic, or a replaced journal. Every
// limit from 1 to 5, with and without access. The expected answer comes from
// the list of sequences left in the journal.
function checkReads(reader: typeof read) {
  let reads = 0
  for (const last of [1, 2, 3, 4]) for (const keep of [1, 2, 3, 4]) {
    const oldest = Math.max(1, last - keep + 1), kept = [1, 2, 3, 4].filter(n => n >= oldest && n <= last)
    for (const hole of [0, ...kept]) {
      const db = new DatabaseSync(':memory:'), before = new DatabaseSync(':memory:')
      const own = fill(db, last, keep)
      const cursors = [own, fill(db, 5, 5, { ...ready, project: 'other/game' }),
        fill(db, 5, 5, { ...ready, origin: 'B' }), fill(db, 5, 5, { ...ready, topic: 'review.ready' }), fill(before, 5)]
      db.prepare('DELETE FROM facts WHERE generation=? AND sequence=?').run(own(0).streamGeneration, hole)
      const left = kept.filter(sequence => sequence !== hole)
      const positions = cursors.flatMap(at => [0, 1, 2, 3, 4, 5].map(n => ({ after: at(n) as Cursor, mine: at === own, n })))
      for (const { after, mine, n } of [{ after: null, mine: true, n: 0 }, ...positions]) {
        for (const limit of [1, 2, 3, 4, 5]) for (const access of [true, false]) {
          const wanted = [1, 2, 3, 4].filter(sequence => sequence > n && sequence <= n + limit && sequence <= last)
          const expected = !access ? 'refused' : !left.length ? 'corrupt'
            : !mine || n > last || n + 1 < left[0] ? { gap: left[0] }
            : wanted.some(sequence => !left.includes(sequence)) ? 'corrupt'
            : { ids: wanted.map(String), through: wanted.at(-1) ?? n }
          let actual: unknown
          try {
            const result = reader({ ...ready, after, limit }, db, () => access)
            actual = ids(result)
            if (typeof result !== 'string') {
              const shown = 'gap' in result ? result.gap : result
              assert.equal(shown.streamGeneration, own(0).streamGeneration)
              if ('events' in result) for (const { project, origin, topic } of result.events) {
                assert.deepEqual({ project, origin, topic }, ready)
              }
            }
          } catch (error) {
            if ((error as Error).message !== 'read not allowed') throw error
            actual = 'refused'
          }
          assert.deepEqual(actual, expected, JSON.stringify({ last, keep, hole, after, mine, limit, access }))
          reads++
        }
      }
      db.close()
      before.close()
    }
  }
  return reads
}

test('bounded: every small journal, cursor, limit and access decision', () => {
  // 46 journals, 31 cursors, 5 limits, 2 access decisions.
  assert.equal(checkReads(read), 46 * 31 * 5 * 2)
})

test('negative control: the same reads catch four wrong readers', () => {
  // A cursor trusted by number alone, access ignored, a gap skipped to the
  // oldest fact, and a page that hides damage as the end of the stream.
  const wrong: (typeof read)[] = [
    (request, db, allowed) => {
      const start = read({ ...request, after: null }, db, allowed)
      if (typeof start === 'string') return start
      const { streamGeneration } = 'gap' in start ? start.gap : start
      return read({ ...request, after: request.after && { ...request.after, streamGeneration } }, db, allowed)
    },
    (request, db) => read(request, db, yes),
    (request, db, allowed) => {
      const page = read(request, db, allowed)
      if (typeof page === 'string' || !('gap' in page)) return page
      const { streamGeneration, oldest } = page.gap
      return read({ ...request, after: { streamGeneration, sequence: oldest - 1 } }, db, allowed)
    },
    (request, db, allowed) => {
      const page = read(request, db, allowed)
      return page === 'corrupt' && request.after ? { events: [], streamGeneration: request.after.streamGeneration, through: 0 } : page
    },
  ]
  for (const reader of wrong) assert.throws(() => checkReads(reader), assert.AssertionError)
})
