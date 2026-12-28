import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { appendFact } from './retained.ts'
import { publish, subscribe, type Fact, type Stream } from './topics.ts'

const { retain, ...fact } = { project: 'acme/game', origin: 'A', topic: 'build.ready', eventId: '7',
  digest: 'sha256:X', ref: 'build/7', retain: true }

function journal(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'journal-'))
  const open: DatabaseSync[] = []
  t.after(() => {
    for (const db of open) if (db.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const path = join(dir, 'journal.db')
  return { path, connect() {
    const db = new DatabaseSync(path)
    open.push(db)
    return db
  } }
}

// A real publisher over the real journal. Only the listener is a fixture.
function publisher(db: DatabaseSync, keep = 100) {
  const seen: string[] = []
  const stream: Stream = { bindings: new Set(), append: fact => appendFact(fact, db, keep) }
  subscribe(stream, fact, ({ eventId }) => {
    // The fact is already committed when a listener hears about it.
    assert.equal(db.isTransaction, false)
    seen.push(eventId)
  })
  return { seen, send: (change: Partial<Fact> = {}) => publish(stream, { ...fact, ...change, retain }) }
}

function saved(result: ReturnType<typeof publish> | ReturnType<typeof appendFact>) {
  assert.ok(typeof result !== 'string', 'refused as ' + result)
  assert.ok(result.streamGeneration)
  return result
}

test('feature: a fact is saved, heard once and found again after a restart', t => {
  const { connect } = journal(t), db = connect(), before = publisher(db)
  const first = saved(before.send())
  assert.deepEqual([first.sequence, first.duplicate, before.seen], [1, false, ['7']])
  db.close()

  const after = publisher(connect())
  assert.deepEqual(after.send(), { ...first, duplicate: true })
  assert.equal(after.send({ digest: 'sha256:Y' }), 'conflict')
  assert.deepEqual(after.seen, [])
  const next = saved(after.send({ eventId: '8' }))
  assert.deepEqual([next.sequence, next.streamGeneration, after.seen], [2, first.streamGeneration, ['8']])
})

test('event 7 is a separate fact in each project, origin and topic', t => {
  const { send } = publisher(journal(t).connect())
  send({ eventId: '6' })
  const original = saved(send())
  assert.equal(original.sequence, 2)
  const generations = new Set([original.streamGeneration])
  for (const change of [{ project: 'other/game' }, { origin: 'B' }, { topic: 'review.ready' }]) {
    const other = saved(send({ ...change, digest: 'sha256:Y' }))
    assert.deepEqual([other.sequence, other.duplicate], [1, false])
    assert.deepEqual(send({ ...change, digest: 'sha256:Y' }), { ...other, duplicate: true })
    generations.add(other.streamGeneration)
  }
  assert.equal(generations.size, 4)
  assert.deepEqual(send(), { ...original, duplicate: true })
})

test('a failed save undoes its sequence and notifies nobody', t => {
  const db = journal(t).connect(), { seen, send } = publisher(db)
  send({ eventId: '6' })
  // Fail after the sequence is allocated, inside the real transaction.
  db.exec(`CREATE TRIGGER full BEFORE INSERT ON facts BEGIN SELECT RAISE(ABORT, 'disk full'); END`)
  assert.throws(() => send(), /disk full/)
  assert.throws(() => send({ topic: 'review.ready' }), /disk full/)
  assert.deepEqual([db.isTransaction, seen], [false, ['6']])
  assert.equal(db.prepare('SELECT count(*) AS n FROM streams').get()?.n, 1)

  db.exec('DROP TRIGGER full')
  assert.equal(saved(send()).sequence, 2)
  assert.deepEqual(seen, ['6', '7'])
})

test('a commit blocked by a reader is unavailable, then succeeds on retry', t => {
  const { connect } = journal(t), { seen, send } = publisher(connect()), reader = connect()
  send({ eventId: '6' })
  reader.exec('BEGIN')
  reader.prepare('SELECT * FROM facts').all()
  assert.equal(send(), 'unavailable')
  assert.deepEqual(seen, ['6'])
  reader.exec('COMMIT')
  assert.deepEqual([saved(send()).sequence, seen], [2, ['6', '7']])
})

test('a save inside the caller’s own transaction is refused because it could be undone', t => {
  const db = journal(t).connect(), { seen, send } = publisher(db)
  db.exec('BEGIN')
  assert.equal(send(), 'unavailable')
  assert.equal(db.isTransaction, true)
  db.exec('ROLLBACK')
  assert.deepEqual([saved(send()).sequence, seen], [1, ['7']])
})

test('repeats are recognized only inside the retention window', t => {
  const { seen, send } = publisher(journal(t).connect(), 2)
  send()
  send({ eventId: '8' })
  assert.equal(saved(send()).duplicate, true)
  send({ topic: 'review.ready' })
  assert.equal(saved(send()).duplicate, true)

  // Event 9 pushes 7 out. Its return is a new fact and never reuses a sequence.
  send({ eventId: '9' })
  assert.equal(saved(send({ eventId: '8' })).duplicate, true)
  const again = saved(send({ digest: 'sha256:Y' }))
  assert.deepEqual([again.sequence, again.duplicate], [4, false])
  assert.deepEqual(seen, ['7', '8', '9', '7'])
  // The busy stream leaves a quiet one alone.
  assert.equal(saved(send({ topic: 'review.ready' })).duplicate, true)
})

test('processes racing to relay the same facts save and announce each one once', async t => {
  const { path, connect } = journal(t), holder = connect(), relays = 4, facts = 25
  const relay = `
    import { DatabaseSync } from 'node:sqlite'
    import { appendFact } from ${JSON.stringify(new URL('./retained.ts', import.meta.url).href)}
    import { publish, subscribe } from ${JSON.stringify(new URL('./topics.ts', import.meta.url).href)}
    const db = new DatabaseSync(${JSON.stringify(path)}, { timeout: 20_000 }), fact = ${JSON.stringify(fact)}
    const stream = { bindings: new Set(), append: fact => appendFact(fact, db, 100) }, heard = [], results = []
    console.log()
    subscribe(stream, fact, fact => { heard.push(fact.eventId) })
    for (let id = 1; id <= ${facts}; id++) results.push(publish(stream, { ...fact, eventId: String(id), retain: true }))
    db.close()
    console.log(JSON.stringify({ heard, results }))`
  // Hold the write lock until every relay is running, so they queue for it.
  publisher(holder).send({ topic: 'review.ready' })
  // A relay that checks the lock can briefly block this commit, so wait for it.
  holder.exec('PRAGMA busy_timeout = 20000')
  holder.exec('BEGIN IMMEDIATE')
  const running = Array.from({ length: relays }, () =>
    promisify(execFile)(process.execPath, ['--input-type=module', '-e', relay]))
  const finished = Promise.all(running)
  await Promise.race([finished, Promise.all(running.map(({ child }) => once(child.stdout!, 'data')))])
  await sleep(100)
  holder.exec('COMMIT')
  const outputs = await finished
  const runs = outputs.map(({ stdout }) => JSON.parse(stdout) as
    { heard: string[], results: { sequence: number, streamGeneration: string }[] })

  const ids = Array.from({ length: facts }, (_, index) => index + 1)
  assert.deepEqual(runs.flatMap(run => run.heard).map(Number).sort((a, b) => a - b), ids)
  // Every relay walks the IDs in order, so event N is always the Nth saved.
  for (const run of runs) assert.deepEqual(run.results.map(result => result.sequence), ids)
  assert.equal(new Set(runs.flatMap(run => run.results.map(result => result.streamGeneration))).size, 1)
})

test('an unusable window or identity is refused before anything is saved', t => {
  const db = journal(t).connect()
  for (const keep of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => appendFact(fact, db, keep), { message: 'invalid keep' })
  }
  // SQLite would store both of these broken IDs as the same text.
  for (const eventId of ['7\ud800', '7\ud801', ' ', 7 as unknown as string]) {
    assert.throws(() => appendFact({ ...fact, eventId }, db, 1), { message: 'invalid eventId' })
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.n, 0)
})

// Every history of three publishes over two origins, two event IDs, two
// payloads and a commit that works or fails, with a window of one or two facts. The expected
// answer comes from the list of facts saved so far, never from the journal.
const steps = ['A', 'B'].flatMap(origin => ['7', '8'].flatMap(eventId => ['X', 'Y'].flatMap(digest =>
  ['saved', 'COMMIT'].map(fault => ({ origin, eventId, digest, fault })))))

function checkHistories(append: typeof appendFact) {
  let histories = 0
  for (const keep of [1, 2]) for (const a of steps) for (const b of steps) for (const c of steps) {
    const real = new DatabaseSync(':memory:'), kept: typeof steps = [], heard: string[] = []
    let fault = ''
    const fail = (sql: string) => { if (sql.startsWith(fault)) throw new Error('lost') }
    // The real database, except that one statement can fail before it runs.
    const db = {
      get isTransaction() { return real.isTransaction },
      exec(sql: string) { fail(sql); real.exec(sql) },
      prepare(sql: string) { fail(sql); return real.prepare(sql) },
    } as unknown as DatabaseSync
    const stream: Stream = { bindings: new Set(), append: fact => append(fact, db, keep) }
    for (const origin of ['A', 'B']) {
      subscribe(stream, { ...fact, origin }, ({ origin, eventId, digest }) => { heard.push(origin + eventId + digest) })
    }
    for (const step of [a, b, c]) {
      const mine = kept.filter(({ origin }) => origin === step.origin)
      const at = mine.findLastIndex(({ eventId }, index) => eventId === step.eventId && index >= mine.length - keep)
      let expected: unknown = 'lost', actual: unknown
      if (at >= 0) expected = mine[at].digest === step.digest ? [at + 1, true] : 'conflict'
      else if (step.fault === 'saved') { expected = [mine.length + 1, false]; kept.push(step) }
      fault = step.fault
      const { origin, eventId, digest } = step
      try {
        const result = publish(stream, { ...fact, origin, eventId, digest, retain })
        actual = typeof result === 'string' ? result : [result.sequence, result.duplicate]
      } catch (error) { actual = (error as Error).message }
      assert.deepEqual(actual, expected, JSON.stringify({ keep, history: [a, b, c], step }))
      assert.deepEqual(heard, kept.map(({ origin, eventId, digest }) => origin + eventId + digest))
      assert.equal(real.isTransaction, false)
    }
    real.close()
    histories++
  }
  return histories
}

test('bounded: every short history of saves, repeats, changes and failures', () => {
  assert.equal(checkHistories(appendFact), 2 * 16 ** 3)
})

test('negative control: the same histories catch three wrong journals', () => {
  // One stream for both origins, a changed payload taken as a repeat, and a
  // save that reports success although it failed.
  const wrong: (typeof appendFact)[] = [
    (fact, db, keep) => appendFact({ ...fact, origin: 'A' }, db, keep),
    (fact, db, keep) => appendFact({ ...fact, digest: 'X' }, db, keep),
    (fact, db, keep) => {
      try { return appendFact(fact, db, keep) } catch { return { streamGeneration: 'g', sequence: 1, duplicate: false } }
    },
  ]
  for (const append of wrong) assert.throws(() => checkHistories(append), assert.AssertionError)
})

test('a guarded lookup can confirm the original reference but cannot resurrect an evicted publication', t => {
  const db = journal(t).connect()
  const lookup = { mode: 'lookup', current: () => true } as const
  const original = saved(appendFact(fact, db, 1))
  db.exec('PRAGMA query_only=ON')
  assert.deepEqual(appendFact(fact, db, 1, lookup), { ...original, duplicate: true })
  db.exec('PRAGMA query_only=OFF')
  const moved = { ...fact, ref: 'different' }
  assert.equal(appendFact(moved, db, 1, lookup), 'conflict')
  assert.equal(saved(appendFact(moved, db, 1)).duplicate, true)
  assert.equal(appendFact(fact, db, 1, { ...lookup, current: () => false }), 'unavailable')
  assert.equal(saved(appendFact({ ...fact, eventId: '8' }, db, 1)).sequence, 2)
  assert.equal(appendFact(fact, db, 1, lookup), 'unavailable')
  assert.equal(db.prepare('SELECT last FROM streams').get()?.last, 2)
  assert.equal(db.prepare('SELECT event FROM facts').get()?.event, '8')
})

test('a revoked commit restores the prior sequence and retention window', t => {
  const db = journal(t).connect()
  appendFact(fact, db, 1)
  const second = { ...fact, eventId: '8' }
  let checked = false
  const result = appendFact(second, db, 1, { mode: 'first', current() {
    checked = db.isTransaction && db.prepare('SELECT last FROM streams').get()?.last === 2
    return false
  } })
  assert.equal(result, 'unavailable')
  assert.equal(checked, true)
  assert.equal(db.isTransaction, false)
  assert.equal(saved(appendFact(fact, db, 1)).duplicate, true)
  assert.equal(saved(appendFact(second, db, 1)).sequence, 2)
})
