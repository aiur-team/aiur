// node --test components/group-runner/examples/attempt-attention.test.mts
// Real: the reservation, the session opener, both saved records in SQLite files, and the admission, session and recovery reads.
// Simulated: the provider, the worker's owner, access, the name of the history and the display. No worker ran.
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { reserveAttempt } from '../src/attempt.ts'
import { recoverAttempt, type AdmissionRefusal, type Receipt } from '../src/recovery.ts'
import { openSession, type Provider, type Run } from '../src/session.ts'
import { sessionStore } from '../src/store.ts'
import { showAttempt, type Host, type Known } from './attempt-attention.mts'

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
