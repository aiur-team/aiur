// Real: enqueue and resume, which write the records, and SQLite files that are closed and opened again. Simulated: the provider,
// its replies and every fact about a pull request. Landings and associations are written into the records by hand. Nothing is sent.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { admissionHolds, type HoldPage, type HoldView } from './admission-holds.ts'
import type { ProtectedQueue, QueueIntent, ReviewRequest } from './enqueue.ts'
import { resumeQueue, type QueueHost, type QueueRecord, type QueueStore } from './resume.ts'

type Reply = Awaited<ReturnType<ProtectedQueue['lookup']>>
type Answer = (intent: QueueIntent) => Reply
type Row = ReturnType<QueueRecord['operations']['get']> & {}
const target = { repo: 'o/r', branch: 'main' }, build = { name: 'test', producer: 'ci' }
const entry = (name: string, more = {}): Answer => intent => ({ intent, complete: true, kind: 'queued', entry: name, ...more })
const pending: Answer = intent => ({ intent, complete: true, kind: 'pending', requestId: 'R-' + intent.key })
const lost: Answer = () => { throw Error('reply lost') }

function ask(key: string, prs: readonly number[]): ReviewRequest {
  const scope = { ...target, base: 'B', policyRev: 'P' }
  return { key, provider: 'native', generation: 1, authorized: true, paused: false, authorityRef: 'grant', proofRefs: ['proof'], mode: 'automatic', method: 'squash',
    admission: { ...scope, current: true, protected: true, required: [build], writers: ['native'], enforced: true, actor: 'operator', principals: [], allowAuthorMerge: false,
      members: prs.map(pr => ({ pr, head: 'h' + pr, author: 'writer', internal: true, draft: false, carried: [], review: { ...scope, pr, head: 'h' + pr, approved: true, independentHuman: true },
        checks: [{ ...scope, pr, head: 'h' + pr, ...build, result: 'success' }] })) } }
}

/** The owner's file with one record, and a file of pinned snapshots that a reader opens without the right to write. */
function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'aiur-holds-')), owner = join(dir, 'owner.sqlite'), pins = join(dir, 'pins.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  function use<T>(file: string, step: (db: DatabaseSync) => T, readOnly = false) {
    const db = new DatabaseSync(file, { readOnly })
    try { return step(db) } finally { db.close() }
  }
  use(owner, db => { db.exec('CREATE TABLE record (data BLOB)'); db.prepare('INSERT INTO record VALUES (?)').run(serialize({ operations: new Map() })) })
  // The key finds its place by the second index, and the size is counted once, at the pin.
  use(pins, db => db.exec('CREATE TABLE pin (id TEXT, seq INTEGER, key TEXT, data BLOB, PRIMARY KEY (id, seq), UNIQUE (id, key)) STRICT; CREATE TABLE snapshot (id TEXT PRIMARY KEY, size INTEGER) STRICT'))
  const sql = { size: 'SELECT size FROM snapshot WHERE id = ?', place: 'SELECT seq FROM pin WHERE id = ? AND key = ?', page: 'SELECT key, data FROM pin WHERE id = ? AND seq > ? ORDER BY seq LIMIT ?' }
  const calls = { lookup: 0, landing: 0, enqueue: 0, changes: 0, read: 0, rows: 0 }
  const load = () => use(owner, db => deserialize(db.prepare('SELECT data FROM record').get()!.data as Uint8Array) as QueueRecord)
  const store: QueueStore = { transact(decide) {
    const record = load(), before = serialize(record), result = decide(record), after = serialize(record)
    if (!before.equals(after)) calls.changes++
    use(owner, db => db.prepare('UPDATE record SET data = ?').run(after))
    return result
  } }
  const host = (request: ReviewRequest | undefined, reply: Answer): QueueHost => ({ provider: 'native', atomic: true,
    async enqueue(intent, allowed) { calls.enqueue++; return allowed(request!) ? reply(intent) : undefined },
    async lookup(intent) { calls.lookup++; return reply(intent) }, async landing() { calls.landing++; return undefined } })
  const edit = (change: (rows: Map<string, Row>) => void) => store.transact(({ operations }) => change(operations))
  return { calls, edit, load,
    send: (key: string, prs: readonly number[], reply: Answer) => resumeQueue(store, host(ask(key, prs), reply), [ask(key, prs)]),
    resume: (reply: Answer) => resumeQueue(store, host(undefined, reply), []),
    /** Copy the record of now under its own name. */
    pin(id: string) {
      const rows = [...load().operations]
      use(pins, db => {
        rows.forEach(([key, row], seq) => db.prepare('INSERT INTO pin VALUES (?,?,?,?)').run(id, seq, key, serialize(row)))
        db.prepare('INSERT INTO snapshot VALUES (?,?)').run(id, rows.length)
      })
    },
    drop: (id: string) => use(pins, db => db.prepare('DELETE FROM pin WHERE id = ?').run(id)),
    /** Each view counts for itself. Every read opens the file again, as after a restart. */
    view: (id: string, patch: Partial<HoldView> = {}): HoldView => ({ id, target, size: use(pins, db => Number(db.prepare(sql.size).get(id)!.size), true),
      read: (after, max) => use(pins, db => {
        const from = after === undefined ? -1 : db.prepare(sql.place).get(id, after)?.seq
        calls.read++
        if (from === undefined) return undefined
        const rows = db.prepare(sql.page).all(id, from, max)
        calls.rows += rows.length
        return rows.map(({ key, data }) => [String(key), deserialize(data as Uint8Array) as Row] as const)
      }, true), ...patch }),
    /** How SQLite finds the rows of each question. */
    plans: () => use(pins, db => Object.values(sql).map(text => db.prepare('EXPLAIN QUERY PLAN ' + text).all(...Array(text.split('?').length - 1).fill(1)).map(row => row.detail).join()), true),
    hash: () => [owner, pins].map(file => createHash('sha256').update(readFileSync(file)).digest('hex')).join() }
}

