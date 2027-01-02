// node --test components/group-runner/examples/attempt-attention.test.mts
// Real: the reservation, the session opener, both saved records in SQLite files, and the admission, session and recovery reads.
// Simulated: the provider, the worker's owner, access, the name of the history, the owner's word about all records and the display. No worker ran.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync, StatementSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { reserveAttempt } from '../src/attempt.ts'
import { recoverAttempt, type AdmissionRefusal, type Receipt } from '../src/recovery.ts'
import { openSession, type Provider, type Run } from '../src/session.ts'
import { sessionStore } from '../src/store.ts'
import { addPage, beginPass, findAttempt, showAttempt, showOpenAttempts, type Host, type Kept, type Known, type ListHost, type Mark, type Page } from './attempt-attention.mts'

const payload = { inputHash: 'input', revision: 'main-A', deadlineMs: 600_000, limitRef: 'limit-1' }
const scope = { work: 'T', generation: '4', child: 'A' }, intent = { key: 'K', intentDigest: 'first', coordinated: scope }
const admittedOnly = 'Admitted, no confirmed start', opening = 'Opening saved, not confirmed', unresolved = 'Start not resolved'

/** One admitted attempt. Nothing was opened for it yet. */
function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'attention-')), files = ['attempts.db', 'sessions.db'].map(name => join(dir, name)), opened: DatabaseSync[] = []
  t.after(() => { for (const db of opened) if (db.isOpen) db.close(); rmSync(dir, { recursive: true, force: true }) })
  const open = (path: string, readOnly = false) => { const db = new DatabaseSync(path, { readOnly, timeout: 0 }); opened.push(db); return db }
  const [attempts, sessions] = files.map(path => open(path)), store = sessionStore(sessions, 'create')
  const reserved = reserveAttempt(intent, attempts)
  assert.ok(typeof reserved === 'object')
  const { attempt } = reserved, grant = { ...scope, attempt, owned: true, holdsClear: true, host: true, spend: true }
  assert.deepEqual(reserveAttempt(intent, attempts, { attempt, payload, grant }), { attempt, admitted: true })
  const binding = { attempt, route: 'local', account: 'A', model: 'M', role: 'worker' }
  const receipt: Receipt = { binding, generation: '4', ...payload, session: 'S', turn: 0, disposition: 'Started', events: [] }
  const refusal: AdmissionRefusal = { ...payload, attempt, intentDigest: 'first', coordinated: scope, disposition: 'ProvenNonStart',
    nonStart: 'denied', requestRef: 'q', fenced: 'attempt' }
  const run: Run = { binding, step: 'build', revision: 'main-A', required: [], optional: [], maxGuideBytes: 0, hosted: false, progressIntervalMs: 0,
    tools: { required: ['read'], permitted: ['read'] }, limits: { turns: 2, callsPerTurn: 2, deadlineMs: 600_000, spendCap: '5 USD' } }
  let opens = 0
  const late = Promise.withResolvers<string>()
  const provider: Provider = {
    open() { opens++; return late.promise }, async find() { assert.fail('looked up a session') },
    async restrict(session, rules) { return { session, role: 'worker', model: 'M', revision: 'main-A', ...rules } },
    async receipts() { return [] }, async deliver() {}, async turn() { assert.fail('sent a turn') },
  }
  const known: Known = { project: 'P', history: 'h1', intent, binding: { attempt, payload } }
  const host: Host = {
    reservations: open(files[0], true), sessions: open(files[1], true), access: project => project === 'P' ? 'result' : undefined,
    history: () => 'h1', async lookup() { return undefined }, async refusal() { return undefined },
  }
  return {
    attempt, attempts, sessions, store, files, known, host, receipt, refusal, opens: () => opens,
    /** Open with the real opener. Its provider does not answer before `name`. */
    start: () => openSession(run, provider, store, () => 0), name: () => late.resolve('S'),
    /** The texts on the screen, and the proof that a read changed no byte and opened nothing. */
    async look(change: Partial<Host> = {}, about: Partial<Known> = {}) {
      const screen: string[] = [], before = [files.map(path => readFileSync(path, 'hex')), opens]
      const result = await showAttempt({ ...known, ...about }, { ...host, ...change }, status => { screen.push(status) })
      assert.equal(result, screen.length ? 'shown' : 'withheld')
      const after = [files.map(path => readFileSync(path, 'hex')), opens]
      return { screen, same: JSON.stringify(after) === JSON.stringify(before) }
    },
    /** What the reads of the Runner say by themselves. */
    plain: (change: Partial<Host> = {}) => {
      const { lookup, refusal, sessions, reservations } = { ...host, ...change }
      return recoverAttempt('K', 0, { reservations, sessions: sessionStore(sessions, 'observe'), lookup, refusal, access: () => 'status', async cancel() {} })
    },
  }
}
const shown = (text: string, same = true) => ({ screen: [text], same })

test('four situations that recovery calls uncertain get their own text, and a control that calls them all stalled fails', async t => {
  const rows: { name: string, expected: string, change?(job: ReturnType<typeof setup>): Partial<Host>, open?: true, writes?: true }[] = [
    { name: 'no session', expected: admittedOnly },
    { name: 'saved opening without its ID', expected: opening, open: true },
    { name: 'mismatched reply', expected: unresolved, open: true, change: ({ receipt }) => ({ async lookup() { return { ...receipt, revision: 'other' } } }) },
    { name: 'session saved during the lookup', expected: unresolved, writes: true, change: job => ({ async refusal() { void job.start(); return undefined } }) },
  ]
  const wrong: string[] = [], answers = new Set<unknown>()
  for (const { name, expected, change, open, writes } of rows) {
    // Two equal jobs, because the last situation changes its own.
    const jobs = [setup(t), setup(t)]
    if (open) for (const job of jobs) void job.start()
    assert.deepEqual(await jobs[0].look(change?.(jobs[0])), shown(expected, !writes), name)
    // Control: the answer of recovery alone, with every uncertain one called stalled. Each of the four is uncertain.
    const plain = await jobs[1].plain(change?.(jobs[1]))
    answers.add(plain)
    if ((plain === 'uncertain' ? admittedOnly : plain.disposition) !== expected) wrong.push(name)
    // The next quiet read settles the last one.
    if (writes) assert.deepEqual(await jobs[0].look(), shown(opening))
  }
  assert.deepEqual([...answers], ['uncertain'])
  assert.deepEqual(wrong, ['saved opening without its ID', 'mismatched reply', 'session saved during the lookup'])
})

