// node --test components/group-runner/examples/attempt-source.test.mts
// Real: reservations and admissions in SQLite files, the page reader, the saved record in a third file, a second process, SIGKILL and Inbox.
// Simulated: the owner's answers and its word about all records, access, lost replies, and the host that hands the page on to Inbox.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { Worker } from 'node:worker_threads'
import { takeCase } from '../../attention-inbox/src/assignment.ts'
import { inbox, type CaseLink, type CasePage } from '../../attention-inbox/src/inbox.ts'
import { reserveAttempt } from '../src/attempt.ts'
import type { AdmissionRefusal, Receipt } from '../src/recovery.ts'
import { sessionStore } from '../src/store.ts'
import { beginPass, showOpenAttempts, type ListHost, type Page } from './attempt-attention.mts'
import { readAttemptSource, type Place, type SourcePage } from './attempt-source.mts'

const payload = { inputHash: 'input', revision: 'main-A', deadlineMs: 600_000, limitRef: 'limit-1' }
const admittedOnly = 'Admitted, no confirmed start', unresolved = 'Start not resolved'
const unfinished = 'the pass is not finished', moved = 'the records changed since the last pass', unvouched = 'the owner cannot vouch for the records', missing = 'earlier records are missing', damaged = 'a record is unreadable'
type Owner = { history?: string, state: number, fromStart: boolean }
const refused = (attempt: string): AdmissionRefusal => ({ ...payload, attempt, intentDigest: 'first', disposition: 'ProvenNonStart', nonStart: 'denied', requestRef: 'q', fenced: 'attempt' })

/** What one process has: its own connections, and nothing that it remembers. The owner refused each start, except for a key with `open` in it. */
export function processOf(dir: string, owner: () => Owner, opened: DatabaseSync[] = []) {
  const [reservations, sessions, places] = ['attempts.db', 'sessions.db', 'place.db'].map((name, i) => { const db = new DatabaseSync(join(dir, name), { readOnly: i < 2 }); opened.push(db); return db })
  const key = reservations.prepare('SELECT key FROM attempts WHERE attempt=?'), asked: string[] = []
  const host: ListHost = { viewer: 'V', reservations, sessions, list: project => project === 'P', access: () => 'status', history: () => owner().history,
    view: () => ({ state: String(owner().state), fromStart: owner().fromStart }), async lookup() { return undefined },
    async refusal(attempt) { const name = String(key.get(attempt)?.key); asked.push(name); return name.includes('open') ? undefined : refused(attempt) } }
  const place: Place = {
    read: () => places.prepare('SELECT text FROM place').get()?.text as string | undefined,
    replace: (before, after) => before === undefined ? places.prepare('INSERT INTO place SELECT 1, ? WHERE NOT EXISTS (SELECT 1 FROM place)').run(after).changes === 1
      : places.prepare('UPDATE place SET text=? WHERE text=?').run(after, before).changes === 1,
  }
  return { host, place, asked }
}