/** Follow `next` to the end. */
function walk(view: HoldView, limits = { visit: 50, rows: 50 }) {
  const pages: HoldPage[] = []
  for (let next: string | undefined; pages.length < 1000;) {
    const page = admissionHolds(view, limits, next)
    pages.push(page)
    if (!(next = page.next)) return { pages, last: page, keys: pages.flatMap(({ holds }) => holds.map(hold => hold.key)) }
  }
  throw Error('the pages never end')
}
/** A view over rows in memory, for input that no honest host would give. */
const fake = (rows: readonly unknown[], patch: Partial<HoldView> = {}) => ({ id: 'S', target, size: rows.length, read: () => rows as never, ...patch })
const limits = { visit: 10, rows: 10 }

test('one missing receipt is listed, where the queued count and an empty resume pass are both wrong', async t => {
  const w = setup(t), queued = () => [...w.load().operations.values()].filter(row => row.observation.kind === 'queued').length
  for (const n of [1, 2, 3]) await w.send('ok-' + n, [n], entry('E' + n))
  await w.send('gone', [4, 5], lost)
  assert.equal(queued(), 3, 'counting queued rows names the three that are confirmed')
  w.pin('S1')
  Object.assign(w.calls, { lookup: 0, landing: 0, enqueue: 0, changes: 0 })
  const before = w.hash(), page = admissionHolds(w.view('S1'), limits)
  const { next, ...shown } = page
  assert.deepEqual(shown, { snapshot: 'S1', examined: 4, seen: 4, complete: false, holds: [{ key: 'gone', target: { provider: 'native', generation: 1, ...target, base: 'B', policyRev: 'P' },
    members: [{ pr: 4, head: 'h4' }, { pr: 5, head: 'h5' }], state: 'uncertain', submission: 'may have been submitted', check: 'original request', sinceMs: null }] })
  // Only a read that finds nothing more ends the list.
  assert.deepEqual(admissionHolds(w.view('S1'), limits, next), { snapshot: 'S1', examined: 0, seen: 4, complete: true, holds: [] })
  assert.equal(w.hash(), before)
  assert.deepEqual(w.calls, { lookup: 0, landing: 0, enqueue: 0, changes: 0, read: 2, rows: 4 })
  // The empty pass asks the provider and changes the record that it was meant to show.
  await w.resume(intent => intent.key === 'gone' ? pending(intent) : undefined)
  assert.deepEqual([w.calls.lookup, w.calls.landing, w.calls.enqueue, w.calls.changes], [1, 3, 0, 1])
  w.pin('S2')
  const [known] = admissionHolds(w.view('S2'), limits).holds
  assert.deepEqual([known.state, known.requestId, known.submission, known.check], ['pending', 'R-gone', 'acknowledged', 'request ID'])
  // A lost lookup makes it uncertain again. The saved request ID stays.
  await w.resume(intent => intent.key === 'gone' ? lost(intent) : undefined)
  w.pin('S3')
  const [again] = admissionHolds(w.view('S3'), limits).holds
  assert.deepEqual([again.state, again.requestId, again.submission, again.check], ['uncertain', 'R-gone', 'may have been submitted', 'request ID'])
})