test('a matching current answer clears the warning, and nothing opens twice', async t => {
  const job = setup(t), { receipt } = job, answer = (change: Partial<Receipt>) => ({ async lookup() { return { ...receipt, ...change } } })
  assert.deepEqual(await job.look(), shown(admittedOnly))
  const first = job.start()
  assert.deepEqual(await job.look(), shown(opening))
  // The owner can know the session before the opener does.
  assert.deepEqual(await job.look(answer({})), shown('Started'))
  assert.deepEqual(await job.look(answer({ session: undefined, disposition: 'Queued', requestRef: 'q' })), shown('Queued, not started'))
  assert.deepEqual(await job.look(answer({ session: undefined, disposition: 'ProvenNonStart', nonStart: 'denied' })), shown('Did not start'))
  // The late reply of the provider names the session. That alone does not say that its owner has it.
  job.name()
  assert.equal((await first).kind, 'ready')
  assert.deepEqual(await job.look(), shown(unresolved))
  assert.deepEqual(await job.look(answer({})), shown('Started'))
  assert.deepEqual(await job.look(answer({ disposition: 'Terminal', exit: 0 })), shown('Ended'))
  assert.deepEqual(await job.look(answer({ session: 'another' })), shown(unresolved))
  assert.equal(job.opens(), 1)
})

test('only a refusal from the owner proves that nothing started', async t => {
  const job = setup(t), { refusal } = job
  assert.deepEqual(await job.look({ async refusal() { return refusal } }), shown('Did not start'))
  // A wrong refusal is no silence, and a failed question is none either.
  assert.deepEqual(await job.look({ async refusal() { return { ...refusal, intentDigest: 'other' } } }), shown(unresolved))
  const failed = { async lookup() { throw Error('offline') }, async refusal() { throw Error('offline') } }
  assert.deepEqual(await job.look(failed), shown(unresolved))
  void job.start()
  assert.deepEqual(await job.look(failed), shown(unresolved))
})

test('an older copy of the records cannot pass for a stalled start', async t => {
  const job = setup(t), [, sessions] = job.files, copy = sessions + '.old'
  copyFileSync(sessions, copy)
  void job.start()
  assert.deepEqual(await job.look(), shown(opening))
  renameSync(copy, sessions)
  let questions = 0
  for (const name of ['h2', undefined]) assert.deepEqual(await job.look({ history: () => name, async refusal() { questions++; return undefined } }), shown(unresolved))
  assert.equal(questions, 0, 'no question about records that are not the known ones')
  // A caller can have saved the answer of an owner that could not name its records.
  for (const name of [undefined, '', ' ']) assert.deepEqual(await job.look({ history: () => name }, { history: name as string }), shown(unresolved))
  // Control: if the owner did not notice the restore, the old copy looks like an attempt that never opened.
  assert.deepEqual(await job.look(), shown(admittedOnly))

  // Lost while the owner was asked.
  let name = 'h1'
  const other = setup(t)
  assert.deepEqual(await other.look({ history: () => name, async refusal() { name = 'h2'; return undefined } }), shown(unresolved))
})

test('unavailable, pruned or other records are unresolved and never a conflict', async t => {
  const closed = setup(t), none = new DatabaseSync(':memory:')
  t.after(() => none.close())
  for (const change of [{ sessions: none }, { reservations: none }]) assert.deepEqual(await closed.look(change), shown(unresolved))
  assert.deepEqual(await closed.look({ history() { throw Error('offline') } }), shown(unresolved))
  closed.host.sessions.close()
  assert.deepEqual(await closed.look(), shown(unresolved))

  for (const file of ['attempts', 'sessions'] as const) {
    const busy = setup(t)
    busy[file].exec('BEGIN EXCLUSIVE')
    assert.deepEqual(await busy.look(), shown(unresolved), file)
    busy[file].exec('ROLLBACK')
    assert.deepEqual(await busy.look(), shown(admittedOnly), file)
  }
  const job = setup(t), { known, attempt } = job
  for (const about of [{ intent: { ...intent, intentDigest: 'other' } }, { intent: { ...intent, key: 'other' } }, { binding: { attempt: 'other', payload } },
    { binding: { attempt, payload: { ...payload, revision: 'other' } } }] satisfies Partial<Known>[]) assert.deepEqual(await job.look({}, about), shown(unresolved))
  assert.deepEqual(await job.look({}, known), shown(admittedOnly))
  job.attempts.exec('UPDATE attempts SET binding=NULL')
  assert.deepEqual(await job.look(), shown(unresolved), 'reserved only')
  job.attempts.exec('DELETE FROM attempts')
  assert.deepEqual(await job.look(), shown(unresolved), 'pruned')
})

test('a change of the admission or the session between the two reads is unresolved, and progress is not', async t => {
  const edit = (job: ReturnType<typeof setup>, change: object) => job.store.transact(job.attempt, saved => ({ result: undefined, save: { ...saved!, ...change } }))
  const changes: [string, (job: ReturnType<typeof setup>) => unknown, string][] = [
    ['admission', job => job.attempts.exec("UPDATE attempts SET intent='other'"), unresolved],
    ['session ID', async job => { job.name(); await new Promise(setImmediate) }, unresolved],
    ['handle', job => edit(job, { handle: 'H2' }), unresolved],
    ['retired', job => edit(job, { retired: true }), unresolved],
    ['turns', job => edit(job, { turns: 1 }), unresolved],
    ['account', job => edit(job, { binding: { ...job.receipt.binding, account: 'B' } }), unresolved],
    ['spent', job => edit(job, { spent: '1 USD' }), opening],
  ]
  for (const [name, change, expected] of changes) {
    const job = setup(t)
    void job.start()
    assert.deepEqual(await job.look({ async lookup() { await change(job); return undefined } }), shown(expected, false), name)
  }
})

test('a viewer without access gets nothing, also when it ends during the read', async t => {
  const job = setup(t), nobody = { screen: [], same: true }
  // Counted, because the reader takes an error for a failed read.
  let questions = 0
  const asked = { async lookup() { questions++; return undefined }, async refusal() { questions++; return undefined }, history() { questions++; return 'h1' } }
  assert.deepEqual(await job.look(asked, { project: 'Q' }), nobody)
  for (const access of [() => undefined, () => { throw Error('offline') }, (() => Promise.resolve('result')) as unknown as Host['access']])
    assert.deepEqual(await job.look({ ...asked, access }), nobody)
  assert.equal(questions, 0)
  let granted = true
  assert.deepEqual(await job.look({ access: () => granted ? 'status' : undefined, async refusal() { granted = false; return undefined } }), nobody)
  // The owner hears the project, the attempt and its generation, and may keep private fields from a status reader.
  const calls: unknown[] = []
  void job.start()
  assert.deepEqual(await job.look({ access(...call) { calls.push(call); return 'result' }, async lookup(_, after, access) { calls.push([after, access]); return job.receipt } }), shown('Started'))
  assert.deepEqual([...new Set(calls.map(call => JSON.stringify(call)))], [JSON.stringify(['P', job.attempt, '4']), '[0,"status"]'])
})

