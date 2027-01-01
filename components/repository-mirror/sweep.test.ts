import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import type { Observation } from './observe.ts'
import { checkpointSweep, record, type Page, type Ports } from './sweep.ts'

const target = { repoId: '1', scope: 'acme', visibility: 'private' }
const at = (minute: number) => `2026-06-24T12:${String(minute).padStart(2, '0')}:00Z`
const comment = (id: number, minute: number, change: Partial<Observation> = {}): Observation => ({ ...target,
  kind: 'comment', objectId: String(id), version: at(minute), normalizedHash: id + '@' + minute, source: 'sweep', ...change })
const hook = (id: number, minute: number, change = {}) => comment(id, minute, { source: 'hook', ...change })
const page = (items: Page['items'], next: string | null, until = 'c2'): Page => ({ items, next, until })

function store(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'sweep-')), open: DatabaseSync[] = []
  t.after(() => {
    for (const db of open) if (db.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return (settings = {}) => { const db = new DatabaseSync(join(dir, 'mirror.db'), settings); open.push(db); return db }
}

// Simulated GitHub and consumer. Each read gets the next scripted reply.
function peers(replies: (Page | 'deferred' | Error)[], fresh: (item: Observation) => Observation | 'deferred' = item => item) {
  const asked: unknown[] = [], heard: string[] = [], ids: string[] = [], reread: string[] = []
  const ports: Ports = {
    async read(request) {
      asked.push([request.since, request.page])
      const reply = replies.shift()
      if (reply === undefined || reply instanceof Error) throw reply ?? new Error('unexpected read')
      return reply
    },
    async reread(item) { reread.push(item.objectId); return fresh(item) },
    async deliver(eventId, change) {
      ids.push(eventId)
      heard.push(change.objectId + (change.deleted ? ' deleted' : '@' + change.version.slice(14, 16)))
      return true
    },
  }
  return { ports, asked, heard, ids, reread }
}

// Finish one window, so later sweeps start from cursor c1.
async function begin(db: DatabaseSync, items: Observation[] = []) {
  const result = await checkpointSweep(target, db, peers([page(items, null, 'c1')]).ports, 5)
  assert.deepEqual(result, { state: 'complete', cursor: 'c1', undelivered: 0 })
}

for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
  test(`resume a saved page and its unacknowledged change with returnArrays=${returnArrays}, readBigInts=${readBigInts}`, async t => {
    const db = new DatabaseSync(':memory:', { returnArrays, readBigInts })
    t.after(() => db.close())
    const sample = () => db.prepare('SELECT 1 AS n').get()
    const before = sample()
    await begin(db)
    const first = peers([page([comment(32, 5)], 'p2')])
    first.ports.deliver = async id => { first.ids.push(id); return false }
    assert.deepEqual(await checkpointSweep(target, db, first.ports, 1),
      { state: 'incomplete', cursor: 'c1', undelivered: 1 })

    const next = peers([page([comment(32, 5)], null, 'c9')])
    assert.deepEqual(await checkpointSweep(target, db, next.ports, 1),
      { state: 'complete', cursor: 'c2', undelivered: 0 })
    assert.deepEqual(next.asked, [['c1', 'p2']])
    assert.deepEqual(next.heard, ['32@05'])
    assert.deepEqual(next.ids, first.ids)
    assert.deepEqual(sample(), before)
  })
}

test('feature: a timeout on page two after an unchanged page one keeps the old cursor', async t => {
  const connect = store(t), db = connect(), timeout = new Error('timeout')
  await begin(db)
  const first = peers([page('unchanged', 'p2'), timeout])
  // Webhook 33 arrives while the sweep is reading.
  const read = first.ports.read
  first.ports.read = async request => { if (request.page) record(db, hook(33, 9)); return read(request) }
  await assert.rejects(checkpointSweep(target, db, first.ports, 5), error => error === timeout)
  db.close()

  // After a restart, refused budget changes nothing except delivering what was saved.
  const later = connect(), refused = peers(['deferred'])
  assert.deepEqual(await checkpointSweep(target, later, refused.ports, 5), { state: 'deferred', cursor: 'c1', undelivered: 0 })
  assert.deepEqual([refused.asked, refused.heard], [[['c1', 'p2']], ['33@09']])

  // The next window starts where the first page was read, not where the last was.
  const resumed = peers([page([comment(32, 5), comment(33, 9)], null, 'c9')])
  assert.deepEqual(await checkpointSweep(target, later, resumed.ports, 5), { state: 'complete', cursor: 'c2', undelivered: 0 })
  assert.deepEqual([resumed.asked, resumed.heard], [[['c1', 'p2']], ['32@05']])
  const next = peers([page([], null, 'c10')])
  assert.deepEqual(await checkpointSweep(target, later, next.ports, 5), { state: 'complete', cursor: 'c10', undelivered: 0 })
  assert.deepEqual(next.asked, [['c2', null]])
})

test('an edit to comment 101 from a webhook and a resumed sweep is sent once', async t => {
  for (const hookFirst of [true, false]) {
    const connect = store(t), db = connect()
    await begin(db, [comment(101, 1)])
    await assert.rejects(checkpointSweep(target, db, peers([page('unchanged', 'p2'), new Error('timeout')]).ports, 5))
    db.close()
    const later = connect(), sweep = peers([page([comment(101, 6)], null)]), again = peers([page([], null)])
    if (hookFirst) assert.equal(record(later, hook(101, 6)), 'emit')
    await checkpointSweep(target, later, sweep.ports, 5)
    assert.equal(record(later, hook(101, 6)), 'duplicate')
    await checkpointSweep(target, later, again.ports, 5)
    assert.deepEqual([sweep.heard, again.heard], [['101@06'], []])
  }
})

const plain = { returnArrays: false, readBigInts: false }, custom = { returnArrays: true, readBigInts: true }
for (const late of [plain, custom]) for (const early of [plain, custom]) {
  const name = (settings: typeof plain) => settings === plain ? 'default' : 'array and BigInt'
  test(`a stalled reader’s late page cannot undo a deletion or move the cursor, ${name(late)} rows against ${name(early)} rows`, async t => {
    const connect = store(t), a = connect(late), b = connect(early)
    const samples = () => [a, b].map(db => db.prepare('SELECT 1 AS n').get())
    const before = samples()
    await begin(connect(), [comment(31, 1)])
    const stalled = Promise.withResolvers<Page>(), waiting = Promise.withResolvers<void>()
    const slow = peers([page([], 'p2', 'cA')]), read = slow.ports.read
    // Count the reads. A reader that lost its place could ask for page one again.
    slow.ports.read = request => {
      if (!slow.asked.length) return read(request)
      slow.asked.push([request.since, request.page])
      waiting.resolve()
      return stalled.promise
    }
    const first = checkpointSweep(target, a, slow.ports, 5)
    await waiting.promise

    record(b, hook(31, 4, { deleted: true }))
    const takeover = peers([page([comment(40, 5)], null)])
    assert.deepEqual(await checkpointSweep(target, b, takeover.ports, 5), { state: 'complete', cursor: 'cA', undelivered: 0 })
    assert.deepEqual(takeover.heard, ['31 deleted', '40@05'])

    // Even an edit newer than the deletion is dropped with the rest of the page.
    stalled.resolve(page([comment(31, 9), comment(41, 9)], null, 'cX'))
    assert.deepEqual(await first, { state: 'superseded', cursor: 'cA', undelivered: 0 })
    assert.deepEqual([slow.asked, slow.heard], [[['c1', null], ['c1', 'p2']], []])
    assert.equal(record(b, hook(31, 2)), 'older')
    const next = peers([page('unchanged', null, 'cB')])
    assert.deepEqual(await checkpointSweep(target, b, next.ports, 5), { state: 'complete', cursor: 'cB', undelivered: 0 })
    assert.deepEqual([next.asked, next.heard], [[['cA', null]], []])
    assert.deepEqual(samples(), before)
  })
}

test('a retired reader stops delivering and stops asking for fresh reads', async t => {
  const connect = store(t), a = connect(), b = connect(), text = (id: number, normalizedHash: string) => comment(id, 3, { normalizedHash })
  await begin(a, [text(50, 'old'), text(51, 'old')])
  record(a, hook(60, 1))
  record(a, hook(61, 2))
  const takeOver = (replies: Page[]) => checkpointSweep(target, b, peers(replies).ports, 1)
  const sender = peers([]), send = sender.ports.deliver
  sender.ports.deliver = async (...change) => { await takeOver([page([], null, 'c3')]); return send(...change) }
  assert.equal((await checkpointSweep(target, a, sender.ports, 5)).state, 'superseded')
  assert.deepEqual([sender.heard, sender.asked], [['60@01'], []])

  const asker = peers([page([text(50, 'new'), text(51, 'new')], null)]), reread = asker.ports.reread
  asker.ports.reread = async item => { await takeOver([page([], null, 'c4')]); return reread(item) }
  assert.deepEqual(await checkpointSweep(target, a, asker.ports, 5), { state: 'superseded', cursor: 'c3', undelivered: 0 })
  assert.deepEqual([asker.reread, asker.heard], [['50'], []])
  // The new reader has the same two disagreements to settle before it moves.
  assert.deepEqual(await checkpointSweep(target, b, peers([page('unchanged', null, 'c5')]).ports, 5), { state: 'complete', cursor: 'c5', undelivered: 0 })
})

test('wider visibility starts over and stays incomplete until every page is read', async t => {
  const db = store(t)(), wide = { ...target, visibility: 'internal' }
  await begin(db)
  const hidden = (id: number) => comment(id, 1, wide)
  // The old cursor and an unchanged page belong to the narrower view.
  await assert.rejects(checkpointSweep(wide, db, peers([page('unchanged', null)]).ports, 5), /unusable page/)
  const first = peers([page([hidden(7)], 'p2')])
  assert.deepEqual(await checkpointSweep(wide, db, first.ports, 1), { state: 'incomplete', cursor: null, undelivered: 0 })
  assert.deepEqual(first.asked, [[null, null]])

  // The narrower reader neither hears the hidden row nor may bring one in.
  const narrow = peers([page([], null)])
  assert.equal((await checkpointSweep(target, db, narrow.ports, 5)).state, 'complete')
  assert.deepEqual(narrow.heard, [])
  await assert.rejects(checkpointSweep(target, db, peers([page([hidden(8)], null)]).ports, 5), /unusable page/)
  const rest = peers([page([hidden(8)], null)])
  assert.deepEqual(await checkpointSweep(wide, db, rest.ports, 5), { state: 'complete', cursor: 'c2', undelivered: 0 })
  assert.deepEqual(rest.heard, ['8@01'])
})

test('a change saved before an interruption is sent later under its original key', async t => {
  const connect = store(t), db = connect()
  await begin(db)
  const lost = peers([page([comment(43, 3), comment(44, 4)], null)]), offered: string[] = []
  lost.ports.deliver = async eventId => { offered.push(eventId); throw new Error('consumer gone') }
  await assert.rejects(checkpointSweep(target, db, lost.ports, 5), /consumer gone/)
  db.close()

  const later = connect(), unsure = peers([page([], null, 'c3')])
  unsure.ports.deliver = async eventId => { offered.push(eventId); return false }
  assert.deepEqual(await checkpointSweep(target, later, unsure.ports, 5), { state: 'complete', cursor: 'c3', undelivered: 2 })
  const back = peers([page([], null, 'c4')])
  await checkpointSweep(target, later, back.ports, 5)
  assert.deepEqual(back.heard, ['43@03', '44@04'])
  // Only the first change was ever offered, so 44 never overtook it.
  assert.deepEqual([...new Set(offered)], [back.ids[0]])
})

test('a page that keeps failing does not hold back changes already saved', async t => {
  const db = store(t)(), sweep = peers([page([comment(1, 1)], 'p2'), new Error('timeout')])
  await assert.rejects(checkpointSweep(target, db, sweep.ports, 5), /timeout/)
  assert.deepEqual(sweep.heard, ['1@01'])
})

test('two readings that disagree are settled by one fresh read before moving on', async t => {
  const db = store(t)(), text = (normalizedHash: string) => comment(50, 3, { normalizedHash })
  await begin(db, [text('old')])
  // The budget runs out before the fresh read, so the page is not finished.
  const short = peers([page([text('new'), comment(51, 4)], null)])
  assert.deepEqual(await checkpointSweep(target, db, short.ports, 1), { state: 'incomplete', cursor: 'c1', undelivered: 0 })
  assert.deepEqual([short.heard, short.reread], [['51@04'], []])
  const denied = peers([page([text('new')], null)], () => 'deferred')
  assert.equal((await checkpointSweep(target, db, denied.ports, 5)).state, 'deferred')

  const funded = peers([page([text('new'), comment(51, 4)], null)])
  assert.deepEqual(await checkpointSweep(target, db, funded.ports, 2), { state: 'complete', cursor: 'c2', undelivered: 0 })
  assert.deepEqual([funded.heard, funded.reread], [['50@03'], ['50']])
  // It shares the version of the change already sent, so its key must differ.
  assert.match(funded.ids[0], /^[0-9a-f]{64}:1$/)
  assert.equal(record(db, text('new')), 'duplicate')

  // A webhook cannot settle a conflict. It waits for a sweep.
  assert.equal(record(db, hook(50, 3, { normalizedHash: 'third' })), 'refresh')
  assert.equal(record(db, text('new')), 'duplicate')
  for (const wrong of [{ objectId: '99' }, { kind: 'issue' as const }, { visibility: 'internal' }]) {
    const other = peers([page([text('third')], null)], item => ({ ...item, ...wrong }))
    await assert.rejects(checkpointSweep(target, db, other.ports, 5), /unusable reread/)
  }
})

test('a webhook that arrives during a fresh read is not undone by its answer', async t => {
  const db = store(t)(), text = (normalizedHash: string) => comment(50, 3, { normalizedHash })
  await begin(db, [text('old')])
  // The answer was made before the deletion, but its version looks newer.
  const deleted = peers([page([text('new')], null)], () => {
    record(db, hook(50, 5, { deleted: true }))
    return comment(50, 6, { normalizedHash: 'edit' })
  })
  assert.deepEqual(await checkpointSweep(target, db, deleted.ports, 5), { state: 'complete', cursor: 'c2', undelivered: 0 })
  assert.deepEqual([deleted.heard, deleted.reread], [['50 deleted'], ['50']])
  assert.equal(record(db, hook(50, 4)), 'older')
})

test('a webhook that disagrees during a fresh read asks for another one', async t => {
  const db = store(t)(), text = (normalizedHash: string) => comment(50, 3, { normalizedHash })
  await begin(db, [text('old')])
  const answers = ['before the webhook', 'after the webhook']
  const answer = () => {
    if (answers.length === 2) assert.equal(record(db, hook(50, 3, { normalizedHash: 'hooked' })), 'refresh')
    return text(answers.shift()!)
  }
  // With reads for one answer only, the window stays open and nothing is sent.
  const short = peers([page([text('new')], null)], answer)
  assert.deepEqual(await checkpointSweep(target, db, short.ports, 2), { state: 'incomplete', cursor: 'c1', undelivered: 0 })
  assert.deepEqual(short.heard, [])
  // Hearing the old content again answers nothing.
  assert.equal(record(db, hook(50, 3, { normalizedHash: 'old' })), 'duplicate')
  const later = peers([page('unchanged', null)], answer)
  assert.deepEqual(await checkpointSweep(target, db, later.ports, 5), { state: 'complete', cursor: 'c2', undelivered: 0 })
  assert.deepEqual([later.reread, later.heard], [['50'], ['50@03']])
  assert.equal(record(db, text('after the webhook')), 'duplicate')
})

test('an answer to an earlier question is not taken for a later one', async t => {
  const db = store(t)()
  await begin(db, [comment(50, 3)])
  const answers = ['too old', 'right']
  const twice = peers([page([comment(50, 3, { normalizedHash: 'new' })], null)], () => {
    // A newer edit ends the first question, then a second one opens about it.
    if (answers.length === 2) {
      assert.equal(record(db, hook(50, 4)), 'emit')
      assert.equal(record(db, hook(50, 4, { normalizedHash: 'other' })), 'refresh')
    }
    return comment(50, 4, { normalizedHash: answers.shift()! })
  })
  assert.equal((await checkpointSweep(target, db, twice.ports, 5)).state, 'complete')
  assert.deepEqual([twice.reread, answers], [['50', '50'], []])
  assert.equal(record(db, comment(50, 4, { normalizedHash: 'right' })), 'duplicate')
})

test('an answer that confirms what is known sends nothing, and other scopes are not held up', async t => {
  const db = store(t)(), wide = { ...target, visibility: 'internal' }
  await begin(db, [comment(50, 3)])
  record(db, comment(9, 1, wide))
  assert.equal(record(db, comment(9, 1, { ...wide, normalizedHash: 'other' })), 'refresh')
  const same = peers([page([comment(50, 3, { normalizedHash: 'new' })], null)], () => comment(50, 3))
  assert.deepEqual(await checkpointSweep(target, db, same.ports, 5), { state: 'complete', cursor: 'c2', undelivered: 0 })
  assert.deepEqual([same.reread, same.heard], [['50'], []])
})

test('an answer older than what is known settles nothing', async t => {
  const db = store(t)()
  await begin(db, [comment(50, 3)])
  const stale = peers([page([comment(50, 3, { normalizedHash: 'new' })], null)], () => comment(50, 2))
  assert.deepEqual(await checkpointSweep(target, db, stale.ports, 3), { state: 'incomplete', cursor: 'c1', undelivered: 0 })
  assert.deepEqual([stale.reread, stale.heard], [['50', '50'], []])
})

const pull = (head?: string, change: Partial<Observation> = {}) => comment(9, 3, { kind: 'pullRequest', draft: false, open: true, head, ...change })
// The consumer keeps each event with its head. It saves the change even when its reply is lost.
function heads(answer: (item: Observation) => Observation | 'deferred', lost = false) {
  const got: (string | undefined)[][] = [], sweep = peers([page([pull('H1')], null)], answer)
  sweep.ports.deliver = async (eventId, { head }) => {
    got.push([eventId.slice(64), head])
    if (lost) throw new Error('lost reply')
    return true
  }
  return { ...sweep, got }
}

test('a head first supplied by a sweep is confirmed and sent once, also after a restart and a lost reply', async t => {
  const connect = store(t), db = connect()
  assert.equal(record(db, pull(undefined, { source: 'hook' })), 'emit')
  const sparse = heads(item => item)
  await checkpointSweep(target, db, { ...sparse.ports, read: async () => page([pull()], null, 'c1') }, 1)
  assert.deepEqual([sparse.got, sparse.reread], [[['', undefined]], []])
  db.close()

  // Without a read for the head, the window stays open. The correction is saved before its reply is lost.
  const next = connect(), short = heads(item => item)
  assert.deepEqual(await checkpointSweep(target, next, short.ports, 1), { state: 'incomplete', cursor: 'c1', undelivered: 0 })
  const unsure = heads(item => item, true)
  await assert.rejects(checkpointSweep(target, next, unsure.ports, 2), /lost reply/)
  assert.deepEqual([short.got, unsure.got, unsure.reread], [[], [[':1', 'H1']], ['9']])
  next.close()

  const last = connect(), done = { state: 'complete', cursor: 'c2', undelivered: 0 }
  for (const expected of [[[':1', 'H1']], []]) {
    const replay = heads(() => assert.fail('the head is known'))
    assert.deepEqual(await checkpointSweep(target, last, replay.ports, 1), done)
    assert.deepEqual(replay.got, expected)
  }
  for (const input of [pull(), pull('H1', { source: 'hook' })]) assert.equal(record(last, input), 'duplicate')
  assert.equal(record(last, pull('H2')), 'refresh')
})

test('only the fresh answer about a missing head is sent', async t => {
  const cases: [string, () => Observation | 'deferred', string, (string | undefined)[][]][] = [
    ['another head', () => pull('H2'), 'complete', [[':1', 'H2']]],
    ['a later version', () => pull('H2', { version: at(4) }), 'complete', [['', 'H2']]],
    ['still no head', () => pull(), 'complete', []],
    ['an older version', () => pull('H1', { version: at(2) }), 'incomplete', []],
    ['no budget', () => 'deferred', 'deferred', []],
    ['a deletion', () => pull(undefined, { deleted: true }), 'complete', [['', undefined]]],
  ]
  for (const [name, answer, state, expected] of cases) {
    const db = store(t)()
    await begin(db, [pull()])
    const sweep = heads(answer)
    assert.equal((await checkpointSweep(target, db, sweep.ports, 2)).state, state, name)
    assert.deepEqual([sweep.got, sweep.reread], [expected, ['9']], name)
  }
  // A failed read sends nothing. The next sweep asks again and then sends the head.
  const db = store(t)()
  await begin(db, [pull()])
  const failed = heads(() => { throw new Error('offline') }), again = heads(item => item)
  await assert.rejects(checkpointSweep(target, db, failed.ports, 2), /offline/)
  assert.equal((await checkpointSweep(target, db, again.ports, 2)).state, 'complete')
  assert.deepEqual([failed.got, again.got], [[], [[':1', 'H1']]])
})

test('a failed setup releases the journal, and works once repaired', async t => {
  const db = store(t)()
  // The name of one table is already taken by an index.
  db.exec('CREATE TABLE other (id INTEGER); CREATE INDEX changes ON other (id)')
  await assert.rejects(checkpointSweep(target, db, peers([]).ports, 5), /changes/)
  assert.throws(() => record(db, hook(1, 1)), /changes/)
  assert.equal(db.isTransaction, false)
  db.exec('DROP INDEX changes')
  await begin(db, [comment(1, 1)])
})

test('reads stay inside the limit and an unusable page or request saves nothing', async t => {
  const db = store(t)()
  await begin(db)
  const long = peers([page([], 'p2'), page([], 'p3'), page([], 'p4')])
  assert.deepEqual(await checkpointSweep(target, db, long.ports, 2), { state: 'incomplete', cursor: 'c1', undelivered: 0 })
  assert.deepEqual(long.asked, [['c1', null], ['c1', 'p2']])

  const good = comment(60, 1)
  for (const bad of [page([good], 'p3'), page([good], ''), page([good], null, ''), page([good, comment(61, 1, { repoId: '2' })], null),
    page([good, comment(61, 1, { scope: 'other' })], null)]) {
    await assert.rejects(checkpointSweep(target, db, peers([bad]).ports, 5), /unusable page/)
  }
  await assert.rejects(checkpointSweep(target, db, peers([page([good, comment(61, 1, { objectId: ' ' })], null)]).ports, 5), /missingIdentity/)
  assert.equal(db.prepare('SELECT count(*) AS n FROM changes').get()?.n, 0)
  for (const reads of [0, 1.5, NaN]) await assert.rejects(checkpointSweep(target, db, long.ports, reads), /invalid reads/)
  for (const scope of [' ', 'acme\ud800']) await assert.rejects(checkpointSweep({ ...target, scope }, db, long.ports, 1), /missing scope/)
})

// Every order in which two readers start and get their replies while a webhook
// deletes comment 31. Each reader reads two pages, and either page can fail.
// A reply shows the source as it was when it was asked for.
async function checkRaces(sweep: typeof checkpointSweep) {
  const orders: string[] = []
  const extend = (order: string, a: number, b: number, d: number) => {
    if (!a && !b && !d) orders.push(order)
    if (a) extend(order + 'A', a - 1, b, d)
    if (b) extend(order + 'B', a, b - 1, d)
    if (d) extend(order + 'D', a, b, 0)
  }
  extend('', 3, 3, 1)
  let races = 0
  for (const order of orders) for (const failA of [0, 1, 2]) for (const failB of [0, 1, 2]) {
    const db = new DatabaseSync(':memory:'), label = JSON.stringify({ order, failA, failB })
    let deleted = false, time = 0
    const finished: string[] = [], sent = new Map<string, string>(), applied: string[] = []
    const reply = (number: string | null) => number === null
      ? page(deleted ? [] : [comment(31, 1)], 'p2', 'c' + time) : page([comment(32, 2)], null, 'c' + time)
    const deliver = async (eventId: string, change: Observation) => {
      // The consumer keeps the key, so a repeat is recognized.
      if (!sent.has(eventId)) applied.push(change.objectId + (change.deleted ? ' deleted' : ''))
      sent.set(eventId, change.objectId)
      return true
    }
    const readers = new Map([['A', failA], ['B', failB]].map(([name, fail]) => {
      let waiting: (() => void) | undefined, step = 0, started = '', from: string | null = null
      const ports: Ports = {
        read: request => new Promise((resolve, reject) => {
          const result = reply(request.page), failed = ++step === fail
          if (request.page === null) from = result.until
          waiting = () => failed ? reject(new Error('timeout')) : resolve(result)
        }),
        reread: async () => assert.fail('no conflict expected'), deliver,
      }
      return [name as string, () => {
        time++
        if (started) return waiting?.()
        started = 'yes'
        sweep(target, db, ports, 2).then(result => {
          if (result.state === 'complete') finished.push(from ?? 'resumed')
        }, error => { if (error.message !== 'timeout') finished.push(error.message) })
      }]
    }))
    let cursor: string | null = null
    for (const step of order) {
      if (step === 'D') { deleted = true; record(db, hook(31, 5, { deleted: true })) } else readers.get(step)!()
      await settle()
      const table = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='sweeps'").get()
      const row = table && db.prepare('SELECT cursor FROM sweeps').get() as { cursor: string | null } | undefined
      const now: string | null = row?.cursor ?? null
      // Only a reader that covered the whole window can have moved it, and never back.
      if (now !== cursor) assert.ok(now && finished.length && (!cursor || Number(now.slice(1)) >= Number(cursor.slice(1))), label)
      cursor = now
      if (deleted) assert.equal(record(db, hook(31, 1)), 'older', label)
    }
    // One more clean reader must leave every change delivered exactly once.
    const last: Ports = { read: async request => reply(request.page), reread: async () => assert.fail('no conflict expected'), deliver }
    assert.deepEqual({ ...await sweep(target, db, last, 2), cursor: '' }, { state: 'complete', cursor: '', undelivered: 0 }, label)
    assert.equal(applied.filter(change => change === '32').length, 1, label)
    assert.equal(applied.filter(change => change === '31 deleted').length, 1, label)
    assert.ok(applied.filter(change => change === '31').length <= 1 && applied.lastIndexOf('31') < applied.indexOf('31 deleted'), label)
    db.close()
    races++
  }
  return races
}

test('bounded: every order of two readers, a deletion and their timeouts', async () => {
  // 7! / (3! 3! 1!) orders, with no failure or a failed page one or two for each reader.
  assert.equal(await checkRaces(checkpointSweep), 140 * 9)
})

test('negative control: the same orders catch two wrong sweeps', async () => {
  // A sweep whose late page is accepted because the takeover is undone, and one
  // that says a window is complete after a timeout.
  const wrong: (typeof checkpointSweep)[] = [
    (scope, db, ports, reads) => checkpointSweep(scope, db, { ...ports, read: async request => {
      const own = db.prepare('SELECT writer FROM sweeps').get()!.writer, result = await ports.read(request)
      db.prepare('UPDATE sweeps SET writer=?').run(own)
      return result
    } }, reads),
    (scope, db, ports, reads) => checkpointSweep(scope, db, { ...ports,
      read: request => ports.read(request).catch(() => page([], null, 'c99')) }, reads),
  ]
  for (const sweep of wrong) await assert.rejects(checkRaces(sweep), assert.AssertionError)
})