test('a process that ends before it sends leaves the same record as a lost reply', async t => {
  const w = setup(t)
  await w.send('k', [1], intent => {
    // This is all that is saved if the process ends here. The call has not reached the provider yet.
    w.pin('reserved')
    return lost(intent)
  })
  w.pin('reply lost')
  const [reserved, after] = ['reserved', 'reply lost'].map(id => admissionHolds(w.view(id), limits).holds)
  assert.deepEqual(reserved, after)
  assert.deepEqual(reserved.map(hold => [hold.state, hold.submission]), [['uncertain', 'may have been submitted']])
})

test('200 settled records before one missing receipt: empty pages stay incomplete, and each call reads a bounded part', async t => {
  const w = setup(t)
  await w.send('k0', [1], entry('E0'))
  w.edit(rows => {
    const first = rows.get('k0')!, { intent } = first.observation
    for (let n = 1; n < 200; n++) rows.set('k' + n, { request: first.request, observation: n % 2 ? { kind: 'queued', entry: 'E' + n, intent: { ...intent, key: 'k' + n } } : { kind: 'refused', intent: { ...intent, key: 'k' + n } } })
    rows.set('late', { request: first.request, observation: { kind: 'uncertain', intent: { ...intent, key: 'late' } } })
  })
  w.pin('S1')
  const first = admissionHolds(w.view('S1'), { visit: 50, rows: 5 })
  assert.deepEqual([first.holds, first.examined, first.complete, typeof first.next, first.gap], [[], 50, false, 'string', undefined])
  assert.deepEqual([w.calls.read, w.calls.rows], [1, 50])
  // No question scans or sorts the snapshot. This is the work of this fixture, and a real host has to show its own.
  for (const [i, by] of ['(id=?)', '(id=? AND key=?)', '(id=? AND seq>?)'].entries()) {
    const plan = w.plans()[i]
    assert.ok(plan.startsWith('SEARCH ') && plan.endsWith(by), plan)
  }
  // A lost answer: the same cursor gives the same page, also from another process with other limits before it.
  const second = admissionHolds(w.view('S1'), { visit: 50, rows: 5 }, first.next)
  assert.deepEqual(admissionHolds(w.view('S1'), { visit: 50, rows: 5 }, first.next), second)
  const { pages, keys, last } = walk(w.view('S1'))
  assert.deepEqual([pages.length, keys, last.complete, last.seen, last.examined], [6, ['late'], true, 201, 0])
  assert.deepEqual(pages.map(page => page.complete), [false, false, false, false, false, true])
  for (const visit of [1, 7, 200, 201, 202, 500]) assert.deepEqual(walk(w.view('S1'), { visit, rows: 1 }).keys, ['late'])
})

test('the row limit stops before the next hold and loses none', async t => {
  const w = setup(t)
  await w.send('a', [1], lost)
  w.edit(rows => { const row = rows.get('a')!; for (const key of ['b', 'c', 'd']) rows.set(key, { ...row, observation: { ...row.observation, intent: { ...row.observation.intent, key } } as Row['observation'] })
    rows.set('e', { ...row, observation: { kind: 'refused', intent: { ...row.observation.intent, key: 'e' } } }) })
  w.pin('S')
  for (const rows of [1, 2, 3, 4, 9]) for (const visit of [1, 2, 3, 9]) {
    const { pages, keys, last } = walk(w.view('S'), { visit, rows })
    assert.deepEqual(keys, ['a', 'b', 'c', 'd'])
    assert.ok(pages.every((page, i) => page.holds.length <= rows && page.examined <= visit && (page.examined > 0 || i === pages.length - 1)))
    assert.deepEqual([last.complete, last.seen], [true, 5])
  }
  // Records without a hold can still follow the last one that fits.
  assert.equal(admissionHolds(w.view('S'), { visit: 9, rows: 4 }).seen, 5)
})