test('a host with private state works, with and without a saved session', async t => {
  const job = setup(t), { host: plain, receipt, refusal } = job
  class Owner implements Host {
    reservations = plain.reservations; sessions = plain.sessions; #project = 'P'; #history = 'h1'; #refusal = refusal; #receipt = receipt
    access(project: string) { return project === this.#project ? 'result' as const : undefined }
    history() { return this.#history }
    async refusal() { return this.#refusal }
    async lookup() { return this.#receipt }
  }
  const screen: string[] = [], read = () => showAttempt(job.known, new Owner(), status => { screen.push(status) })
  await read()
  void job.start()
  await read()
  assert.deepEqual(screen, ['Did not start', 'Started'])
})

test('a display that fails is not shown again, and a caller that reuses its input changes nothing', async t => {
  const { known, host, attempt } = setup(t)
  let calls = 0
  await assert.rejects(showAttempt(known, host, () => { calls++; throw Error('screen lost') }), /screen lost/)
  assert.equal(calls, 1)
  const reused = structuredClone(known), screen: string[] = []
  const reading = showAttempt(reused, host, status => { screen.push(status) })
  Object.assign(reused, { project: 'Q', history: 'h2' })
  reused.binding.attempt = 'other'
  assert.equal(await reading, 'shown')
  assert.deepEqual([screen, known.binding.attempt], [[admittedOnly], attempt])
})

/** Admitted attempts under these keys. The simulated owner refused each start, except for a key with `open` in it. */
function list(t: TestContext, names: readonly string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'attempts-')), files = ['attempts.db', 'sessions.db'].map(name => join(dir, name)), opened: DatabaseSync[] = []
  t.after(() => { for (const db of opened) if (db.isOpen) db.close(); rmSync(dir, { recursive: true, force: true }) })
  const open = (path: string, readOnly = false) => { const db = new DatabaseSync(path, { readOnly, timeout: 0 }); opened.push(db); return db }
  const [attempts, sessions] = files.map(path => open(path)), ids = new Map<string, string>()
  attempts.exec('PRAGMA synchronous=OFF')
  sessionStore(sessions, 'create')
  // The first reservation creates the table, so an empty project needs one too.
  const reserve = (key: string) => { const made = reserveAttempt({ key, intentDigest: 'first' }, attempts); assert.ok(typeof made === 'object'); ids.set(made.attempt, key); return made.attempt }
  const owner = { history: 'h1' as string | undefined, state: 0, fromStart: true }
  /** The owner notices each admission. */
  function admit(key: string) {
    const attempt = reserve(key)
    assert.deepEqual(reserveAttempt({ key, intentDigest: 'first' }, attempts, { attempt, payload }), { attempt, admitted: true })
    owner.state++
    return attempt
  }
  reserve('none')
  attempts.exec('DELETE FROM attempts')
  for (const name of names) admit(name)
  const asked: string[] = []
  const host: ListHost = {
    viewer: 'V', reservations: open(files[0], true), sessions: open(files[1], true), list: project => project === 'P', access: project => project === 'P' ? 'status' : undefined,
    history: () => owner.history, view: () => ({ state: String(owner.state), fromStart: owner.fromStart }), async lookup() { return undefined },
    async refusal(attempt) {
      const key = ids.get(attempt)!
      asked.push(key)
      return key.includes('open') ? undefined : { ...payload, attempt, intentDigest: 'first', disposition: 'ProvenNonStart', nonStart: 'denied', requestRef: 'q', fenced: 'attempt' }
    },
  }
  const bytes = () => files.map(path => readFileSync(path, 'hex'))
  return {
    attempts, sessions, ids, owner, host, asked, files, admit, reserve,
    /**
     * One request of a caller that keeps the earlier pages. It gives the joined result with keys in place of attempts, and what another
     * process would read of the caller's file. `own` is the page alone.
     */
    async page(saved?: Saved, limit?: number, change: Partial<ListHost> = {}) {
      const before = bytes(), pages: Page[] = [], { mark, kept: earlier } = saved ?? beginPass('P', change.viewer ?? 'V')
      const result = await showOpenAttempts({ project: 'P', limit, mark }, { ...host, ...change }, page => { pages.push(page) })
      assert.deepEqual(bytes(), before, 'a read changed the records')
      if (result === 'withheld') { assert.equal(pages.length, 0); return { withheld: true as const } }
      assert.equal(pages.length, 1)
      const [own] = pages, kept = addPage(earlier, own), { open, complete } = kept
      assert.ok(own.open.length <= (limit ?? 200))
      return { open: open.map(({ attempt }) => ids.get(attempt)), gaps: own.again ? [...kept.gaps, ...own.gaps] : kept.gaps, complete, own, texts: open.map(({ status }) => status),
        earlier: open.filter(one => one.earlier).map(({ attempt }) => ids.get(attempt)), saved: result.next && JSON.parse(JSON.stringify({ mark: result.next, kept })) as Saved }
    },
  }
}
type Saved = ReturnType<typeof beginPass>
const numbers = (count: number) => Array.from({ length: count }, (_, i) => 'k' + String(i).padStart(4, '0'))
const moved = 'the records changed during this pass', unvouched = 'the owner cannot vouch for the records', unread = 'the records cannot be read', damaged = 'a record is unreadable'

test('pages of 200 reach an open start behind a full page, and only the end of the whole pass can be complete', async t => {
  for (const [count, pages] of [[0, 1], [1, 1], [200, 1], [201, 2], [400, 2], [401, 3]]) {
    const job = list(t, numbers(count)), seen: boolean[] = []
    let now = await job.page()
    for (; now.saved; now = await job.page(now.saved)) {
      assert.deepEqual([now.open, now.gaps], [[], []])
      seen.push(now.complete!)
    }
    assert.deepEqual([now.open, now.gaps, now.complete, seen], [[], [], true, Array(pages - 1).fill(false)], String(count))
    // Each owner is asked once, in the order of the keys.
    assert.deepEqual(job.asked, numbers(count))
  }
  const job = list(t, [...numbers(200), 'open']), first = await job.page()
  assert.deepEqual([first.open, first.gaps, first.complete, job.asked.length], [[], [], false, 200])
  const second = await job.page(first.saved)
  assert.deepEqual([second.open, second.texts, second.gaps, second.complete, second.saved], [['open'], [admittedOnly], [], true, undefined])
})

test('an open start of an earlier page stays on a last page that adds nothing, also in another process', async t => {
  const job = list(t, ['a-open', 'b', 'c', 'd']), first = await job.page(undefined, 2)
  assert.deepEqual([first.open, first.complete], [['a-open'], false])
  const last = await job.page(first.saved, 2, { reservations: new DatabaseSync(job.files[0], { readOnly: true }) })
  assert.deepEqual([last.open, last.gaps, last.complete, last.saved, job.asked], [['a-open'], [], true, undefined, ['a-open', 'b', 'c', 'd']])
  // The last records are gone, so the last page is empty. What the first page found stays, and the loss shows.
  job.attempts.exec("DELETE FROM attempts WHERE key>'b'")
  const empty = await job.page(first.saved, 2)
  assert.deepEqual([empty.open, empty.gaps, empty.complete, empty.saved], [['a-open'], [moved], false, undefined])
  // The same request twice finds the same. Only the name of the answer differs.
  const twice = await job.page(first.saved, 2)
  assert.ok(twice.own && empty.own)
  assert.deepEqual({ ...twice, own: { ...twice.own, page: empty.own.page } }, empty)
})

test('an admission during a pass makes it incomplete, and the next pass finds it', async t => {
  for (const [name, settle] of [['a-open', false], ['z-open', false], ['a-settled', true]] as const) {
    const job = list(t, ['b', 'c', 'd']), first = await job.page(undefined, 2)
    job.admit(name)
    const last = await job.page(first.saved, 2)
    assert.deepEqual([last.open, last.gaps, last.complete, last.saved], [[], [moved], false, undefined], name)
    const again = await job.page()
    assert.deepEqual([again.open, again.gaps, again.complete], [settle ? [] : [name], [], true], name)
  }
  // A reservation is no start. Its admission later in the pass counts as a change.
  const job = list(t, ['b', 'c', 'd'])
  job.reserve('a-open')
  assert.deepEqual((await job.page()).open, [])
  const first = await job.page(undefined, 2)
  job.admit('a-open')
  assert.deepEqual((await job.page(first.saved, 2)).gaps, [moved])
  // It also counts while an owner is being asked.
  const late = list(t, ['b', 'c']), pages: Page[] = []
  await showOpenAttempts({ project: 'P', mark: beginPass('P', 'V').mark }, { ...late.host, async refusal(attempt) { if (late.owner.state === 2) late.admit('a-open'); return late.host.refusal(attempt) } }, page => { pages.push(page) })
  assert.deepEqual(pages.map(({ open, gaps, complete }) => [open, gaps, complete]), [[[], [moved], false]])
  // Limit of this reader: if the owner does not notice, the pass looks complete. Only the owner can know.
  const quiet = list(t, ['b', 'c', 'd']), start = await quiet.page(undefined, 2)
  quiet.admit('a-open')
  quiet.owner.state--
  assert.deepEqual([(await quiet.page(start.saved, 2)).complete, (await quiet.page()).open], [true, ['a-open']])
})

test('after a known loss no later pass is complete, and a new history name alone repairs nothing', async t => {
  const job = list(t, ['a-open', 'b', 'c']), first = await job.page(undefined, 2)
  // The older copy never had this admission.
  job.attempts.exec("DELETE FROM attempts WHERE key='a-open'")
  Object.assign(job.owner, { history: 'h2', state: 9, fromStart: false })
  const replaced = await job.page(first.saved, 1)
  assert.deepEqual([replaced.open, replaced.texts, replaced.gaps, replaced.complete], [['a-open'], [unresolved], ['the history was replaced', 'earlier records are missing'], false])
  const end = await job.page(replaced.saved ?? assert.fail('the new records start from the first key'), 1)
  assert.deepEqual([end.open, end.gaps, end.complete], [['a-open'], replaced.gaps, false])
  // A new pass knows nothing of the lost attempt. Only the owner's word keeps it from looking complete.
  const later = await job.page()
  assert.deepEqual([later.open, later.gaps, later.complete], [[], ['earlier records are missing'], false])
  job.owner.fromStart = true
  assert.equal((await job.page()).complete, true)

  // If the new records still hold the attempt, they say what is known now.
  const kept = list(t, ['a-open', 'b', 'c']), start = await kept.page(undefined, 2)
  kept.owner.history = 'h2'
  const again = await kept.page(start.saved)
  assert.deepEqual([again.open, again.texts, again.complete], [['a-open'], [admittedOnly], false])
  const settled = await kept.page(start.saved, 200, { async refusal(attempt) { return { ...payload, attempt, intentDigest: 'first', disposition: 'ProvenNonStart', nonStart: 'denied', requestRef: 'q', fenced: 'attempt' } } })
  // That it is settled now is no news about the old records. Only a check of this attempt clears it.
  assert.deepEqual([settled.own?.open, settled.open, settled.texts, settled.earlier, settled.complete], [[], ['a-open'], [unresolved], ['a-open'], false])
})

test('without the word of the owner nothing is complete, and a failed read loses no place', async t => {
  const job = list(t, ['a-open', 'b', 'c', 'd-open']), first = await job.page(undefined, 2), failed = () => { throw Error('offline') }
  for (const history of [() => undefined, () => ' ', failed]) {
    job.asked.length = 0
    const now = await job.page(first.saved, 2, { history })
    assert.deepEqual([now.open, now.gaps, now.complete, now.own?.again, now.saved?.mark, job.asked], [['a-open'], [unvouched], false, true, first.saved?.mark, []])
  }
  for (const view of [() => undefined, () => ({ state: ' ', fromStart: true }), failed]) {
    const now = await job.page(undefined, 200, { view })
    assert.deepEqual([now.open, now.gaps, now.complete], [['a-open', 'd-open'], [unvouched], false])
  }
  assert.deepEqual((await job.page(undefined, 200, { view: () => ({ state: '1' }) as never })).gaps, ['earlier records are missing'])
  // The view was missing when the pass began, so its end cannot be compared.
  const blind = await job.page(undefined, 2, { view: () => undefined }), blindEnd = await job.page(blind.saved, 2)
  assert.deepEqual([blindEnd.open, blindEnd.gaps, blindEnd.complete], [['a-open', 'd-open'], [unvouched], false])
  // What the owner said in the middle of a pass counts until its end.
  for (const [view, gap] of [[{ state: 'other', fromStart: true }, moved], [{ state: String(job.owner.state), fromStart: false }, 'earlier records are missing']] as const) {
    const middle = await job.page(first.saved, 1, { view: () => view }), after = await job.page(middle.saved, 1)
    assert.deepEqual([middle.gaps, after.gaps, after.complete, after.saved], [[gap], [gap], false, undefined])
  }
  const unseen = await job.page(first.saved, 1, { view: () => undefined }), unseenEnd = await job.page(unseen.saved, 1)
  assert.deepEqual([unseen.own?.again, unseen.gaps, unseenEnd.own?.gaps, unseenEnd.own?.complete, unseenEnd.gaps], [false, [unvouched], [], false, [unvouched]])
  // The name changes while an owner is asked. These answers are read again later.
  let name = 'h1'
  const lost = await job.page(first.saved, 2, { history: () => name, async refusal() { name = 'h2'; return undefined } })
  assert.deepEqual([lost.open, lost.gaps, lost.saved?.mark], [['a-open'], [unvouched], first.saved?.mark])

  const none = new DatabaseSync(':memory:'), busy = job.attempts, closed = new DatabaseSync(job.files[0], { readOnly: true })
  t.after(() => none.close())
  closed.close()
  for (const reservations of [none, closed]) {
    const now = await job.page(first.saved, 2, { reservations }), fresh = await job.page(undefined, 2, { reservations })
    assert.deepEqual([now.open, now.gaps, now.complete, now.own?.again, now.saved?.mark], [['a-open'], [unread], false, true, first.saved?.mark])
    assert.deepEqual([fresh.open, fresh.gaps, fresh.complete, !!fresh.saved], [[], [unread], false, true])
  }
  busy.exec('BEGIN EXCLUSIVE')
  assert.deepEqual((await job.page(first.saved, 2)).gaps, [unread])
  busy.exec('ROLLBACK')
  // An open transaction can hold records that nobody has committed.
  busy.exec('BEGIN')
  assert.deepEqual((await job.page(first.saved, 2, { reservations: busy })).gaps, [unread])
  busy.exec('ROLLBACK')
  // After all of this the pass ends as if nothing had failed.
  const end = await job.page(first.saved, 2)
  assert.deepEqual([end.open, end.gaps, end.complete], [['a-open', 'd-open'], [], true])
})

test('one unreadable record is a gap and hides nothing behind it', async t => {
  const other = JSON.stringify([...Object.values(payload), 'more'])
  for (const change of ["binding='{'", "binding='null'", `binding='${other}'`, "binding=''", "intent=' '", "scope='{'", "scope='[1]'", `scope='["T","4","A","more"]'`, "key=''", "key=CAST(x'62ff' AS TEXT)||char(0)"]) {
    const job = list(t, ['a', 'b', 'c-open', 'd'])
    job.attempts.exec(`UPDATE attempts SET ${change} WHERE key='b'`)
    let now = await job.page(undefined, 1)
    for (let i = 0; now.saved && i < 9; i++) now = await job.page(now.saved, 1)
    assert.deepEqual([now.open, now.gaps, now.complete, now.saved], [['c-open'], [damaged], false, undefined], change)
  }
  // The attempt of this record is readable, and this viewer may not see it. So its damage stays unsaid.
  const job = list(t, ['a', 'b']), secret = [...job.ids].find(([, key]) => key === 'b')![0]
  job.attempts.exec("UPDATE attempts SET binding='{' WHERE key='b'")
  const now = await job.page(undefined, 200, { access: (_, attempt) => attempt === secret ? undefined : 'status' })
  assert.deepEqual([now.open, now.gaps, now.complete], [[], [], true])
  // The smallest keys, and keys that are no plain text, are neither skipped nor read twice.
  const odd = ['\u0001open', ' open', 'a\u00e9open', 'a\uffffopen', 'a\u{1f600}open', "a'open"], strange = list(t, odd)
  let page = await strange.page(undefined, 1)
  for (let i = 0; page.saved && i < 9; i++) page = await strange.page(page.saved, 1)
  assert.deepEqual([page.open, page.complete], [[...odd].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))), true])
})