function setup(t: TestContext, names: readonly string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'source-')), opened: DatabaseSync[] = [], ids = new Map<string, string>(), files = ['attempts.db', 'sessions.db'].map(name => join(dir, name))
  t.after(() => { for (const db of opened) db.close(); rmSync(dir, { recursive: true, force: true }) })
  const [attempts, sessions, places] = [...files, join(dir, 'place.db')].map(path => { const db = new DatabaseSync(path); db.exec('PRAGMA synchronous=OFF'); opened.push(db); return db })
  const store = sessionStore(sessions, 'create')
  places.exec('CREATE TABLE place (id INTEGER PRIMARY KEY, text TEXT NOT NULL) STRICT')
  const owner: Owner = { history: 'h1', state: 0, fromStart: true }
  let writes = 0
  function admit(key: string, coordinated?: { work: string, generation: string, child: string }) {
    const intent = { key, intentDigest: 'first', ...coordinated && { coordinated } }, made = reserveAttempt(intent, attempts)
    assert.ok(typeof made === 'object')
    const { attempt } = made
    assert.ok(reserveAttempt(intent, attempts, { attempt, payload, ...coordinated && { grant: { ...coordinated, attempt, owned: true, holdsClear: true, host: true, spend: true } } }))
    ids.set(attempt, key)
    owner.state++
    writes++
    return attempt
  }
  const gone = admit('first')
  attempts.exec('DELETE FROM attempts')
  ids.delete(gone)
  for (const name of names) admit(name)
  const { host, place, asked } = processOf(dir, () => owner, opened)
  /** The rows that the real Inbox shows, with keys in place of attempts, and our gaps. */
  function show(read: () => SourcePage) {
    const answer = read(), shown = inbox({ projects: ['P'], sources: ['attempts'], nowMs: 9, limit: 999 }, { attempts: project => handOn(project, answer) })
    if (shown === 'denied' || typeof answer === 'string') return answer
    // Inbox has a gap exactly if this answer has one.
    assert.deepEqual([shown.gaps.length > 0, answer.complete], [answer.gaps.length > 0, !answer.gaps.length])
    return { rows: shown.rows.map(({ link }) => ids.get(link.object)).sort(), gaps: answer.gaps }
  }
  /** One call. It admits, starts and wakes nothing: both files of the Runner keep every byte. */
  async function read(limit: number | undefined = 2, change: Partial<ListHost> = {}, saved: Partial<Place> = {}) {
    const bytes = () => files.map(path => readFileSync(path, 'hex')), before = bytes(), own = writes
    const reader = await readAttemptSource({ project: 'P', limit }, { ...host, ...change }, { ...place, ...saved })
    // Only the fixture itself may have written meanwhile.
    if (own === writes) assert.deepEqual(bytes(), before)
    return reader
  }
  /** One call in a process of its own. It knows only the files. */
  function other(limit = 2, more = '') {
    const code = `import { readAttemptSource } from ${JSON.stringify(import.meta.dirname + '/attempt-source.mts')}
      import { processOf } from ${JSON.stringify(import.meta.filename)}
      const { host, place } = processOf(${JSON.stringify(dir)}, () => (${JSON.stringify(owner)})); ${more}
      process.stdout.write(JSON.stringify((await readAttemptSource({ project: 'P', limit: ${limit} }, host, place))()))`
    const ran = spawnSync(process.execPath, ['--input-type=module-typescript', '-e', code], { encoding: 'utf8', env: { ...process.env, AIUR_SOURCE_CHILD: '1' } })
    return { signal: ran.signal, shown: ran.status === 0 ? show(() => JSON.parse(ran.stdout)) : ran.stderr }
  }
  const idOf = (key: string) => [...ids].find(([, name]) => name === key)![0]
  /** A worker saves that it opens this attempt. Nobody has confirmed it. */
  function opens(key: string) {
    const attempt = idOf(key)
    store.transact(attempt, () => ({ result: undefined, save: { binding: { attempt, route: 'local', account: 'A', model: 'M', role: 'worker' }, turns: 0, turnOpen: false, delivered: [] } }))
    writes++
  }
  /** The saved session of this attempt is no longer whole, or it is again. */
  const damage = (key: string) => { sessions.prepare("UPDATE sessions SET state='!'||state WHERE attempt=?").run(idOf(key)) }
  const repair = (key: string) => { sessions.prepare('UPDATE sessions SET state=substr(state,2) WHERE attempt=?').run(idOf(key)) }
  /** Another process on the same files. */
  const again = () => processOf(dir, () => owner, opened)
  return { attempts, owner, host, place, asked, ids, again, opens, damage, repair, files, admit, show, read, other, idOf,
    look: async (limit?: number, change?: Partial<ListHost>, saved?: Partial<Place>) => show(await read(limit, change, saved)) }
}
const answer = (rows: string[], ...gaps: string[]) => ({ rows, gaps })
/** What a host has to do with the page of one project. Nothing outside this test does it yet. */
const handOn = (project: string, page: SourcePage): CasePage | 'forbidden' | 'unavailable' => typeof page === 'string' ? page
  : { complete: page.complete, items: page.items.map(({ object, revision, open, createdMs }) => ({ project, source: 'attempts', object, revision, open, createdMs })) }