test('a late observation never mixes into a pinned pass. The next pass shows it', async t => {
  const w = setup(t)
  await w.send('old', [1], entry('E1'))
  await w.send('open', [2], lost)
  w.pin('S1')
  const view = w.view('S1'), one = { visit: 1, rows: 1 }, first = admissionHolds(view, one)
  await w.resume(intent => intent.key === 'open' ? entry('E2')(intent) : undefined)
  await w.send('new', [3], lost)
  w.pin('S2')
  // The old snapshot is finished as it was. The last read finds nothing behind it.
  const second = admissionHolds(view, one, first.next), end = admissionHolds(view, one, second.next)
  assert.deepEqual([second.holds.map(hold => hold.key), second.complete, end.holds, end.complete], [['open'], false, [], true])
  // The fresh receipt ends its own gap only.
  assert.deepEqual(walk(w.view('S2')).keys, ['new'])
  // A cursor of the old view does not fit the new one, and a dropped snapshot is no empty list.
  assert.deepEqual(admissionHolds(w.view('S2'), one, first.next), { snapshot: 'S2', holds: [], examined: 0, seen: 1, complete: false, gap: 'snapshot changed' })
  w.drop('S1')
  assert.deepEqual(admissionHolds(view, one, first.next), { snapshot: 'S1', holds: [], examined: 0, seen: 1, complete: false, gap: 'unreadable' })
  // The name changes while the page is read.
  const moving = { ...w.view('S2') }, read = moving.read
  moving.read = (...args) => { const rows = read(...args); moving.id = 'S3'; return rows }
  assert.equal(admissionHolds(moving, limits).gap, 'snapshot changed')
})

test('only the receipt of the admission counts, not what is known about a landing', async t => {
  const w = setup(t)
  await w.send('batch', [1, 2], entry('E1'))
  await w.send('alone', [3], lost)
  w.edit(rows => {
    // A landed and a contested admission have their receipt. A landing seen on the target does not supply a missing one.
    const claims = [{ commit: 'S', keys: ['batch', 'alone'], members: [{ pr: 1, head: 'h1' }] }]
    rows.set('batch', { ...rows.get('batch')!, claims, settlement: { kind: 'landed', commit: 'S' } as Row['settlement'] })
    rows.set('alone', { ...rows.get('alone')!, claims, associatedAt: 'S' })
  })
  w.pin('S')
  const { keys, last } = walk(w.view('S'))
  assert.deepEqual([keys, last.complete], [['alone'], true])
  assert.ok(!/claims|associatedAt|commit|grant|proof/.test(JSON.stringify(last)))
})

test('a shared batch is one admission with its members in order, and an unconfirmed entry stays a hint', async t => {
  const w = setup(t)
  await w.send('batch', [9, 2, 5], entry('E1', { complete: false }))
  w.pin('S')
  const [hold, ...more] = admissionHolds(w.view('S'), limits).holds
  assert.deepEqual([more.length, hold.members.map(({ pr }) => pr), hold.state, hold.entry, hold.requestId, hold.check], [0, [9, 2, 5], 'uncertain', 'E1', undefined, 'entry'])
  // With both, the request ID is what the provider is asked for.
  await w.resume(intent => entry('E1', { complete: false, requestId: 'R1' })(intent))
  w.pin('both')
  const [both] = admissionHolds(w.view('both'), limits).holds
  assert.deepEqual([both.state, both.entry, both.requestId, both.check], ['uncertain', 'E1', 'R1', 'request ID'])
  // A caller that changes its answer does not change the host's record.
  const view = fake([...w.load().operations]), [own] = admissionHolds(view, limits).holds
  Object.assign(own.members[0], { pr: 77 })
  assert.equal(admissionHolds(view, limits).holds[0].members[0].pr, 9)
})