test('a viewer gets nothing about records that it may not see, and access counts again before delivery', async t => {
  const job = list(t, ['a-open', 'b', 'c-open']), first = await job.page(undefined, 2), idOf = (key: string) => [...job.ids].find(([, one]) => one === key)![0]
  const none = new DatabaseSync(':memory:'), empty = list(t, [])
  t.after(() => none.close())
  for (const list of [() => false, () => { throw Error('offline') }, (() => 'yes') as never, (() => Promise.resolve(true)) as never]) {
    let questions = 0
    const count = () => { questions++; return undefined }
    for (const change of [{}, { reservations: none }, { reservations: empty.host.reservations }, { history: count, view: count, access: count }])
      for (const mark of [undefined, first.saved]) assert.deepEqual(await job.page(mark, 2, { ...change, list }), { withheld: true })
    assert.equal(questions, 0)
  }
  // The list ends while an owner is asked.
  let allowed = true
  assert.deepEqual(await job.page(undefined, 200, { list: () => allowed, async refusal() { allowed = false; return undefined } }), { withheld: true })
  // One attempt is hidden from the start. Nothing says that there is one.
  const hidden = await job.page(undefined, 200, { access: (_, attempt) => attempt === idOf('a-open') ? undefined : 'status' })
  assert.deepEqual([hidden.open, hidden.gaps, hidden.complete], [['c-open'], [], true])
  // Access to an attempt of an earlier page ends. That page was delivered, so its caller still has the attempt and must ask before it shows it again.
  const secret = idOf('a-open'), ended = await job.page(first.saved, 1, { access: (_, attempt) => attempt === secret ? undefined : 'status' })
  assert.deepEqual([ended.own?.open.map(one => job.ids.get(one.attempt)), ended.earlier, ended.gaps], [['c-open'], ['a-open'], []])
  const ask = { ...job.host, access: () => undefined }
  assert.equal(await showAttempt(findAttempt('P', secret, ask)!, ask, () => { assert.fail('shown') }), 'withheld')
  // It also ends while another owner is asked, after this attempt was read.
  let open = true
  const during = await job.page(undefined, 200, { access: (_, attempt) => attempt === secret && !open ? undefined : 'status', async refusal(attempt) { if (attempt !== secret) open = false; return job.host.refusal(attempt) } })
  assert.deepEqual(during.open, ['c-open'])
  // What a viewer could not see earlier in the pass is missing at its end, so a change of access is a change of the view.
  const narrow = await job.page(undefined, 2, { access: (_, attempt) => attempt === secret ? undefined : 'status' })
  job.owner.state++
  const wide = await job.page(narrow.saved, 2)
  assert.deepEqual([wide.open, wide.gaps, wide.complete], [['c-open'], [moved], false])
  const generations: unknown[] = []
  const scoped = setup(t), pages: Page[] = []
  await showOpenAttempts({ project: 'P', mark: beginPass('P', 'V').mark }, { ...scoped.host, viewer: 'V', list: () => true, view: () => ({ state: '1', fromStart: true }), access(...call) { generations.push(call); return 'status' } }, page => { pages.push(page) })
  assert.deepEqual(pages, [{ pass: pages[0].pass, page: pages[0].page, open: [{ attempt: scoped.attempt, coordinated: scope, status: admittedOnly }], gaps: [], again: false, complete: true }])
  assert.deepEqual([...new Set(generations.map(call => JSON.stringify(call)))], [JSON.stringify(['P', scoped.attempt, '4'])])
})

