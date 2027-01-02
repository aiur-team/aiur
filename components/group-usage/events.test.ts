import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { applyMeasurement, assignAttempt, usage, type Measurement, type Receipt } from './events.ts'

const owner = { project: 'garden', provider: 'p1', run: 'r1', attempt: 'a1', account: 'P', unit: 'input tokens' }
const row = (stream: string | undefined, amount: number | null, more: Partial<Measurement> = {}): Measurement =>
  ({ ...owner, stream, kind: 'event', epoch: 1, event: 1, version: 1, amount, ...more })
const counter = (amount: number | null, more: Partial<Measurement> = {}) => row('c', amount, { kind: 'counter', ...more })
const permits = (project: string, action: string) => project === 'garden' && action === 'usage:read'

function memory(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return db
}
function save(db: DatabaseSync, ...rows: Measurement[]) {
  let receipt: ReturnType<typeof applyMeasurement> = 'invalid'
  for (const item of rows) {
    receipt = applyMeasurement(item, db)
    assert.ok(typeof receipt === 'object', String(receipt))
  }
  return receipt as Receipt
}
const read = (db: DatabaseSync, snapshot: string, more: Partial<typeof owner> = {}) => usage.attempt({ ...owner, ...more, snapshot }, { db, permits })
/** The amount, or the reason why there is none. */
function shown(db: DatabaseSync, snapshot: string, more: Partial<typeof owner> = {}) {
  const result = read(db, snapshot, more)
  return typeof result === 'string' ? result : result.complete ? result.actual : result.gaps
}
function total(t: TestContext, rows: Measurement[], more: Partial<typeof owner> = {}) {
  const db = memory(t)
  return shown(db, save(db, ...rows).snapshot, more)
}

for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
  test(`receipts survive replay with SQLite returnArrays=${returnArrays}, readBigInts=${readBigInts}`, t => {
    const db = new DatabaseSync(':memory:', { returnArrays, readBigInts })
    t.after(() => db.close())
    const hostRead = () => db.prepare('SELECT 1 AS n').get()
    const before = hostRead()
    const first = save(db, row('s1', 7)), second = save(db, row('s2', 11))
    const mirror = save(db, row('s1', 7)), corrected = save(db, row('s1', 9, { version: 2 }))
    assert.deepEqual(mirror, { ...first, duplicate: true })
    assert.equal(new Set([first.snapshot, second.snapshot, corrected.snapshot]).size, 3)
    assert.equal(db.prepare('SELECT id FROM usage_ledger').all().length, 1)
    assert.equal(db.prepare('SELECT position FROM measurements').all().length, 3)
    const totals = [first, second, mirror, corrected].map(({ usageRef, snapshot }) => {
      assert.ok(usageRef)
      const result = usage.attempt({ usageRef }, { db, permits })
      assert.ok(typeof result === 'object' && result.complete)
      assert.equal(result.snapshot, snapshot)
      return result.actual
    })
    assert.deepEqual(totals, ['7', '18', '7', '20'])
    assert.deepEqual(hostRead(), before)
  })
}

test('a counter corrected from 120000 to 130000 and mirrored gives 130000, and a new epoch adds ten', t => {
  const db = memory(t), corrected = counter(130_000, { version: 2 })
  const first = save(db, counter(120_000)), second = save(db, corrected), mirror = save(db, corrected)
  assert.deepEqual(mirror, { ...second, duplicate: true })
  assert.equal(shown(db, mirror.snapshot), '130000')
  const last = save(db, counter(10, { epoch: 2 }))
  assert.equal(shown(db, last.snapshot), '130010')
  // Each receipt keeps its own snapshot.
  assert.deepEqual([first, second].map(({ snapshot }) => shown(db, snapshot)), ['120000', '130000'])
  assert.ok(first.usageRef)
  assert.deepEqual(usage.attempt({ usageRef: first.usageRef }, { db, permits }),
    { ...owner, snapshot: first.snapshot, usageRef: first.usageRef, actual: '120000', complete: true })
})