test('missing, cut or damaged input is never a complete answer', async t => {
  const w = setup(t)
  await w.send('a', [1], entry('E1'))
  await w.send('b', [2], lost)
  w.pin('S')
  const rows = [...w.load().operations].map(([key, { observation }]) => [key, { observation }] as const), [, b] = rows
  const gap = (view: HoldView, cursor?: string, bounds = limits) => { const { holds, complete, next, gap } = admissionHolds(view, bounds, cursor); assert.equal(complete, false); return [gap, holds.length, next === undefined] }
  // Cut in the first page, and a source that ends too early.
  const cut = admissionHolds(fake(rows, { size: 9 }), limits)
  assert.deepEqual([cut.complete, cut.holds.length, cut.gap], [false, 1, undefined])
  assert.deepEqual(gap(fake([], { size: 9 }), cut.next), ['records missing', 0, true])
  assert.deepEqual(gap(fake([], { size: 1 })), ['records missing', 0, true])
  for (const read of [() => undefined, () => { throw Error('busy') }, () => 'rows' as never, () => null as never]) assert.deepEqual(gap(fake([], { read })), ['unreadable', 0, true])
  // More than asked for, one record twice, and the page before.
  assert.deepEqual(gap(fake(rows), undefined, { visit: 1, rows: 1 }), ['unreadable', 0, true])
  assert.deepEqual(gap(fake([b, b])), ['unreadable', 0, true])
  assert.deepEqual(gap(fake(rows, { size: 9 }), cut.next), ['unreadable', 0, true])
  // One record is too large for the host. A smaller page still reaches what is before it.
  const large = w.view('S'), read = large.read
  large.read = (after, max) => after === 'a' || max > 1 ? undefined : read(after, max)
  assert.deepEqual(gap(large), ['unreadable', 0, true])
  const near = admissionHolds(large, { visit: 1, rows: 1 })
  assert.deepEqual([near.examined, near.complete], [1, false])
  assert.deepEqual(gap(large, near.next, { visit: 1, rows: 1 }), ['unreadable', 0, true])

  // A damaged record ends the page. What is before it stays, and nothing behind it is shown.
  const change = (edit: (row: any) => void) => { const row = structuredClone(b[1]); edit(row.observation); return ['b', row] as const }
  const damaged: unknown[] = [undefined, null, [], ['b'], ['b', null], ['b', {}], ['x', b[1]], [' ', b[1]], ...[
    (o: any) => { o.kind = 'sent' },
    (o: any) => { o.kind = 'pending' },
    (o: any) => { o.kind = 'queued' },
    (o: any) => { o.requestId = ' ' },
    (o: any) => { o.entry = 7 },
    (o: any) => { delete o.intent },
    (o: any) => { o.intent.repo = 'o/private' },
    (o: any) => { o.intent.branch = 'other' },
    (o: any) => { o.intent.base = '' },
    (o: any) => { o.intent.provider = undefined },
    (o: any) => { o.intent.policyRev = '' },
    (o: any) => { o.intent.generation = 0 },
    (o: any) => { o.intent.members = [] },
    (o: any) => { o.intent.members = null },
    (o: any) => { o.intent.members = [null] },
    (o: any) => { o.intent.members = new Array(1) },
    (o: any) => { o.intent.members = new Array(3) },
    (o: any) => { const members = [{ pr: 1, head: 'h1' }]; members[2] = { pr: 3, head: 'h3' }; o.intent.members = members },
    (o: any) => { o.intent.members = [{ pr: 1, head: 'h1' }, { pr: 1, head: 'h1' }] },
    (o: any) => { o.intent.members = [{ pr: 1, head: 'h1' }, { pr: 2, head: 'h2' }, { pr: 1, head: 'h3' }] },
    (o: any) => { o.intent.members = { length: 1, 0: { pr: 1, head: 'h1' } } },
    (o: any) => { o.intent.members = [{ pr: 1.5, head: 'h' }] },
    (o: any) => { o.intent.members = [{ pr: 1, head: '' }] },
  ].map(change)]
  const good = ['c', { observation: { ...b[1].observation, intent: { ...b[1].observation.intent, key: 'c' } } }] as const
  const behind = ['d', { observation: { ...b[1].observation, intent: { ...b[1].observation.intent, key: 'd' } } }] as const
  for (const item of damaged) {
    const page = admissionHolds(fake([good, item, behind]), limits)
    assert.deepEqual([page.gap, page.holds.map(hold => hold.key), page.examined, page.complete, page.next], ['damaged record', ['c'], 1, false, undefined], JSON.stringify(item))
    assert.ok(!JSON.stringify(page).includes('private'))
  }
})