test('a wrong limit, a damaged mark or a mark of another project ends the request before any read', async t => {
  const job = list(t, ['a-open', 'b', 'c']), { saved } = await job.page(undefined, 2)
  assert.ok(saved)
  const { mark } = saved
  let questions = 0
  const count = { list() { questions++; return true } }
  for (const limit of [0, -1, 1.5, NaN, Infinity, '2' as never]) await assert.rejects(job.page(undefined, limit, count), /Invalid limit/)
  for (const change of [{ project: 'Q' }, { project: undefined }, { viewer: 'W' }, { viewer: undefined }, { last: 'x' }, { last: 'a1' }, { last: undefined }, { after: 5 }, { history: 5 }, { history: undefined }, { state: 5 }, { after: undefined },
    { pass: undefined }, { page: undefined }, { page: 5 }, { after: undefined, page: undefined }, { gap: false }, { last: undefined, after: undefined, history: undefined }, { last: undefined, after: undefined, history: undefined, state: undefined }])
    await assert.rejects(job.page({ ...saved, mark: { ...mark, ...change } } as never, 2, count), /Not a mark of this project and viewer/, JSON.stringify(change))
  for (const viewer of ['', ' ', undefined as never]) await assert.rejects(job.page(undefined, 2, { ...count, viewer }), /Invalid viewer/)
  assert.equal(questions, 0)
  // The caller's own mark stays as it was, and a display that fails is not shown again.
  const same = structuredClone(mark)
  let calls = 0
  await assert.rejects(showOpenAttempts({ project: 'P', mark }, job.host, () => { calls++; throw Error('screen lost') }), /screen lost/)
  assert.deepEqual([mark, calls], [same, 1])
  const pages: Page[] = [], reading = showOpenAttempts({ project: 'P', mark }, job.host, page => { pages.push(page) })
  const { page } = mark
  Object.assign(mark, { page: 'other', state: 'other' })
  await reading
  assert.deepEqual([pages[0].follows, pages[0].gaps], [page, []])
})

