// node --test components/group-runner/examples/recover-report.test.mts
// Recovery, the saved records, the delegate example and SQLite are real. The launch, the worker's owner, the observer and the display are fixtures.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { reserveAttempt } from '../src/attempt.ts'
import { recoverAttempt, type Receipt } from '../src/recovery.ts'
import { retireSession, type Binding } from '../src/session.ts'
import { sessionStore } from '../src/store.ts'
import { reproduceFailure } from './delegate.mts'
import { showReport } from './recover-report.mts'

const text = 'trim: failed\n', digest = createHash('sha256').update(text).digest('hex')
const busy = { code: 'ERR_SQLITE_ERROR', errcode: 5 }
type Provider = Extract<Parameters<typeof reproduceFailure>[2], { kind: 'start' }>['provider']
type Point = 'asked' | 'observe' | 'display'
const changes = ['retire session', 'replace admission'] as const

/** One job whose first caller disappeared during its turn. Its worker finished and wrote the report. */
async function lostCaller(t: TestContext, { files = 2, journal = 'WAL' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'recover-report-')), opened: DatabaseSync[] = []
  t.after(() => {
    for (const db of opened) if (db.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const baseline = join(dir, 'baseline'), snapshot = join(dir, 'snapshot')
  mkdirSync(baseline)
  writeFileSync(join(baseline, 'trim.test.mjs'), 'subject')
  cpSync(baseline, snapshot, { recursive: true })
  const paths = ['admissions.db', files === 1 ? 'admissions.db' : 'sessions.db'].map(name => join(dir, name))
  const open = (path: string, readOnly = false) => {
    const db = new DatabaseSync(path, { readOnly, timeout: 0 })
    opened.push(db)
    return db
  }
  const [admissions, sessions] = paths.map(path => open(path))
  for (const db of [admissions, sessions]) db.exec('PRAGMA journal_mode=' + journal)
  const store = sessionStore(sessions, 'create')
  const job = { key: 'job', revision: 'R', deadlineMs: Date.now() + 60_000, limitRef: 'limit', baseline,
    route: 'local', account: 'A', role: 'worker', model: 'M' }
  let binding!: Binding, launches = 0
  // The launch saves its session, and then its caller is lost. Every later launch would count too.
  const runner = { reserveAttempt, recoverAttempt, sessionStore, async openSession(request: { binding: Binding }) {
    launches++
    binding = request.binding
    store.transact(binding.attempt, () => ({ result: 0, save: { binding, session: 'S', handle: 'H', turns: 1, turnOpen: true, delivered: [] } }))
    throw Error('caller lost')
  } } as Parameters<typeof showReport>[0]
  await reproduceFailure(runner, job, { kind: 'start', provider: {} as Provider, recovery: { reservations: admissions, sessions: store,
    access: () => 'result', async cancel() {}, async lookup() { return undefined } } })
  writeFileSync(join(snapshot, 'report.txt'), text, { mode: 0o600 })
  const { attempt } = binding, answerRef = 'answer'
  const [inputHash] = JSON.parse(String(admissions.prepare('SELECT binding FROM attempts').get()!.binding))
  const payload = { inputHash, revision: job.revision, deadlineMs: job.deadlineMs }
  const receipt: Receipt = { binding, ...payload, limitRef: job.limitRef, session: 'S', turn: 1,
    disposition: 'Terminal', exit: 0, outcome: 'answer', answerRef, outputDigest: digest, events: [] }
  const observation = { attempt, ...payload, turn: 1, test: 'trim', subjectExit: 1, finishedMs: Date.now(), snapshot,
    publication: { attempt, turn: 1, answerRef, digest } }

  const saved = () => JSON.stringify([admissions.prepare('SELECT attempt, intent, binding FROM attempts').all(), sessions.prepare('SELECT state FROM sessions').all()])
  const write = (change: typeof changes[number]) => {
    if (change === 'retire session') retireSession(binding, store)
    else assert.equal(admissions.prepare("UPDATE attempts SET intent='other'").run().changes, 1)
  }
  const host = (at: Partial<Record<Point, () => void>>, facts: { receipt?: Receipt, observation?: typeof observation, granted?(): boolean }) => ({
    reservations: open(paths[0], true), sessions: open(paths[1], true),
    access: () => facts.granted?.() === false ? 'status' as const : 'result' as const,
    async lookup() { at.asked?.(); return 'receipt' in facts ? facts.receipt : receipt },
    observe() { at.observe?.(); return 'observation' in facts ? facts.observation : observation },
  })
  const view = () => {
    const screen: { report: unknown, saved: string }[] = []
    return { screen, show: (at: Partial<Record<Point, () => void>>) => (report: unknown) => { at.display?.(); screen.push({ report, saved: saved() }); return undefined } }
  }
  async function read(at: Partial<Record<Point, () => void>> = {}, facts: Parameters<typeof host>[1] = {}) {
    const { screen, show } = view(), before = saved()
    const result = await showReport(runner, job, host(at, facts), show(at))
    assert.equal(result, screen.length ? 'shown' : 'withheld')
    return screen.map(({ report, saved }) => ({ report, current: saved === before }))
  }
  /** The same read with a guard on the first `count` files only. */
  async function weaker(count: number, at: Partial<Record<Point, () => void>>) {
    const { screen, show } = view(), before = saved(), { lookup, observe, sessions, ...rest } = host(at, {}), guards: DatabaseSync[] = []
    const report = await reproduceFailure(runner, job, { kind: 'recover', observe, recovery: { ...rest, sessions: sessionStore(sessions, 'observe'), async cancel() {},
      async lookup() {
        const reply = await lookup()
        for (const path of paths.slice(0, count)) { const guard = open(path); guards.push(guard); guard.exec('BEGIN IMMEDIATE') }
        return reply
      } } })
    if (report.kind === 'verified') show(at)(report)
    for (const guard of guards) guard.close()
    return screen.map(({ report, saved }) => ({ report, current: saved === before }))
  }
  return { read, weaker, write, saved, receipt, observation, file: (index: number) => open(paths[index]), dir, paths, snapshot, launches: () => launches, report: { kind: 'verified', attempt, digest } }
}

for (const layout of [{ files: 2, journal: 'WAL' }, { files: 2, journal: 'DELETE' }, { files: 1, journal: 'WAL' }, { files: 1, journal: 'DELETE' }]) {
  test(`a second connection cannot change the attempt between the owner's reply and the display (${layout.files} files, ${layout.journal})`, async t => {
    for (const change of changes) {
      for (const point of ['observe', 'display'] as const) {
        const job = await lostCaller(t, layout), before = job.saved()
        let refused = 0
        const screen = await job.read({ [point]() { assert.throws(() => job.write(change), busy); refused++ } })
        assert.deepEqual([screen, refused], [[{ report: job.report, current: true }], 1], `${change} at ${point}`)
        // Both stores are free again after the display.
        job.write(change)
        assert.notEqual(job.saved(), before)
        assert.equal(job.launches(), 1)
      }
      // A slow owner holds up nobody. What changed meanwhile withholds the report.
      const job = await lostCaller(t, layout), before = job.saved()
      assert.deepEqual(await job.read({ asked() { job.write(change) } }), [], change)
      assert.notEqual(job.saved(), before, 'the writer had to wait for the owner')
      assert.equal(job.launches(), 1)
    }
  })
}

test('without a guard, or with one on the admission alone, an old report reaches the screen', async t => {
  for (const point of ['observe', 'display'] as const) {
    for (const guards of [0, 1]) {
      const job = await lostCaller(t)
      assert.deepEqual(await job.weaker(guards, { [point]() { job.write('retire session') } }), [{ report: job.report, current: false }], `${guards} guards, ${point}`)
    }
    const job = await lostCaller(t)
    assert.deepEqual(await job.weaker(2, { [point]() { assert.throws(() => job.write('retire session'), busy) } }), [{ report: job.report, current: true }], '2 guards, ' + point)
  }
})

test('an uncertain source, a busy file or lost access withholds the report, and a failed display frees both stores', async t => {
  const job = await lostCaller(t), before = job.saved(), stable = [{ report: job.report, current: true }]
  const free = () => { for (const index of [0, 1]) { const db = job.file(index); db.exec('BEGIN IMMEDIATE'); db.close() } }
  for (const facts of [{ receipt: undefined }, { receipt: { ...job.receipt, turn: 2 } }, { observation: undefined },
    { observation: { ...job.observation, attempt: 'other' } }]) {
    assert.deepEqual(await job.read({}, facts), [])
    free()
  }
  for (const index of [0, 1]) {
    const writer = job.file(index)
    writer.exec('BEGIN IMMEDIATE')
    assert.deepEqual(await job.read(), [], 'busy file ' + index)
    writer.close()
    free()
  }
  // Access can end during the last reads, or just after them.
  for (const end of [(revoke: () => void) => revoke(), queueMicrotask]) {
    let granted = true
    assert.deepEqual(await job.read({ observe() { end(() => { granted = false }) } }, { granted: () => granted }), [])
    free()
  }
  await assert.rejects(job.read({ display() { throw Error('screen lost') } }), /screen lost/)
  free()
  // Reading again is safe. Nothing was started or saved by any read.
  assert.deepEqual([await job.read(), await job.read(), job.saved(), job.launches()], [stable, stable, before, 1])
})

test('a reader that cannot write the files gets no lock, so it withholds the report', async t => {
  for (const layout of [{ files: 2 }, { files: 1 }, { files: 2, journal: 'DELETE' }]) {
    for (const point of ['observe', 'display'] as const) {
      const job = await lostCaller(t, layout), root = process.geteuid!() === 0
      chmodSync(job.dir, 0o755)
      chmodSync(join(job.snapshot, 'report.txt'), 0o644)
      for (const name of readdirSync(job.dir)) if (name.includes('.db')) chmodSync(join(job.dir, name), 0o444)
      // Root can write every file. The writer keeps the connections that it opened before.
      if (root) process.seteuid!(65534)
      try { assert.deepEqual(await job.read({ [point]() { job.write('retire session') } }), []) }
      finally { if (root) process.seteuid!(0) }
    }
  }
})

test('a store that moved while the owner answered is not created again', async t => {
  const job = await lostCaller(t), [path] = job.paths
  assert.deepEqual(await job.read({ asked() { renameSync(path, path + '.moved') } }), [])
  assert.equal(existsSync(path), false)
})