test('a saved batch without its members cannot end as a complete pass', async t => {
  const w = setup(t)
  await w.send('batch', [1, 2], lost)
  // Saving keeps the missing slots, so the record comes back with them.
  w.edit(rows => { const row = rows.get('batch')!; row.observation = { ...row.observation, intent: { ...row.observation.intent, members: new Array(2) } } })
  w.pin('S')
  const { members } = w.load().operations.get('batch')!.observation.intent
  assert.deepEqual([members.length, Object.keys(members)], [2, []])
  const { pages, keys } = walk(w.view('S'))
  assert.deepEqual([keys, pages.map(({ gap, complete, seen }) => [gap, complete, seen])], [[], [['damaged record', false, 0]]])
})

/** A snapshot of uncertain records that says this size, whatever it really has. */
function sized(n: number, size: number | undefined) {
  const w = { reads: [] as number[], asked: [] as number[] }
  const rows = Array.from({ length: n }, (_, i) => ['k' + i, { observation: { kind: 'uncertain', intent: { key: 'k' + i, provider: 'native', generation: 1, ...target, base: 'B', policyRev: 'P', members: [{ pr: i + 1, head: 'h' }] } } }] as const)
  const view = fake([], { size, read(after, max) {
    const at = after === undefined ? 0 : Number(after.slice(1)) + 1, page = rows.slice(at, at + max)
    w.reads.push(page.length)
    w.asked.push(max)
    return page as never
  } })
  return { ...w, view, keys: rows.map(([key]) => key) }
}

test('a size that is one too small never completes, also where a page ends exactly there', () => {
  // 5 records, size 4, 2 per call: the second page is full and reaches the size. The third read finds the fifth record.
  const five = sized(5, 4), { pages, keys } = walk(five.view, { visit: 2, rows: 9 })
  assert.deepEqual(pages.map(({ seen, complete, gap }) => [seen, complete, gap]), [[2, false, undefined], [4, false, undefined], [5, false, 'more records than size']])
  assert.deepEqual([keys, five.reads], [five.keys, [2, 2, 1]])
  // The same cursor at the end finds it again.
  assert.deepEqual(admissionHolds(five.view, { visit: 2, rows: 9 }, pages[1].next), pages[2])
  for (const n of [1, 2, 3, 4, 5, 6]) for (const visit of [1, 2, n - 1, n, n + 1].filter(Boolean)) {
    const short = sized(n, n - 1), { last, pages } = walk(short.view, { visit, rows: 9 })
    assert.deepEqual([last.complete, last.gap, last.next], [false, 'more records than size', undefined], n + ' records, ' + visit + ' per call')
    assert.ok(pages.every(page => !page.complete))
    // The row limit loses no hold, also not the one beyond the size.
    const narrow = walk(short.view, { visit, rows: 1 })
    assert.deepEqual([narrow.keys, narrow.last.gap], [short.keys, 'more records than size'])
  }
})

test('short pages before the end lose nothing and cannot hide a record behind a size that is too small', () => {
  for (const [n, size] of [[5, 4], [5, 5], [5, 6], [5, undefined], [2, 1]] as const) for (const most of [1, 2, 3]) {
    const w = sized(n, size), { read } = w.view
    const { last, keys, pages } = walk({ ...w.view, read: (after, max) => read(after, Math.min(max, most)) }, { visit: 4, rows: 9 })
    assert.deepEqual([keys, last.complete, pages.filter(page => page.complete).length], [w.keys, size === n, size === n ? 1 : 0], n + ' records, size ' + size + ', pages of ' + most)
    if (size === n - 1) assert.equal(last.gap, 'more records than size')
  }
})

test('the exact size completes only after one more read that finds nothing', () => {
  for (const [n, visit, reads] of [[4, 2, [2, 2, 0]], [5, 2, [2, 2, 1, 0]], [3, 1, [1, 1, 1, 0]], [3, 3, [3, 0]], [3, 4, [3, 0]], [1, 9, [1, 0]], [0, 1, [0]]] as const) {
    const exact = sized(n, n), { pages, keys, last } = walk(exact.view, { visit, rows: 9 })
    assert.deepEqual([keys, last.complete, last.seen, last.next, last.gap], [exact.keys, true, n, undefined, undefined])
    assert.ok(pages.slice(0, -1).every(page => !page.complete && page.next))
    // One read per call, never for more than the limit.
    assert.deepEqual([exact.reads, exact.asked], [reads, reads.map(() => visit)])
    assert.equal(pages.length, reads.length)
  }
  // The row limit is reached on the last record, in a full page and in a short one.
  for (const visit of [3, 4]) {
    const { pages, keys } = walk(sized(3, 3).view, { visit, rows: 3 })
    assert.deepEqual([pages.length, keys.length, pages.at(-1)!.complete], [2, 3, true])
  }
  // The cursor at the end can be repeated.
  const exact = sized(2, 2), bounds = { visit: 3, rows: 9 }, { next } = admissionHolds(exact.view, bounds), end = admissionHolds(exact.view, bounds, next)
  assert.deepEqual(end, { snapshot: 'S', holds: [], examined: 0, seen: 2, complete: true })
  assert.deepEqual(admissionHolds(exact.view, bounds, next), end)
  // Without the last read nothing is complete.
  for (const read of [() => undefined, () => { throw Error('busy') }])
    assert.deepEqual(admissionHolds({ ...exact.view, read }, bounds, next), { snapshot: 'S', holds: [], examined: 0, seen: 2, complete: false, gap: 'unreadable' })
})