test('a failed question about access is a gap, and a clear no stays silent', async t => {
  const offline = () => { throw Error('offline') }
  const one = list(t, ['open']), failed = await one.page(undefined, 200, { access: offline })
  assert.deepEqual([failed.open, failed.gaps, failed.complete], [[], [unvouched], false])
  const denied = await one.page(undefined, 200, { access: () => undefined })
  assert.deepEqual(denied.own, { pass: denied.own?.pass, page: denied.own?.page, open: [], gaps: [], again: false, complete: true })
  // Only undefined is a no.
  for (const access of [() => 'yes', () => Promise.resolve('status'), () => null, () => false]) assert.deepEqual((await one.page(undefined, 200, { access: access as never })).gaps, [unvouched])
  // It fails for one record, also for a damaged one. The pass goes on, and its end still shows that something may be missing.
  const job = list(t, ['a-open', 'b', 'c-open']), idOf = (key: string) => [...job.ids].find(([, name]) => name === key)![0], secret = idOf('a-open')
  const except = (attempt: string): Partial<ListHost> => ({ access: (_, asked) => asked === attempt ? offline() : 'status' })
  const first = await job.page(undefined, 1, except(secret)), last = await job.page(first.saved)
  assert.deepEqual([first.open, first.gaps, last.open, last.gaps, last.complete], [[], [unvouched], ['c-open'], [unvouched], false])
  // It fails only at the last check before delivery.
  let asked = 0
  const late = await job.page(undefined, 1, { access: () => ++asked > 2 ? offline() : 'status', async refusal() { asked = 2; return undefined } })
  assert.deepEqual([late.open, late.gaps], [[], [unvouched]])
  job.attempts.exec("UPDATE attempts SET binding='{' WHERE key='b'")
  assert.deepEqual((await job.page(undefined, 200, except(idOf('b')))).gaps, [unvouched])
})

test('an attempt of an earlier request is marked as such, and it can be checked again', async t => {
  const job = list(t, ['a-open', 'b', 'c-open']), first = await job.page(undefined, 2), [attempt] = [...job.ids].find(([, key]) => key === 'a-open')!
  assert.deepEqual([first.open, first.earlier], [['a-open'], []])
  // Its owner confirms it between two requests. The old text stays, and the mark says so.
  const host = { ...job.host, async refusal(id: string) { return id === attempt ? { ...payload, attempt, intentDigest: 'first', disposition: 'ProvenNonStart' as const, nonStart: 'denied' as const, requestRef: 'q', fenced: 'attempt' as const } : undefined } }
  const last = await job.page(first.saved, 2, host)
  assert.deepEqual([last.open, last.texts, last.earlier, last.complete], [['a-open', 'c-open'], [admittedOnly, admittedOnly], ['a-open'], true])
  const known = findAttempt('P', attempt, host), screen: string[] = []
  assert.ok(known)
  assert.equal(await showAttempt(known, host, status => { screen.push(status) }), 'shown')
  assert.deepEqual(screen, ['Did not start'])
  // A page that could not be read shows earlier ones only.
  assert.deepEqual((await job.page(first.saved, 2, { history: () => undefined })).earlier, ['a-open'])
  // A page that read the attempt again shows what is known now.
  job.owner.history = 'h2'
  assert.deepEqual((await job.page(first.saved, 1)).earlier, [])
  // What shows is the attempt and its work only. The digests and the key stay with the host.
  await showOpenAttempts({ project: 'P', limit: 2, mark: beginPass('P', 'V').mark }, job.host, page => { assert.deepEqual(page.open, [{ attempt, status: admittedOnly }]) })
  for (const change of [{ history: () => undefined }, { reservations: new DatabaseSync(':memory:') }]) assert.equal(findAttempt('P', attempt, { ...job.host, ...change }), undefined)
  assert.equal(findAttempt('P', 'other', job.host), undefined)
  job.attempts.exec("UPDATE attempts SET binding=NULL")
  assert.equal(findAttempt('P', attempt, job.host), undefined)
})

test('a mark belongs to one viewer', async t => {
  const job = list(t, ['a-open', 'b']), narrow = await job.page(undefined, 1, { access: () => undefined })
  assert.deepEqual([narrow.open, narrow.gaps], [[], []])
  let questions = 0
  await assert.rejects(job.page(narrow.saved, 1, { viewer: 'W', list() { questions++; return true } }), /Not a mark of this project and viewer/)
  assert.equal(questions, 0)
  assert.deepEqual((await job.page(undefined, 1, { viewer: 'W' })).open, ['a-open'])
})

test('each page and its questions stay within the limit, and the mark does not grow with the open attempts', async t => {
  const job = list(t, Array.from({ length: 201 }, (_, i) => 'k' + String(i).padStart(4, '0') + 'open')), questions: number[] = []
  let count = 0
  const counted = { access: () => { count++; return 'status' as const } }
  const first = await job.page(undefined, 200, counted)
  questions.push(count)
  count = 0
  const last = await job.page(first.saved, 200, counted)
  questions.push(count)
  assert.deepEqual([first.own?.open.length, first.complete, last.own?.open.length, last.open?.length, last.complete, job.asked.length], [200, false, 1, 201, true, 201])
  // The last request asks about its own record only, although 200 open ones came before it.
  assert.equal(questions[0], questions[1] * 200)
  const few = list(t, ['k0000open', 'k0001open']), small = await few.page(undefined, 1)
  assert.equal(JSON.stringify(first.saved?.mark).length, JSON.stringify({ ...small.saved?.mark, state: '201' }).length)
})

test('a caller that lost earlier pages cannot take an empty last page for the whole', async t => {
  const job = list(t, ['a-open', 'b', 'c', 'd']), first = await job.page(undefined, 2), last = await job.page(first.saved, 2), missing = 'an earlier page is missing'
  assert.ok(first.own && last.own && first.saved)
  // The pass is complete and its last page is empty. Only together with the first page does it say what waits.
  assert.deepEqual([last.own.follows, last.own.open, last.own.complete, last.open, last.complete], [first.own.page, [], true, ['a-open'], true])
  // Restart without the kept pages, or with a page left out.
  const begun: Kept = { pass: last.own.pass, open: [], gaps: [], complete: false }, joined = addPage(begun, last.own)
  assert.deepEqual([joined.open, joined.gaps, joined.complete], [[], [missing], false])
  const long = ['1', '2', '3'].map((page, i) => ({ ...last.own!, page, follows: i ? String(i) : undefined, complete: i === 2 }))
  assert.equal(long.reduce<Kept>(addPage, begun).complete, true)
  assert.deepEqual(addPage(addPage(begun, long[0]), long[2]).gaps, [missing])
  // The reply was lost after the caller had saved it, so the same page comes twice.
  const twice = addPage(addPage(first.saved.kept, last.own), last.own)
  assert.deepEqual([twice.open.length, twice.gaps, twice.complete], [1, [], true])
  // Joining changes neither input.
  const kept = structuredClone(first.saved.kept), page = structuredClone(last.own)
  addPage(first.saved.kept, last.own)
  assert.deepEqual([first.saved.kept, last.own], [kept, page])
})