test('two sessions with the same event number stay apart, and a replay after a restart changes nothing', t => {
  const dir = mkdtempSync(join(tmpdir(), 'usage-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'usage.db'), seven = row('s1', 7)
  const open = <T>(work: (db: DatabaseSync) => T) => { const db = new DatabaseSync(path); try { return work(db) } finally { db.close() } }
  const { snapshot } = open(db => save(db, seven, row('s2', 11)))
  // A second host sends the first session again. Its own name is no part of the record.
  const again = open(db => save(db, { ...seven, host: 'm2', displayName: 'Reviewer' } as Measurement))
  assert.equal(again.duplicate, true)
  open(db => {
    assert.equal(shown(db, snapshot), '18')
    assert.equal(db.prepare('SELECT count(*) AS n FROM measurements').get()!.n, 2)
    assert.equal(shown(db, save(db, row('s1', 9, { version: 2 }), seven, row('s2', 11)).snapshot), '18')
    assert.equal(shown(db, save(db, row('s3', 0)).snapshot), '20')
  })
  // Another account or provider can use the same numbers too.
  assert.equal(total(t, [seven, row('s1', 5, { account: 'Q' }), row('s1', 6, { provider: 'p2' })]), '7')
})

test('a late correction changes the growth around it, also between two attempts', t => {
  const db = memory(t), late = counter(55, { version: 2 }), next = { run: 'r1', attempt: 'a2' }
  const before = save(db, counter(40), counter(100, { event: 2, ...next })), after = save(db, late, late, late)
  assert.deepEqual([shown(db, before.snapshot), shown(db, before.snapshot, next)], ['40', '60'])
  assert.deepEqual([shown(db, after.snapshot), shown(db, after.snapshot, next)], ['55', '45'])
  // The same attempt name in another run is another attempt.
  assert.equal(shown(db, after.snapshot, { run: 'r2' }), 'unavailable')
  // A correction can also move the use to the attempt that really made it.
  const moved = save(db, row('s1', 7), row('s1', 7, { version: 2, attempt: 'a3' }))
  assert.deepEqual([shown(db, moved.snapshot), shown(db, moved.snapshot, { attempt: 'a3' })], ['55', '7'])
  assert.equal(total(t, [row('s1', 7), row('s1', 7, { version: 2, attempt: 'a3' })]), 'unavailable')
})

test('a snapshot without the first reading gives no number, and the late reading gives both attempts theirs', t => {
  const db = memory(t), second = { attempt: 'a2' }
  const early = save(db, counter(100, { event: 2, ...second }))
  assert.deepEqual(shown(db, early.snapshot, second), ['missing reading'])
  const { snapshot } = save(db, counter(40))
  assert.deepEqual([shown(db, snapshot), shown(db, snapshot, second)], ['40', '60'])
  // The old snapshot never becomes complete, so nobody can have used a wrong number from it.
  assert.deepEqual(shown(db, early.snapshot, second), ['missing reading'])
})

test('one turn with two tool calls counts once, and a child with its own stream is added', t => {
  const turn = row('s1', 500, { event: 4 })
  assert.equal(total(t, [turn, turn, row('s1/child', 30)]), '530')
  // The turn has no cache number. The input is still known.
  const rows = [turn, row('s1', null, { event: 4, unit: 'cached tokens' })]
  assert.equal(total(t, rows), '500')
  assert.deepEqual(total(t, rows, { unit: 'cached tokens' }), ['unknown amount'])
  assert.equal(total(t, rows, { unit: 'output tokens' }), 'unavailable')
  assert.equal(total(t, [...rows, row('s1', 0, { event: 4, version: 2, unit: 'cached tokens' })], { unit: 'cached tokens' }), '0')
})

test('a gap gives no number and names what is missing', t => {
  const seven = row('s1', 7), other = { attempt: 'a2' }
  const cases: [string[], Measurement[]][] = [
    [['unnamed stream'], [seven, row(undefined, 11)]],
    [['unknown account'], [seven, row('s2', 11, { account: undefined })]],
    [['contradiction'], [seven, row('s1', 8)]],
    [['contradiction'], [seven, row('s1', 7, other)]],
    [['two kinds'], [seven, row('s1', 7, { kind: 'counter' })]],
    [['missing epoch'], [counter(10, { epoch: 2 })]],
    [['counter dropped'], [counter(130), counter(40, { event: 2 })]],
    [['missing reading'], [counter(40), counter(100, { event: 3, ...other })]],
    [['missing reading'], [counter(100, { event: 2 }), counter(130, { event: 3, ...other })]],
    // The missing first reading can belong to an attempt that nobody has seen yet.
    [['missing reading'], [counter(100, { event: 2 })]],
    [['missing reading'], [counter(130), counter(10, { epoch: 2, event: 2 })]],
  ]
  for (const [gaps, rows] of cases) for (const list of [rows, rows.toReversed()]) assert.deepEqual(total(t, list), gaps, JSON.stringify(list))
  // More evidence closes a gap. An equal reading is no drop.
  assert.equal(total(t, [seven, row('s1', 8), row('s1', 9, { version: 2 })]), '9')
  assert.equal(total(t, [counter(40), counter(100, { event: 3, ...other }), counter(70, { event: 2 })]), '70')
  assert.equal(total(t, [counter(130), counter(130, { event: 2 })]), '130')
  // A problem in another attempt's events is not this attempt's problem.
  assert.equal(total(t, [seven, row('s1', 1, { event: 2, ...other }), row('s1', 2, { event: 2, ...other })]), '7')
  assert.equal(total(t, [seven, row(undefined, 11, other)]), '7')
})

test('every part of the identity separates a record, and other work or a later gap changes nothing', t => {
  const db = memory(t), base = row('s1', 7)
  const others: Partial<Measurement>[] = [{ project: 'yard' }, { provider: 'p2' }, { run: 'r2' }, { attempt: 'a2' }, { account: 'Q' }, { account: undefined }, { unit: 'output tokens' },
    { stream: 's2' }, { stream: undefined }, { kind: 'counter' }, { epoch: 2 }, { event: 2 }, { version: 2 }, { amount: 8 }, { amount: null }]
  save(db, base)
  for (const more of others) for (const duplicate of [false, true]) assert.equal(save(db, { ...base, ...more }).duplicate, duplicate, JSON.stringify(more))
  assert.equal(db.prepare('SELECT count(*) AS n FROM measurements').get()!.n, others.length + 1)

  // The same attempt name elsewhere has a gap. A later gap of this attempt is not in the old snapshot.
  const clean = memory(t), gap = row(undefined, 1)
  const { snapshot } = save(clean, { ...gap, project: 'yard' }, { ...gap, run: 'r2' }, { ...gap, provider: 'p2' }, { ...gap, unit: 'output tokens' }, { ...gap, account: 'Q' }, base)
  const later = save(clean, gap)
  assert.deepEqual([shown(clean, snapshot), shown(clean, later.snapshot)], ['7', ['unnamed stream']])
})

test('no access, another project, a foreign snapshot and an outage give no number', t => {
  const db = memory(t), { snapshot, usageRef } = save(db, row('s1', 7))
  // Nothing is read before the permission check. A failed read would give another answer.
  assert.equal(usage.attempt({ ...owner, snapshot }, { db: { prepare: () => assert.fail('read') } as unknown as DatabaseSync, permits: () => false }), 'forbidden')
  assert.equal(read(db, snapshot, { project: 'yard' }), 'forbidden')
  assert.equal(usage.attempt({ ...owner, project: 'yard', snapshot }, { db, permits: () => true }), 'unavailable')
  for (const more of [{ provider: 'p2' }, { account: 'Q' }, { attempt: 'a9' }, { unit: 'output tokens' }]) assert.equal(read(db, snapshot, more), 'unavailable')
  // A second ledger has the same position, but it is not the same snapshot.
  const second = memory(t)
  assert.notEqual(save(second, row('s1', 9)).snapshot, snapshot)
  assert.equal(shown(second, snapshot), 'unavailable')
  for (const wrong of [snapshot.replace(/1$/, '2'), snapshot.replace(/1$/, '0'), snapshot + '.0', snapshot.replace(/1$/, '01'), '1'])
    assert.equal(shown(db, wrong), 'unavailable', wrong)
  for (const wrong of ['r1/a1', '{}', '["garden"]', JSON.stringify([...JSON.parse(usageRef!), 'more'])])
    assert.equal(usage.attempt({ usageRef: wrong }, { db, permits: () => true }), 'unavailable')
  const closed = new DatabaseSync(':memory:')
  closed.close()
  for (const broken of [closed, new DatabaseSync(':memory:')]) assert.equal(shown(broken, snapshot), 'unavailable')
})

const now = (db: DatabaseSync, more: Partial<typeof owner> = {}) => usage.currentAttempt({ ...owner, ...more }, { db, permits })

test('the current read sees a correction of an earlier attempt, also inside the write transaction of the caller', t => {
  const dir = mkdtempSync(join(tmpdir(), 'usage-')), path = join(dir, 'usage.db'), open: DatabaseSync[] = [], second = { attempt: 'a2' }
  t.after(() => { for (const db of open) db.close(); rmSync(dir, { recursive: true, force: true }) })
  const connect = () => { const db = new DatabaseSync(path, { timeout: 0 }); open.push(db); return db }
  const host = connect(), meter = connect()
  host.exec('CREATE TABLE decisions (actual TEXT) STRICT')
  const own = save(meter, counter(2), counter(5, { event: 2, ...second }))
  assert.deepEqual(now(host, second), usage.attempt({ usageRef: own.usageRef! }, { db: host, permits }))
  assert.equal(shown(host, own.snapshot, second), '3')
  // The first attempt used one unit less than reported. The second attempt gets no row of its own.
  const corrected = save(meter, counter(1, { version: 2 }))

  host.exec('BEGIN IMMEDIATE')
  const inside = now(host, second)
  assert.ok(typeof inside === 'object' && inside.complete)
  assert.deepEqual([inside.actual, inside.snapshot], ['4', corrected.snapshot])
  // The last row of the attempt itself is its old receipt, and that misses the correction.
  assert.equal(host.prepare("SELECT max(position) AS last FROM measurements WHERE attempt='a2'").get()!.last, 2)
  assert.equal(shown(host, own.snapshot, second), '3')
  // The transaction is still the caller's. Nothing can be saved before its decision, and it can undo that.
  assert.equal(applyMeasurement(counter(9, { event: 3 }), meter), 'unavailable')
  host.prepare('INSERT INTO decisions VALUES (?)').run(inside.actual)
  assert.equal(host.isTransaction, true)
  host.exec('ROLLBACK')
  assert.equal(host.prepare('SELECT count(*) AS n FROM decisions').get()!.n, 0)

  for (const db of open.splice(0)) db.close()
  const later = connect()
  assert.deepEqual([now(later, second), usage.attempt({ usageRef: inside.usageRef }, { db: later, permits })], [inside, inside])
})

test('a repeat leaves the current reference alone, and any other row moves it without changing the amount', t => {
  const db = memory(t), seven = row('s1', 7)
  const first = save(db, seven)
  // Like a ledger from before the assignments.
  db.exec('DROP TABLE assignments')
  const before = now(db)
  assert.deepEqual(before, { ...owner, snapshot: first.snapshot, usageRef: first.usageRef, actual: '7', complete: true })
  save(db, seven, seven)
  assert.deepEqual(now(db), before)
  const other = { project: 'garden', provider: 'p1', run: 'r1', attempt: 'a9', ticket: 'T', model: null, version: 1 }
  for (const add of [() => assignAttempt(other, db), () => save(db, row('s9', 1, { attempt: 'a9' }))]) {
    const old = now(db), saved = add(), moved = now(db)
    assert.ok(typeof saved === 'object' && typeof old === 'object' && old.complete && typeof moved === 'object' && moved.complete)
    assert.deepEqual([moved.actual, moved.snapshot], ['7', saved.snapshot])
    assert.notEqual(moved.usageRef, old.usageRef)
    assert.deepEqual(usage.attempt({ usageRef: old.usageRef }, { db, permits }), old)
  }
})

test('the current read has the gaps and refusals of a read at a snapshot', t => {
  const db = memory(t), { snapshot } = save(db, row('s1', 7))
  for (const more of [{ provider: 'p2' }, { account: 'Q' }, { attempt: 'a9' }, { unit: 'output tokens' }, { run: ' ' }]) assert.equal(now(db, more), 'unavailable')
  assert.equal(now(db, { project: 'yard' }), 'forbidden')
  assert.equal(usage.currentAttempt(owner, { db: { prepare: () => assert.fail('read') } as unknown as DatabaseSync, permits: () => false }), 'forbidden')
  save(db, row(undefined, 1))
  assert.deepEqual([now(db), shown(db, snapshot)], [{ complete: false, gaps: ['unnamed stream'] }, '7'])
  const closed = new DatabaseSync(':memory:')
  closed.close()
  for (const broken of [closed, memory(t)]) assert.equal(now(broken), 'unavailable')
  // A host can keep its grant in a private field.
  class Reader {
    #project = 'garden'
    db = memory(t)
    permits(project: string) { return project === this.#project }
  }
  const reader = new Reader(), saved = save(reader.db, row('s1', 7))
  for (const result of [usage.currentAttempt(owner, reader), usage.attempt({ ...owner, snapshot: saved.snapshot }, reader)]) assert.ok(typeof result === 'object' && result.complete)
})

test('a record without a usable identity is refused and not stored', t => {
  const db = memory(t)
  const wrong: object[] = [{ project: '' }, { provider: ' ' }, { run: undefined }, { attempt: '\uD800' }, { unit: 5 }, { account: '' }, { stream: '' }, { kind: 'total' },
    { epoch: 0 }, { event: 1.5 }, { version: 0 }, { amount: -1 }, { amount: 0.5 }, { amount: NaN }, { amount: undefined }, { amount: 2 ** 53 }]
  for (const more of wrong) assert.equal(applyMeasurement({ ...row('s1', 7), ...more } as Measurement, db), 'invalid', JSON.stringify(more))
  assert.deepEqual(db.prepare('SELECT name FROM sqlite_schema').all(), [])
  // The sum can be larger than a safe number.
  const most = Number.MAX_SAFE_INTEGER
  assert.equal(shown(db, save(db, row('s1', most), row('s2', most)).snapshot), String(2n * BigInt(most)))
  assert.equal(save(db, row('s1', 1, { account: undefined })).usageRef, null)
})

test('a failed append gives no receipt, and the same record can be sent again', t => {
  const dir = mkdtempSync(join(tmpdir(), 'usage-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const db = new DatabaseSync(join(dir, 'usage.db')), second = new DatabaseSync(join(dir, 'usage.db'), { timeout: 0 })
  t.after(() => { db.close(); second.close() })
  const { snapshot } = save(db, row('s1', 7)), count = () => db.prepare('SELECT count(*) AS n FROM measurements').get()!.n
  // Another host is writing.
  db.exec('BEGIN IMMEDIATE')
  assert.equal(applyMeasurement(row('s2', 11), second), 'unavailable')
  assert.equal(applyMeasurement(row('s2', 11), db), 'unavailable')
  db.exec('ROLLBACK')
  // The storage fails in the middle of the write.
  db.exec("CREATE TRIGGER full BEFORE INSERT ON measurements BEGIN SELECT RAISE(ABORT, 'disk full'); END")
  assert.throws(() => applyMeasurement(row('s2', 11), db), /disk full/)
  assert.deepEqual([db.isTransaction, count(), shown(db, snapshot)], [false, 1, '7'])
  // A repeated record needs no new row, so it still gets its first receipt.
  assert.equal(save(db, row('s1', 7)).snapshot, snapshot)
  db.exec('DROP TRIGGER full')
  assert.equal(shown(db, save(second, row('s2', 11)).snapshot), '18')
})

test('four processes that send the same records store each one once', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'usage-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'usage.db')
  const code = `import { DatabaseSync } from 'node:sqlite'
    import { applyMeasurement } from ${JSON.stringify(new URL('./events.ts', import.meta.url).href)}
    const db = new DatabaseSync(${JSON.stringify(path)}, { timeout: 5000 })
    for (let event = 1; event <= 25; event++) {
      const receipt = applyMeasurement({ ...${JSON.stringify(row('s1', 2))}, event }, db)
      if (typeof receipt !== 'object') throw Error(receipt)
    }`
  await Promise.all([1, 2, 3, 4].map(() => promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], { timeout: 30_000 })))
  const db = new DatabaseSync(path)
  t.after(() => db.close())
  assert.equal(db.prepare('SELECT count(*) AS n FROM measurements').get()!.n, 25)
  // Each process sends event 25 last, so its first receipt covers all of them.
  assert.equal(shown(db, save(db, row('s1', 2, { event: 25 })).snapshot), '50')
})

// Deliveries of the BO-22 model. The names say what happened, and only the oracle reads them.
const deliveries: readonly [name: string, item: Measurement][] = [
  ['s1', row('s1', 7)], ['s1 other', row('s1', 8)], ['s1 corrected', row('s1', 9, { version: 2 })], ['s1 as counter', row('s1', 7, { kind: 'counter' })],
  ['s2', row('s2', 11)], ['account Q', row('s1', 5, { account: 'Q' })], ['provider 2', row('s1', 6, { provider: 'p2' })],
  ['unnamed', row(undefined, 3)], ['no account', row('s1', 4, { account: undefined })],
  ['c', counter(120)], ['c corrected', counter(130, { version: 2 })], ['c lower', counter(125, { event: 2 })], ['c epoch 2', counter(10, { epoch: 2 })],
]
type Apply = typeof applyMeasurement
/** Every order of up to three deliveries, with repeats. Returns the faults and the number of orders. */
function everyOrder(db: DatabaseSync, apply: Apply = applyMeasurement) {
  const faults = new Set<string>()
  let orders = 0, complete = 0
  const visit = (names: string[]) => {
    if (names.length) {
      orders++
      db.exec('DROP TABLE IF EXISTS measurements; DROP TABLE IF EXISTS usage_ledger')
      const receipts = names.map(name => apply(deliveries.find(([other]) => other === name)![1], db) as Receipt)
      const had = (name: string) => names.includes(name), last = receipts.toSorted((a, b) => Number(a.snapshot.split('/')[1]) - Number(b.snapshot.split('/')[1])).at(-1)!
      if (new Set(receipts.map(({ snapshot }) => snapshot)).size !== new Set(names).size) faults.add('a repeat got its own place')

      const contradiction = had('s1') && had('s1 other') && !had('s1 corrected'), events = ['s1', 's1 other', 's1 corrected'].some(had)
      const reading = had('c corrected') ? 130 : had('c') ? 120 : 0
      const unsure = contradiction || (events && had('s1 as counter')) || had('unnamed') || had('no account') ||
        // Reading 2 without reading 1, and an epoch 2 without an epoch 1.
        (had('c lower') && (!reading || reading > 125)) || (had('c epoch 2') && !reading)
      const used = (had('s1 corrected') ? 9 : had('s1 other') ? 8 : had('s1') || had('s1 as counter') ? 7 : 0) + (had('s2') ? 11 : 0) +
        Math.max(reading, had('c lower') ? 125 : 0) + (had('c epoch 2') ? 10 : 0)
      const nothing = names.every(name => ['account Q', 'provider 2'].includes(name))
      const result = shown(db, last.snapshot)
      if (nothing ? result !== 'unavailable' : unsure !== Array.isArray(result)) faults.add(unsure ? 'false completeness' : 'doubt without reason')
      else if (!nothing && !unsure) { complete++; if (result !== String(used)) faults.add('wrong total') }
    }
    if (names.length < 3) for (const [name] of deliveries) visit([...names, name])
  }
  visit([])
  return { faults: [...faults].sort(), orders, complete }
}

test('bounded: every order of up to three deliveries gives the real total or no number', t => {
  const { faults, orders, complete } = everyOrder(memory(t))
  assert.deepEqual([faults, orders], [[], 13 + 13 ** 2 + 13 ** 3])
  // Many of them end with an exact number, so the check is not empty.
  assert.ok(complete > 500, String(complete))
})

test('negative control: the same orders catch a sum of every delivery and a mirror without its stream', t => {
  // The direct path: add each delivery as it comes. It is right only when nothing is repeated or corrected.
  let next = 0
  const direct: Apply = (item, db) => applyMeasurement({ ...item, kind: 'event', event: ++next, version: 1 }, db)
  assert.deepEqual(everyOrder(memory(t), direct).faults, ['a repeat got its own place', 'false completeness', 'wrong total'])
  const merged: Apply = (item, db) => applyMeasurement({ ...item, stream: item.stream && 'P' }, db)
  assert.ok(everyOrder(memory(t), merged).faults.includes('doubt without reason'))
})

test('bounded: two attempts share a counter, and every token goes to the attempt that used it', t => {
  const db = memory(t), amounts = [0, 2, 5]
  let checked = 0, split = 0
  const readings = [undefined, ...['a1', 'a2'].flatMap(attempt => amounts.map(amount => ({ attempt, amount })))]
  for (const one of readings) for (const two of readings) for (const three of readings) {
    const rows = [one, two, three].flatMap((reading, i) => reading ? [counter(reading.amount, { event: i + 1, attempt: reading.attempt })] : [])
    if (!rows.length) continue
    db.exec('DROP TABLE IF EXISTS measurements; DROP TABLE IF EXISTS usage_ledger')
    // The late reading arrives first.
    const { snapshot } = save(db, ...rows.toReversed())
    const dropped = rows.some((item, i) => rows.slice(0, i).some(old => old.amount! > item.amount!))
    const both = new Set(rows.map(({ attempt }) => attempt)).size === 2, hole = rows.some((item, i) => item.event !== i + 1)
    for (const attempt of ['a1', 'a2']) {
      const result = shown(db, snapshot, { attempt })
      if (!rows.some(item => item.attempt === attempt)) assert.equal(result, 'unavailable')
      else if (dropped || hole) assert.deepEqual(result, [...dropped ? ['counter dropped'] : [], ...hole ? ['missing reading'] : []])
      else {
        // Token by token: it belongs to the first reading that contains it.
        let used = 0
        for (let token = 1; token <= 5; token++) if (rows.find(item => item.amount! >= token)?.attempt === attempt) used++
        assert.equal(result, String(used), JSON.stringify(rows))
        if (both) split++
      }
      checked++
    }
  }
  assert.deepEqual([checked, split > 40], [2 * (7 ** 3 - 1), true])
})

test('a Runner replay can create or repeat the original assignment but cannot correct it or add a conflicting row', t => {
  const db = memory(t)
  const one = { ...owner, ticket: 'T/g1', model: null, version: 1 }
  const other = { ...one, ticket: 'T/g2' }
  const saved = assignAttempt(one, db, 'initial')
  assert.ok(typeof saved === 'object' && !saved.duplicate)
  assert.equal(assignAttempt(other, db, 'initial'), 'invalid')
  assert.equal(assignAttempt({ ...one, version: 2 }, db, 'initial'), 'invalid')
  assert.deepEqual(assignAttempt(one, db, 'initial'), { ...saved, duplicate: true })
  const corrected = assignAttempt({ ...other, version: 2 }, db)
  assert.ok(typeof corrected === 'object' && !corrected.duplicate)
  assert.equal(assignAttempt(one, db, 'initial'), 'invalid')
  assert.equal(db.prepare('SELECT count(*) AS n FROM assignments').get()?.n, 2)
  assert.equal(db.isTransaction, false)
})