test('a size that is too large, and one of zero with a record, stay open', () => {
  for (const visit of [1, 2, 3, 4, 5]) {
    const { last, keys } = walk(sized(4, 5).view, { visit, rows: 9 })
    assert.deepEqual([keys.length, last.complete, last.gap], [4, false, 'records missing'])
  }
  const { last, keys } = walk(sized(1, 0).view, limits)
  assert.deepEqual([keys, last.complete, last.gap], [['k0'], false, 'more records than size'])
})

test('without a known size the holds are listed, and the answer is never complete', async t => {
  const w = setup(t)
  await w.send('a', [1], entry('E1'))
  await w.send('b', [2], lost)
  w.pin('S')
  for (const size of [undefined, NaN, -1, 1.5, '2' as never, null as never]) {
    const { pages, keys, last } = walk(w.view('S', { size }), { visit: 1, rows: 1 })
    assert.deepEqual([keys, pages.length, last.seen], [['b'], 3, 2])
    assert.ok(pages.every(page => !page.complete && page.gap === 'size unknown'))
  }
  // An empty snapshot with a known size is a real zero. Without the size it is not.
  assert.deepEqual(admissionHolds(fake([]), limits), { snapshot: 'S', holds: [], examined: 0, seen: 0, complete: true })
  assert.deepEqual(admissionHolds(fake([], { size: undefined }), limits), { snapshot: 'S', holds: [], examined: 0, seen: 0, complete: false, gap: 'size unknown' })
})

test('limits and cursors that do not fit are refused before anything is read', async t => {
  const w = setup(t)
  for (const n of [1, 2, 3]) await w.send('k' + n, [n], entry('E' + n))
  w.pin('S')
  const one = { visit: 1, rows: 1 }, { next } = admissionHolds(w.view('S'), one), place = JSON.parse(next!)
  assert.deepEqual(place, ['S', 'o/r', 'main', 3, 1, 'k1'])
  w.calls.read = 0
  for (const bad of [0, -1, 1.5, NaN, Infinity, '5' as never, undefined as never, 2 ** 53]) for (const bounds of [{ visit: bad, rows: 1 }, { visit: 1, rows: bad }])
    assert.equal(admissionHolds(w.view('S'), bounds).gap, 'invalid request')
  for (const patch of [{ id: ' ' }, { target: { repo: '', branch: 'main' } }, { target: { repo: 'o/r', branch: '' } }]) assert.equal(admissionHolds(w.view('S', patch), one).gap, 'invalid request')
  const edit = (at: number, value: unknown) => JSON.stringify(Object.assign([...place], { [at]: value }))
  // No cursor of this function, and a place past the end.
  for (const cursor of ['', '{}', 'null', '[]', 'x', edit(4, 4), edit(4, 9), edit(4, 0), edit(4, 1.5), edit(5, ''), edit(3, 0), edit(6, 'more')]) assert.equal(admissionHolds(w.view('S'), one, cursor).gap, 'invalid request', cursor)
  for (const cursor of [edit(0, 'T'), edit(1, 'o/other'), edit(2, 'next'), edit(3, 4), edit(3, null)]) assert.equal(admissionHolds(w.view('S'), one, cursor).gap, 'snapshot changed', cursor)
  assert.equal(w.calls.read, 0)
  // A key that the snapshot does not have.
  assert.equal(admissionHolds(w.view('S'), one, edit(5, 'k9')).gap, 'unreadable')
})