test('a page joins only the page that it follows, and a late reply replaces nothing', async t => {
  const missing = 'an earlier page is missing'
  async function ask(job: ReturnType<typeof list>, mark: Mark, limit?: number) {
    const pages: Page[] = [], result = await showOpenAttempts({ project: 'P', mark, limit }, job.host, page => { pages.push(page) })
    assert.ok(typeof result === 'object')
    return { page: pages[0], mark: result.next! }
  }
  const names = (job: ReturnType<typeof list>, { open }: Kept) => open.map(({ attempt }) => job.ids.get(attempt)), begin = () => beginPass('P', 'V')
  // An open attempt comes in while the reply of an older pass is late. That reply arrives before the first page of the newer pass, and after it.
  const late = list(t, ['b']), old = (await ask(late, begin().mark)).page
  late.admit('a-open')
  const { mark, kept } = begin(), { page } = await ask(late, mark)
  assert.deepEqual([old.open, old.complete, kept.open, kept.complete], [[], true, [], false])
  const newer = addPage(kept, page)
  assert.deepEqual([names(late, newer), newer.gaps, newer.complete], [['a-open'], [], true])
  for (const result of [kept, newer]) for (const again of [false, true]) assert.throws(() => addPage(result, { ...old, again }), /another pass/)
  // One mark is used twice with different limits. The page of one request and the mark of the other do not belong together.
  const two = list(t, ['a', 'b', 'c-open', 'd']), pair = begin(), first = await ask(two, pair.mark, 1), short = await ask(two, first.mark, 1), long = await ask(two, first.mark, 2), begun = addPage(pair.kept, first.page)
  const mixed = addPage(addPage(begun, short.page), (await ask(two, long.mark, 2)).page)
  assert.deepEqual([names(two, mixed), mixed.gaps, mixed.complete], [[], [missing], false])
  // Each of the two alone is fine, and so is a second answer for the same place.
  const end = (await ask(two, long.mark, 2)).page
  for (const pages of [[long.page, end], [short.page, long.page, end], [long.page, long.page, end, end]]) {
    const joined = pages.reduce<Kept>(addPage, begun)
    assert.deepEqual([names(two, joined), joined.gaps, joined.complete], [['c-open'], [], true])
  }
  // The first request failed, and two requests begin from its mark. An attempt comes in between them.
  const twice = list(t, ['b', 'c']), start = begin()
  const result = await showOpenAttempts({ project: 'P', mark: start.mark }, { ...twice.host, history: () => undefined }, () => undefined)
  assert.deepEqual(result, { next: start.mark })
  const before = await ask(twice, start.mark, 1)
  twice.admit('a0-open')
  const after = await ask(twice, start.mark, 1), last = await ask(twice, after.mark)
  const wrong = addPage(addPage(start.kept, before.page), last.page), right = addPage(addPage(start.kept, after.page), last.page)
  assert.deepEqual([names(twice, wrong), wrong.gaps, wrong.complete], [[], [missing], false])
  assert.deepEqual([names(twice, right), right.gaps, right.complete], [['a0-open'], [], true])
})

/** Four starts: only admitted, opening saved, confirmed by the owner, and refused by the owner. Two of them are open. */
function four(t: TestContext) {
  const job = list(t, ['a-open', 'b-open', 'c-started', 'd-refused']), idOf = (key: string) => [...job.ids].find(([, name]) => name === key)![0]
  const store = sessionStore(job.sessions), bindingOf = (key: string) => ({ attempt: idOf(key), route: 'local', account: 'A', model: 'M', role: 'worker' })
  for (const [key, session] of [['b-open', undefined], ['c-started', 'S']] as const)
    store.transact(idOf(key), () => ({ result: undefined, save: { binding: bindingOf(key), handle: 'H', ...session && { session }, turns: 0, turnOpen: false, delivered: [] } }))
  const receipt: Receipt = { binding: bindingOf('c-started'), ...payload, session: 'S', turn: 0, disposition: 'Started', events: [] }
  const lookup: Host['lookup'] = async ({ attempt }) => attempt === receipt.binding.attempt ? receipt : undefined
  return { ...job, idOf, receipt, lookup, page: (saved?: Saved, limit?: number, change: Partial<ListHost> = {}) => job.page(saved, limit, { lookup, ...change }),
    /** The saved text is no longer whole, or it is again. */
    damage: (key: string) => { job.sessions.prepare("UPDATE sessions SET state='!'||state WHERE attempt=?").run(idOf(key)) },
    repair: (key: string) => { job.sessions.prepare('UPDATE sessions SET state=substr(state,2) WHERE attempt=?').run(idOf(key)) } }
}
const brief = ({ open, texts, gaps, complete }: { open?: unknown, texts?: unknown, gaps?: unknown, complete?: boolean }) => [open, texts, gaps, complete]
const healthy = [['a-open', 'b-open'], [admittedOnly, opening], [], true], all = ['a-open', 'b-open', 'c-started', 'd-refused']

test('a session store that cannot be read is a gap, and not four open starts', async t => {
  const job = four(t), none = new DatabaseSync(':memory:'), closed = new DatabaseSync(job.files[1], { readOnly: true })
  t.after(() => none.close())
  closed.close()
  assert.deepEqual(brief(await job.page()), healthy)
  for (const [name, sessions] of [['no table', none], ['a closed connection', closed]] as const) {
    const now = await job.page(undefined, 200, { sessions })
    assert.deepEqual([brief(now), now.own?.again, now.saved], [[all, all.map(() => unresolved), [damaged], false], false, undefined], name)
  }
  job.sessions.exec('BEGIN EXCLUSIVE')
  assert.deepEqual(brief(await job.page()), [all, all.map(() => unresolved), [damaged], false])
  job.sessions.exec('ROLLBACK')
  // Missing reservations still end the request, and the next pass is as healthy as before.
  const lost = await job.page(undefined, 200, { reservations: none })
  assert.deepEqual([brief(lost), lost.own?.again], [[[], [], [unread], false], true])
  assert.deepEqual(brief(await job.page()), healthy)
})

test('one damaged session is a gap, and the other starts keep their own text', async t => {
  const job = four(t)
  job.damage('c-started')
  assert.deepEqual(brief(await job.page()), [['a-open', 'b-open', 'c-started'], [admittedOnly, opening, unresolved], [damaged], false])
  job.repair('c-started')
  assert.deepEqual(brief(await job.page()), healthy)
})