// The second process imports this file too.
if (!process.env.AIUR_SOURCE_CHILD) {
test('an open start of the first page is still there after a restart, and the last page alone would be a false all clear', async t => {
  const job = setup(t, ['a-open', 'b', 'c', 'd'])
  assert.deepEqual(await job.look(), answer(['a-open'], unfinished))
  // Control: a caller that saves only the mark and hands on the empty last page.
  const pages: Page[] = [], put = (page: Page) => { pages.push(page); return undefined }
  const first = await showOpenAttempts({ project: 'P', limit: 2, mark: beginPass('P', 'V').mark }, job.host, put)
  assert.ok(typeof first === 'object' && first.next)
  await showOpenAttempts({ project: 'P', limit: 2, mark: JSON.parse(JSON.stringify(first.next)) }, job.host, put)
  assert.deepEqual(job.show(() => ({ complete: pages[1].complete, gaps: [], items: [] })), answer([]))
  assert.deepEqual(job.other().shown, answer(['a-open']))
  // Nothing was admitted since, so the finished answer holds while the next pass runs.
  assert.deepEqual([job.other().shown, job.other().shown], [answer(['a-open']), answer(['a-open'])])
})

test('a pass in pieces ends like a whole one', async t => {
  for (const [names, open] of [[[], []], [['a'], []], [['a-open', 'b'], ['a-open']], [[...Array.from({ length: 200 }, (_, i) => 'k' + String(i).padStart(3, '0')), 'open'], ['open']]] as const) {
    const whole = setup(t, names), parts = setup(t, names)
    assert.deepEqual(await whole.look(999), answer([...open]))
    let seen = await parts.look(undefined), calls = 1
    for (; typeof seen === 'object' && seen.gaps.length && calls < 150; seen = await parts.look(undefined)) { assert.deepEqual(seen.gaps, [unfinished]); calls++ }
    assert.deepEqual([seen, calls], [answer([...open]), Math.max(1, Math.ceil(names.length / 2))], String(names.length))
  }
  // The ordinary limit is 200, so 201 records take two calls.
  const job = setup(t, [...Array.from({ length: 200 }, (_, i) => 'k' + String(i).padStart(3, '0')), 'open']), standard = async () => job.show(await readAttemptSource({ project: 'P' }, job.host, job.place))
  assert.deepEqual([await standard(), await standard()], [answer([], unfinished), answer(['open'])])
})

test('an earlier attempt is asked about again before it is shown, and a settled one leaves at once', async t => {
  const job = setup(t, ['a-open', 'b', 'c', 'd', 'e'])
  await job.look()
  job.asked.length = 0
  const settled = await job.look(2, { async refusal(attempt) { job.asked.push(job.ids.get(attempt)!); return refused(attempt) } })
  assert.deepEqual([settled, job.asked], [answer([], unfinished), ['c', 'd', 'a-open']])
  // It left the record too, so nobody asks again.
  job.asked.length = 0
  assert.deepEqual([await job.look(), job.asked], [answer([]), ['e']])
  // The same for an attempt of the pass before, which the running one has not reached yet.
  const late = setup(t, ['b', 'c', 'd', 'e', 'f-open'])
  await late.look(9)
  assert.deepEqual(await late.look(2, { refusal: async attempt => refused(attempt) }), answer([]))
  late.asked.length = 0
  assert.deepEqual([await late.look(), late.asked], [answer([]), ['d', 'e']])
  // The text is the one of now.
  const text = setup(t, ['a-open', 'b', 'c']), a = text.idOf('a-open'), page = async (change?: Partial<ListHost>) => { const now = (await text.read(2, change))(); return typeof now === 'string' ? now : now.items.map(({ object, revision, open, createdMs, status }) => [text.ids.get(object), revision, open, createdMs, status]) }
  assert.deepEqual([await page(), await page({ async refusal(attempt) { if (attempt === a) throw Error('offline'); return refused(attempt) } })], [[['a-open', 1, true, null, admittedOnly]], [['a-open', 1, true, null, unresolved]]])
})

test('a page that has just read an attempt again decides its text, and not an earlier pass', async t => {
  const names = ['a-open', 'b', 'c-open'], texts = (job: ReturnType<typeof setup>, page: SourcePage) => {
    assert.ok(typeof page === 'object')
    return page.items.map(({ object, status }) => [job.ids.get(object), status])
  }
  for (const [before, now] of [[admittedOnly, unresolved], [unresolved, admittedOnly]]) for (const restart of [false, true]) {
    const job = setup(t, names), a = job.idOf('a-open')
    const says = (status: string): Partial<ListHost> => ({ async refusal(attempt) { if (attempt === a && status === unresolved) throw Error('offline'); return job.host.refusal(attempt) } })
    // The finished pass saved one text. The first page of the next one reads the attempt again and finds the other.
    assert.deepEqual(texts(job, (await job.read(9, says(before)))()), [['a-open', before], ['c-open', admittedOnly]])
    const { host, place } = restart ? job.again() : job
    const page = (await readAttemptSource({ project: 'P', limit: 2 }, { ...host, ...says(now) }, place))()
    assert.deepEqual(texts(job, page), [['a-open', now], ['c-open', admittedOnly]])
    // The older attempt that is not on this page still shows, and the finished pass still holds.
    assert.ok(typeof page === 'object' && page.complete)
  }
})

test('records that were replaced between two passes are named once, also if the next pass ends at once', async t => {
  const replaced = 'the history was replaced'
  for (const steps of [1, 2]) {
    const job = setup(t, ['a-open', 'b', 'c'])
    assert.deepEqual(await job.look(9), answer(['a-open']))
    job.attempts.exec("DELETE FROM attempts WHERE key='a-open'")
    Object.assign(job.owner, { history: 'h2', state: 9 })
    // The owner vouches for the new records from their start. That is not yet an answer about the old attempt.
    if (steps > 1) assert.deepEqual(await job.look(1), answer(['a-open'], replaced, unfinished))
    assert.deepEqual(await job.look(steps > 1 ? 1 : 9), answer(['a-open'], replaced))
    // The name changed once, so the next pass follows the owner's word.
    assert.deepEqual(await job.look(9), answer([]))
  }
  // Only the name is new.
  const same = setup(t, ['b', 'c'])
  await same.look(9)
  same.owner.history = 'h2'
  assert.deepEqual(await same.look(1), answer([], replaced, unfinished))
})

test('a history that the owner cannot name is no answer, also if it fails each time in the same way', async t => {
  const job = setup(t, ['b']), named = job.host.history
  for (const nothing of [() => undefined, () => ' ', () => { throw Error('offline') }]) {
    // The first question of the call fails, and later the one of Inbox too.
    let calls = 0, fails = true
    const reader = await job.read(9, { history: project => calls++ && !fails ? named(project) : (fails = false, nothing()) })
    assert.deepEqual(job.show(reader), answer([], unvouched))
    fails = true
    calls = 0
    assert.deepEqual(job.show(reader), answer([], unvouched))
    // Only the one of Inbox fails.
    let silent = false
    const late = await job.read(9, { history: project => silent ? nothing() : named(project) })
    assert.deepEqual(job.show(late), answer([]))
    silent = true
    assert.deepEqual(job.show(late), answer([], unvouched))
  }
  assert.deepEqual(await job.look(9), answer([]))
  for (const state of [() => undefined, () => ({ state: ' ', fromStart: true }), () => { throw Error('offline') }]) {
    let silent = false
    const late = await job.read(9, { view: project => silent ? state() : job.host.view(project) })
    silent = true
    assert.deepEqual(job.show(late), answer([], unvouched))
  }
  // The name fails when a pass ends, and then there is another one. The change is still named.
  const other = setup(t, ['a-open', 'b'])
  await other.look(9)
  let first = true
  await other.look(9, { history: () => { if (first) { first = false; return undefined } return other.owner.history } })
  other.attempts.exec("DELETE FROM attempts WHERE key='a-open'")
  Object.assign(other.owner, { history: 'h2', state: 9 })
  assert.deepEqual([await other.look(9), await other.look(9)], [answer(['a-open'], 'the history was replaced'), answer([])])
})

test('an admission right after the last check of a pass ends its answer', async t => {
  const job = setup(t, ['b']), seen = { calls: 0 }
  const reader = await job.read(9, { view(project) {
    const now = job.host.view(project)
    // The questions are: this source, the begin of the pass, its end.
    if (++seen.calls === 3) job.admit('a-open')
    return now
  } })
  assert.deepEqual([seen.calls, job.show(reader)], [3, answer([], moved)])
  assert.deepEqual(await job.look(9), answer(['a-open']))
})

test('a killed process and a lost reply of the save cost one page at most', async t => {
  const job = setup(t, ['a-open', 'b', 'c', 'd-open', 'e', 'f'])
  await job.read()
  const before = job.place.read()
  const dead = job.other(2, "host.refusal = async () => { process.kill(process.pid, 'SIGKILL'); await new Promise(() => {}) }")
  assert.deepEqual([dead.signal, job.place.read() === before], ['SIGKILL', true])
  // The reply is lost, before or after the text was replaced. The answer of this call shows either way, and the next call goes on from what was saved.
  for (const done of [false, true]) {
    job.asked.length = 0
    const seen = await job.look(2, {}, { replace(...texts) { if (done) assert.ok(job.place.replace(...texts)); throw Error('reply lost') } })
    assert.deepEqual([seen, job.place.read() === before, job.asked], [answer(['a-open', 'd-open'], unfinished), !done, ['c', 'd-open', 'a-open']])
  }
  assert.deepEqual(job.other().shown, answer(['a-open', 'd-open']))
  // The very first save can lose its reply too. If then nobody can read the record, nobody knows who has saved.
  for (const done of [false, true]) for (const readable of [true, false]) {
    const first = setup(t, ['a-open', 'b', 'c'])
    let reads = 0
    const seen = await first.look(2, {}, { read() { if (reads++ && !readable) throw Error('locked'); return first.place.read() },
      replace(...texts) { if (done) assert.ok(first.place.replace(...texts)); throw Error('reply lost') } })
    assert.deepEqual([seen, reads], [readable ? answer(['a-open'], unfinished) : 'unavailable', 2])
  }
})

test('a late result never replaces a newer one', async t => {
  const job = setup(t, ['b', 'c', 'd', 'e']), gate = Promise.withResolvers<void>()
  await job.read()
  // The slow call has read its page and waits. Another one finishes this pass, an attempt comes in, and a newer pass finds it.
  const slow = job.read(2, { async refusal(attempt) { await gate.promise; return job.host.refusal(attempt) } })
  assert.deepEqual(await job.look(), answer([]))
  job.admit('a-open')
  assert.deepEqual(await job.look(9), answer(['a-open']))
  const saved = job.place.read()
  gate.resolve()
  // It shows what the newer one knows, and not its own empty answer.
  assert.deepEqual([job.show(await slow), job.place.read() === saved], [answer(['a-open']), true])
  // A late request that got no further still says so.
  const none = new DatabaseSync(':memory:')
  t.after(() => none.close())
  const stuck = await job.look(9, { reservations: none }, { replace: () => false })
  assert.deepEqual(stuck, answer(['a-open'], 'the records cannot be read'))
  // Two calls begin at once without a record. One of them saves.
  const both = setup(t, ['a-open', 'b', 'c'])
  assert.deepEqual(await Promise.all([both.look(), both.look()]), [answer(['a-open'], unfinished), answer(['a-open'], unfinished)])
  assert.deepEqual(await both.look(), answer(['a-open']))
  // The newer record cannot be read.
  let reads = 0
  for (const read of [() => { throw Error('locked') }, () => 'damaged']) { reads = 0; assert.equal(await both.look(2, {}, { read: () => reads++ ? read() : 'older' }), 'unavailable') }
})

test('a late call asks again for the newer record, because what it heard before is older', { timeout: 20_000 }, async t => {
  const queued: ListHost['lookup'] = async binding => ({ binding, ...payload, turn: 0, disposition: 'Queued', requestRef: 'q', events: [] })
  const opening = 'Opening saved, not confirmed'
  // A finished pass holds y and z. The late call has read its page, hears about y and then waits for the owner of z. Meanwhile another one saves a whole pass.
  for (const [change, rows] of [
    // A worker has saved its opening since.
    [{ then: job => job.opens('y-open') }, [['y-open', opening], ['z-open', admittedOnly]]],
    // The owner has settled it since.
    [{ settles: true }, [['z-open', admittedOnly]]],
    // The owner had it in its queue, and no longer knows it. The newer record has it as open.
    [{ first: job => job.opens('y-open'), heard: queued }, [['y-open', opening], ['z-open', admittedOnly]]],
  ] as [{ first?(job: ReturnType<typeof setup>): void, heard?: ListHost['lookup'], then?(job: ReturnType<typeof setup>): void, settles?: true }, string[][]][]) for (const reply of ['it lost', 'no reply']) {
    // The save says that it lost, or it loses and its reply is lost too.
    const job = setup(t, ['b', 'c', 'y-open', 'z-open']), reached = Promise.withResolvers<void>(), gate = Promise.withResolvers<void>()
    change.first?.(job)
    await job.read(9)
    let later = false, saves = 0
    const late = job.read(2, { async lookup(...request) { return later ? undefined : change.heard?.(...request) }, async refusal(attempt) {
      if (attempt === job.idOf('z-open')) { reached.resolve(); await gate.promise }
      return later && change.settles && attempt === job.idOf('y-open') ? refused(attempt) : job.host.refusal(attempt)
    } }, { replace(...texts) {
      saves++
      assert.equal(job.place.replace(...texts), false)
      if (reply === 'no reply') throw Error('reply lost')
      return false
    } })
    await reached.promise
    change.then?.(job)
    await job.read(9)
    later = true
    gate.resolve()
    const page = (await late)()
    assert.ok(typeof page === 'object')
    assert.deepEqual([page.complete, page.items.map(({ object, status }) => [job.ids.get(object), status]), saves], [true, rows, 1], reply)
  }
  // The same for an attempt of its own page.
  const job = setup(t, ['a-open', 'b'])
  let reads = 0
  await job.read(9)
  const newer = job.place.read()
  job.asked.length = 0
  assert.deepEqual(await job.look(9, {}, { read: () => reads++ ? newer : undefined, replace: () => false }), answer(['a-open']))
  assert.deepEqual(job.asked, ['a-open', 'b', 'a-open'])
})

test('a new admission ends a complete answer at once', async t => {
  const job = setup(t, ['b-open', 'c', 'd']), reader = await job.read(9)
  assert.deepEqual(job.show(reader), answer(['b-open']))
  job.admit('a-open')
  assert.deepEqual([job.show(reader), await job.look(), await job.look()], [answer(['b-open'], moved), answer(['a-open', 'b-open'], moved, unfinished), answer(['a-open', 'b-open'])])
})

test('a passing gap is named now and repaired by a later pass', async t => {
  const job = setup(t, ['a-open', 'b', 'c-open']), c = job.idOf('c-open')
  assert.deepEqual(await job.look(9), answer(['a-open', 'c-open']))
  // This request gets no further. Its page says so, and so does the answer, although the finished one still holds.
  const none = new DatabaseSync(':memory:')
  t.after(() => none.close())
  assert.deepEqual(await job.look(9, { reservations: none }), answer(['a-open', 'c-open'], 'the records cannot be read'))
  assert.deepEqual(await job.look(9), answer(['a-open', 'c-open']))
  // A pass could not ask about c. Its end has a gap, and c stays from the pass before.
  const offline: Partial<ListHost> = { access: (_, attempt) => { if (attempt === c) throw Error('offline'); return 'status' } }
  assert.deepEqual([await job.look(9, offline), await job.look(2)], [answer(['a-open'], unvouched), answer(['a-open', 'c-open'], unvouched, unfinished)])
  assert.deepEqual(await job.look(2), answer(['a-open', 'c-open']))
  // A damaged record shows in the running pass already, also while the last answer had no gap.
  job.attempts.exec("UPDATE attempts SET binding=binding||' ' WHERE key='b'")
  assert.deepEqual([await job.look(2), await job.look(2)], [answer(['a-open', 'c-open'], 'a record is unreadable'), answer(['a-open', 'c-open'], 'a record is unreadable')])
  job.attempts.exec("UPDATE attempts SET binding=trim(binding) WHERE key='b'")
  assert.deepEqual(await job.look(9), answer(['a-open', 'c-open']))
})

test('a replaced history and a known loss stay visible with the old open attempt', async t => {
  const job = setup(t, ['a-open', 'b', 'c-open', 'd'])
  await job.read()
  job.attempts.exec("DELETE FROM attempts WHERE key='a-open'")
  Object.assign(job.owner, { history: 'h2', state: 9, fromStart: false })
  const replaced = 'the history was replaced'
  assert.deepEqual([await job.look(), await job.look()], [answer(['a-open', 'c-open'], replaced, missing, unfinished), answer(['a-open', 'c-open'], replaced, missing)])
  // The next pass has one history only, but the loss stays, and so does the attempt that nobody can settle.
  for (let i = 0; i < 2; i++) assert.deepEqual(await job.look(9), answer(['a-open', 'c-open'], missing))
  // The owner accounts for everything again.
  Object.assign(job.owner, { state: 10, fromStart: true })
  assert.deepEqual(await job.look(9), answer(['c-open']))
  // The name changes after the end of a pass, or the owner learns of a loss, or it cannot say.
  for (const [change, gaps] of [[{ history: 'h3' }, [replaced]], [{ state: 20 }, [moved]], [{ fromStart: false }, [missing]]] as const) {
    const other = setup(t, ['b']), reader = await other.read(9)
    Object.assign(other.owner, change)
    assert.deepEqual(other.show(reader), answer([], ...gaps))
  }
  const silent = await job.look(9, { history: () => undefined, view: () => undefined })
  assert.deepEqual(silent, answer(['c-open'], unvouched, unfinished))
})

test('access is asked again each time, also after it ended while no process ran', async t => {
  const job = setup(t, ['a-open', 'b', 'c-open']), secret = job.idOf('a-open')
  await job.read()
  const only = (reply: () => unknown): Partial<ListHost> => ({ access: ((_: string, attempt: string) => attempt === secret ? reply() : 'status') as ListHost['access'] })
  assert.deepEqual(await job.look(2, only(() => undefined)), answer(['c-open']))
  // It ends between the read and the question of Inbox. A failed question is a gap.
  let reply: () => unknown = () => 'result'
  await job.look(9)
  const reader = await job.read(9, only(() => reply()))
  assert.deepEqual(job.show(reader), answer(['a-open', 'c-open']))
  reply = () => undefined
  assert.deepEqual(job.show(reader), answer(['c-open']))
  for (reply of [() => { throw Error('offline') }, () => 'yes', () => Promise.resolve('status')]) assert.deepEqual(job.show(reader), answer(['c-open'], unvouched))
  // The owner hears the generation of the claim too.
  const scoped = setup(t, ['b']), calls: unknown[] = [], id = scoped.admit('open', { work: 'T', generation: '4', child: 'A' })
  const asks = await scoped.read(9, { access(...call) { calls.push(call); return 'status' } })
  calls.length = 0
  assert.deepEqual([scoped.show(asks), calls], [answer(['open']), [['P', id, '4']]])
  // Without the list there is no answer, whatever the record is like, and it stays as it is.
  const saved = job.place.read(), broken = { read() { throw Error('locked') } }
  for (const list of [() => false, () => { throw Error('offline') }]) for (const place of [{}, broken]) assert.equal(await job.look(2, { list }, place), 'forbidden')
  let listed = true
  assert.equal(await job.look(2, { list: () => listed, async refusal() { listed = false; return undefined } }), 'forbidden')
  for (const place of [{}, broken]) {
    listed = true
    const late = await job.read(9, { list: () => listed }, { ...place, replace: () => { throw Error('lost') } })
    listed = false
    assert.equal(job.show(late), 'forbidden')
  }
  assert.equal(job.place.read(), saved)
})

test('a damaged record begins again, and the record of somebody else is never used or replaced', async t => {
  const job = setup(t, ['a-open', 'b', 'c', 'd']), put = (text: string) => assert.ok(job.place.replace(job.place.read(), text))
  await job.read()
  const good = job.place.read()!
  for (const bad of ['', '{}', good.slice(0, -1), good.slice(0, 64), good.replace('"open":[{', '"open":[],"x":[{')]) {
    put(bad)
    assert.deepEqual([await job.look(), await job.look()], [answer(['a-open'], unfinished), answer(['a-open'])], bad.slice(0, 20))
  }
  const mine = job.place.read()
  assert.equal(await job.look(2, { viewer: 'W' }), 'unavailable')
  const foreign = await readAttemptSource({ project: 'Q' }, { ...job.host, list: () => true }, job.place)
  assert.deepEqual([foreign(), job.place.read() === mine], ['unavailable', true])
  assert.equal(await job.look(2, {}, { read() { throw Error('locked') } }), 'unavailable')
})

test('the rows and the questions of one call stay within the limit', async t => {
  const job = setup(t, ['a-open', 'b-open', 'c-open', 'd-open']), more = 'more open attempts than the limit'
  for (const [rows, gaps, asked] of [[['a-open', 'b-open'], [unfinished], 2], [['c-open', 'd-open'], [more], 2], [['a-open', 'b-open'], [more], 2]] as const) {
    job.asked.length = 0
    const now = (await job.read(2))()
    assert.ok(typeof now === 'object')
    assert.deepEqual([now.items.map(({ object }) => job.ids.get(object)), now.gaps], [[...rows], [...gaps]])
    assert.ok(job.asked.length <= asked, String(job.asked))
  }
  assert.deepEqual(await job.look(4), answer(['a-open', 'b-open', 'c-open', 'd-open']))
  // Settled ones count as questions too.
  const many = setup(t, ['a-open', 'b-open', 'c-open', 'd-open', 'e-open'])
  await many.look(9)
  many.asked.length = 0
  assert.deepEqual(await many.look(1, { async refusal(attempt) { many.asked.push('x'); return refused(attempt) } }), answer([], more))
  assert.equal(many.asked.length, 2)
  // A late call asks once more, for the newer record.
  const late = setup(t, ['a-open', 'b-open', 'c-open', 'd-open', 'e', 'f', 'g', 'h', 'i-open', 'j-open', 'k-open', 'l-open'])
  await late.read(4)
  const older = late.place.read()
  await late.read(4)
  await late.read(4)
  const newer = late.place.read()
  for (const [settles, rows] of [[false, ['a-open', 'b-open', 'c-open', 'd-open']], [true, []]] as const) {
    let reads = 0
    late.asked.length = 0
    const refusal: ListHost['refusal'] = async attempt => { const answer = await late.host.refusal(attempt); return settles ? refused(attempt) : answer }
    assert.deepEqual(await late.look(4, { refusal }, { read: () => reads++ ? newer : older, replace: () => false }), answer([...rows], more))
    assert.equal(late.asked.length, 12)
  }
  await assert.rejects(job.read(0), /Invalid limit/)
})

const row = (source: CaseLink['source'], object: string, ageMs: number | null = null, project = 'P') => ({ link: { project, source, object, revision: 1 }, ageMs })
const gap = (source: CaseLink['source'], project = 'P') => ({ kind: 'source', project, source })
const question: CasePage = { complete: true, items: [{ project: 'P', source: 'requests', object: 'question', revision: 1, open: true, createdMs: 4 }] }

test('an open attempt stands beside a question, and a lost reader takes only its own source away', async t => {
  const job = setup(t, ['a-open', 'b']), attempt = job.idOf('a-open'), reader = await job.read()
  const look = (attempts?: () => SourcePage) => inbox({ projects: ['P'], sources: ['attempts', 'requests'], nowMs: 9, limit: 9 },
    { requests: () => question, ...attempts && { attempts: project => handOn(project, attempts()) } })
  const asked = row('requests', 'question', 5), open = row('attempts', attempt)
  assert.deepEqual(look(reader), { rows: [asked, open], gaps: [] })
  for (const lost of [undefined, () => 'unavailable' as const, () => { throw Error('private') }]) assert.deepEqual(look(lost), { rows: [asked], gaps: [gap('attempts')] })
  assert.deepEqual(look(() => 'forbidden'), { rows: [asked], gaps: [] })
  // An attempt has no age, so a short list shows the question and only says that there is more.
  assert.deepEqual(inbox({ projects: ['P'], sources: ['attempts', 'requests'], nowMs: 9, limit: 1 }, { requests: () => question, attempts: project => handOn(project, reader()) }),
    { rows: [asked], gaps: [{ kind: 'more' }] })
  // Seeing an attempt gives nobody the right to take it.
  assert.equal(takeCase({ link: open.link, key: 'mine' }, { transact() { throw Error('the store was asked') } }), 'denied')
})

test('no other source can hand on an attempt, and attempts hand on nothing else', async t => {
  const job = setup(t, ['a-open']), own = handOn('P', (await job.read())())
  assert.ok(typeof own === 'object')
  const empty: CasePage = { complete: true, items: [] }, proven = (page: CasePage): CasePage => ({ ...page, items: page.items.map(item => ({ ...item, proven: true })) })
  const look = (requests: CasePage, attempts?: CasePage | 'forbidden' | 'unavailable') => inbox({ projects: ['P'], sources: attempts ? ['attempts', 'requests'] : ['requests'], nowMs: 9, limit: 9 },
    { requests: () => requests, attempts: () => attempts ?? 'unavailable' })
  assert.deepEqual(look(proven(own), empty), { rows: [], gaps: [gap('requests')] })
  assert.deepEqual(look(proven(own), 'unavailable'), { rows: [], gaps: [gap('attempts'), gap('requests')] })
  // Nobody asked for attempts, or this viewer may not see them. So nothing tells that one was there.
  assert.deepEqual(look(proven(own)), { rows: [], gaps: [] })
  assert.deepEqual(look(proven(own), 'forbidden'), { rows: [], gaps: [] })
  assert.deepEqual(look(empty, proven(question)), { rows: [], gaps: [gap('attempts')] })
})

test('each project needs its own reader, and a forbidden one is not named', async t => {
  const job = setup(t, ['a-open']), attempt = job.idOf('a-open'), readers = new Map<string, () => SourcePage>()
  for (const project of ['P', 'Q']) readers.set(project, await readAttemptSource({ project }, job.host, job.place))
  const look = (attempts: (project: string) => ReturnType<typeof handOn>) => inbox({ projects: ['P', 'Q'], sources: ['attempts'], nowMs: 9, limit: 9 }, { attempts })
  assert.deepEqual(look(project => handOn(project, readers.get(project)!())), { rows: [row('attempts', attempt)], gaps: [] })
  const shared = readers.get('P')!
  assert.deepEqual(look(project => project === 'P' ? handOn(project, shared()) : 'unavailable'), { rows: [row('attempts', attempt)], gaps: [gap('attempts', 'Q')] })
  // Control: the reader of P also answers for Q. Then Q looks clear without that gap, or it shows the attempt of P as its own.
  assert.deepEqual(look(() => handOn('P', shared())), { rows: [row('attempts', attempt)], gaps: [] })
  assert.deepEqual(look(project => handOn(project, shared())), { rows: [row('attempts', attempt), row('attempts', attempt, null, 'Q')], gaps: [] })
})

/** Three pages of two records. The first and the last one have an opening that was saved and never confirmed. */
function pages(t: TestContext) {
  const job = setup(t, ['a-open', 'b', 'c', 'd', 'e', 'f-open'])
  for (const key of ['a-open', 'f-open']) job.opens(key)
  return job
}
const both = ['a-open', 'f-open']

test('a damaged session of an earlier page is a gap at the end of the pass, and not an all clear', async t => {
  const job = pages(t)
  assert.deepEqual(await job.look(), answer(['a-open'], unfinished))
  job.damage('a-open')
  assert.deepEqual([await job.look(), await job.look()], [answer(['a-open'], unfinished, damaged), answer(both, damaged)])
  // The pass itself was healthy, so the gap ends with the next question after the repair.
  job.repair('a-open')
  assert.deepEqual(await job.look(), answer(both))
  // A process that remembers nothing finds the same.
  const fresh = pages(t)
  for (let i = 0; i < 3; i++) await fresh.look()
  assert.deepEqual(fresh.other().shown, answer(both))
  fresh.damage('a-open')
  assert.deepEqual(fresh.other().shown, answer(both, damaged))
})

test('a damaged session shows while a new pass runs after a complete one, and a page that read it keeps the gap until a later clean pass ends', async t => {
  for (const key of both) {
    const job = pages(t), healthy = answer(both), lost = answer(both, damaged)
    assert.deepEqual([await job.look(), await job.look(), await job.look(), await job.look()], [answer(['a-open'], unfinished), answer(['a-open'], unfinished), healthy, healthy])
    // The new pass has read page 1. Page 3 is known from the complete pass only.
    job.damage(key)
    const reader = await job.read(), page = reader()
    assert.deepEqual(job.show(reader), lost, key)
    assert.ok(typeof page === 'object')
    assert.deepEqual([page.complete, page.items.map(({ object, status }) => [job.ids.get(object), status])], [false, both.map(one => [one, one === key ? unresolved : 'Opening saved, not confirmed'])])
    job.repair(key)
    assert.deepEqual([await job.look(), await job.look()], [healthy, healthy], key)
  }
  const job = pages(t), healthy = answer(both)
  for (let i = 0; i < 3; i++) await job.look()
  job.damage('a-open')
  // Page 1 reads the damage itself. The repair comes before page 2.
  assert.deepEqual(await job.look(), answer(both, damaged))
  job.repair('a-open')
  assert.deepEqual([await job.look(), await job.look()], [answer(both, damaged), answer(both, damaged)])
  // The next pass is clean, and only its end says so.
  assert.deepEqual([await job.look(), await job.look(), await job.look(), await job.look()], [answer(both, damaged, unfinished), answer(both, damaged, unfinished), healthy, healthy])
})

test('an unresolved start of an earlier page is no gap while its session can be read', async t => {
  const job = pages(t), secret = job.idOf('a-open'), offline: Partial<ListHost> = { async lookup({ attempt }) { if (attempt === secret) throw Error('offline'); return undefined } }
  assert.deepEqual(await job.look(), answer(['a-open'], unfinished))
  /** One call, and what it says about the attempt of page 1. */
  async function look(change?: Partial<ListHost>) {
    const reader = await job.read(2, change), page = reader()
    return [job.show(reader), typeof page === 'object' && page.items.find(({ object }) => object === secret)?.status]
  }
  // The owner of this one cannot be asked. First the pass goes on, then it ends, and then a new one runs after the complete one.
  for (const expected of [answer(['a-open'], unfinished), answer(both)]) assert.deepEqual(await look(offline), [expected, unresolved])
  assert.deepEqual(await look(), [answer(both), 'Opening saved, not confirmed'])
  assert.deepEqual(await look(offline), [answer(both), unresolved])
})

test('a viewer without access at the end hears of no damaged session, and a failed question about access is its own gap', async t => {
  const job = pages(t), secret = job.idOf('a-open')
  for (let i = 0; i < 4; i++) await job.look()
  job.damage('a-open')
  let access: ListHost['access'] = () => 'status'
  const reader = await job.read(2, { access: (...call) => access(...call) })
  assert.deepEqual(job.show(reader), answer(both, damaged))
  access = (_, attempt) => attempt === secret ? undefined : 'status'
  assert.deepEqual(job.show(reader), answer(['f-open']))
  access = (_, attempt) => { if (attempt === secret) throw Error('offline'); return 'status' }
  assert.deepEqual(job.show(reader), answer(['f-open'], unvouched))
})

test('a late result also says that a session of an earlier page is damaged', async t => {
  const job = pages(t)
  for (let i = 0; i < 3; i++) await job.look()
  const older = job.place.read()
  await job.look()
  job.damage('f-open')
  // Another request has saved since this one began. Or its own save went through, and only the reply is lost.
  let reads = 0
  assert.deepEqual(await job.look(2, {}, { read: () => reads++ ? job.place.read() : older }), answer(both, damaged))
  assert.equal(reads, 2)
  assert.deepEqual(await job.look(2, {}, { replace(before, after) { job.place.replace(before, after); throw Error('reply lost') } }), answer(both, damaged))
})

test('a lock on the sessions that is waited out leaves no gap', { timeout: 20_000 }, async t => {
  const job = pages(t)
  for (let i = 0; i < 4; i++) await job.look()
  const sessions = new DatabaseSync(job.files[1], { readOnly: true, timeout: 10_000 }), worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads'), { DatabaseSync } = require('node:sqlite'), db = new DatabaseSync(workerData)
    db.exec('BEGIN EXCLUSIVE')
    parentPort.once('message', () => {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
      db.exec('ROLLBACK')
      db.close()
    })
    parentPort.postMessage('locked')`, { eval: true, workerData: job.files[1] }), ended = new Promise(done => { worker.once('exit', done) })
  t.after(async () => { sessions.close(); await worker.terminate() })
  await new Promise((done, fail) => { worker.once('message', done); worker.once('error', fail) })
  // Without the wait, the lock is a gap.
  const busy = await job.look(2, {}, { replace() { throw Error('not saved') } })
  assert.ok(typeof busy === 'object' && busy.gaps.includes(damaged))
  worker.postMessage('release it soon')
  assert.deepEqual(await job.look(2, { sessions }), answer(both))
  assert.equal(await ended, 0)
})

test('limit: the owner had answered about a start when it was read, so later damage shows only when a new pass reads it', async t => {
  const job = setup(t, ['a-open', 'b-started', 'c', 'd']), attempt = job.idOf('b-started')
  job.opens('a-open')
  job.opens('b-started')
  const receipt: Receipt = { binding: { attempt, route: 'local', account: 'A', model: 'M', role: 'worker' }, ...payload, session: 'S', turn: 0, disposition: 'Started', events: [] }
  const change: Partial<ListHost> = { lookup: async binding => binding.attempt === attempt ? receipt : undefined }
  assert.deepEqual(await job.look(2, change), answer(['a-open'], unfinished))
  job.damage('b-started')
  assert.deepEqual(await job.look(2, change), answer(['a-open']))
  assert.deepEqual(await job.look(2, change), answer(['a-open', 'b-started'], damaged))
})
}