test('a session that can be read with an unknown start is a row and no gap', async t => {
  const job = four(t), row = [['a-open', 'b-open', 'c-started'], [admittedOnly, opening, unresolved], [], true]
  const answers: Host['lookup'][] = [async () => undefined, async () => { throw Error('offline') }, async () => ({ ...job.receipt, revision: 'other' })]
  // The owner answers only for the started one, so the others stay as they are.
  for (const answer of answers) assert.deepEqual(brief(await job.page(undefined, 200, { lookup: async (binding, ...rest) => binding.attempt === job.idOf('c-started') ? answer(binding, ...rest) : undefined })), row)
  // Nobody can see from the files that a session is missing.
  job.sessions.prepare('DELETE FROM sessions WHERE attempt=?').run(job.idOf('c-started'))
  const refusal: Host['refusal'] = async attempt => attempt === job.idOf('c-started') ? undefined : job.host.refusal(attempt)
  assert.deepEqual(brief(await job.page(undefined, 200, { refusal })), [['a-open', 'b-open', 'c-started'], [admittedOnly, opening, admittedOnly], [], true])
})

test('a lost session on any page makes the whole pass incomplete, also in another process, and the next pass repairs it', async t => {
  const job = four(t), none = new DatabaseSync(':memory:')
  t.after(() => none.close())
  const early = await job.page(undefined, 2, { sessions: none })
  assert.deepEqual([brief(early), early.own?.again, early.saved?.mark.gap], [[['a-open', 'b-open'], [unresolved, unresolved], [damaged], false], false, true])
  const end = await job.page(early.saved, 2)
  assert.deepEqual([brief(end), end.own?.gaps, end.own?.complete, end.saved], [[['a-open', 'b-open'], [unresolved, unresolved], [damaged], false], [], false, undefined])

  const first = await job.page(undefined, 2), late = await job.page(first.saved, 2, { sessions: none })
  assert.deepEqual([first.gaps, brief(late), late.saved], [[], [all, [admittedOnly, opening, unresolved, unresolved], [damaged], false], undefined])
  assert.deepEqual(brief(await job.page((await job.page(undefined, 2)).saved, 2)), healthy)

  // Another process reads the last page. It knows only the mark.
  const last = (mark?: Mark): Page => JSON.parse(execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', `
    import { DatabaseSync } from 'node:sqlite'
    const { showOpenAttempts } = await import(process.argv[1])
    const [reservations, sessions] = process.argv.slice(2, 4).map(file => new DatabaseSync(file, { readOnly: true })), receipt = JSON.parse(process.argv[5])
    await showOpenAttempts({ project: 'P', limit: 2, mark: JSON.parse(process.argv[4]) }, { viewer: 'V', reservations, sessions, list: () => true, access: () => 'status', history: () => 'h1',
      view: () => ({ state: '${job.owner.state}', fromStart: true }), lookup: async () => receipt, refusal: async () => undefined }, page => { console.log(JSON.stringify(page)) })`,
  new URL('attempt-attention.mts', import.meta.url).href, ...job.files, JSON.stringify(mark), JSON.stringify(job.receipt)], { encoding: 'utf8', timeout: 20_000 }))
  const [sound, broken] = [first, early].map(({ saved }) => { const page = last(saved?.mark); return [page.open.map(({ attempt }) => job.ids.get(attempt)), page.gaps, page.complete, addPage(saved!.kept, page).complete] })
  assert.deepEqual([sound, broken], [[['d-refused'], [], true, true], [['d-refused'], [], false, false]])
})

test('a viewer hears of a lost session only for an attempt that is still on its page', async t => {
  const job = four(t), secret = job.idOf('c-started'), none = new DatabaseSync(':memory:')
  t.after(() => none.close())
  job.damage('c-started')
  const hidden = { access: (_: string, attempt: string) => attempt === secret ? undefined : 'status' as const }
  assert.deepEqual(brief(await job.page(undefined, 200, hidden)), healthy)
  const nothing = await job.page(undefined, 200, { sessions: none, access: () => undefined })
  assert.deepEqual(nothing.own, { pass: nothing.own?.pass, page: nothing.own?.page, open: [], gaps: [], again: false, complete: true })
  // The access ends or fails after the attempt was read, while the owner of the last one is asked.
  for (const [answer, gaps] of [[() => undefined, []], [() => { throw Error('offline') }, [unvouched]]] as const) {
    let read = false
    const now = await job.page(undefined, 200, { access: (_, attempt) => attempt === secret && read ? answer() : 'status', async refusal(attempt) { if (attempt === job.idOf('d-refused')) read = true; return job.host.refusal(attempt) } })
    assert.deepEqual(brief(now), [['a-open', 'b-open'], [admittedOnly, opening], [...gaps], !gaps.length])
  }
})

test('a session read that fails once is a gap only if it leaves the start unresolved', async t => {
  const job = four(t), wrong = { ...job.receipt, revision: 'other' }
  /** Let only the read number `nth` of this session fail. Zero lets none fail. */
  async function once(nth: number, error: object, answer?: Receipt, key = 'c-started') {
    const sessions = new DatabaseSync(job.files[1], { readOnly: true, timeout: 50 }), { get } = StatementSync.prototype
    let reads = 0
    // Only the session is looked up by nothing but the attempt. The reader can use a connection of its own, so this stands before all of them.
    const mock = t.mock.method(StatementSync.prototype, 'get', function (this: StatementSync, ...values: string[]) {
      if (values.length === 1 && values[0] === job.idOf(key) && ++reads === nth) throw Object.assign(Error('failed'), error)
      return get.apply(this, values as never)
    })
    try {
      const { open, texts, gaps, complete } = await job.page(undefined, 200, { sessions, lookup: async ({ attempt }) => attempt === job.idOf(key) ? answer : undefined })
      assert.equal(complete, !gaps!.length)
      return { reads, found: open!.includes(key), text: texts![open!.indexOf(key)], gap: gaps!.length > 0 }
    } finally { mock.mock.restore(); sessions.close() }
  }
  const locked = { errcode: 5 }
  for (const [error, answer] of [[locked, job.receipt], [locked, wrong], [{}, job.receipt], [{}, wrong]] as const) {
    const plain = await once(0, error, answer), seen = []
    assert.deepEqual([plain.found, plain.gap], [answer === wrong, false])
    for (let nth = 1; nth <= plain.reads; nth++) seen.push(await once(nth, error, answer))
    // A confirmed start that turns unresolved because of the read never comes without a gap. Runner waits for some locks, and those leave none.
    if (answer === job.receipt) assert.ok(seen.every(one => one.found === one.gap))
    assert.ok(seen.every(one => one.found || !one.gap))
    assert.deepEqual([seen.some(one => one.gap), seen.some(one => !one.gap)], [true, error === locked])
  }
  // The owner knows nothing of an opening that was saved. The reads around the question still agree, so its text holds without a gap.
  const plain = await once(0, {}, undefined, 'b-open'), texts = new Set<unknown>()
  for (let nth = 1; nth <= plain.reads; nth++) {
    const one = await once(nth, {}, undefined, 'b-open')
    assert.equal(one.gap, one.text === unresolved)
    texts.add(one.text)
  }
  assert.deepEqual([plain.text, [...texts].sort()], [opening, [opening, unresolved]])
})
