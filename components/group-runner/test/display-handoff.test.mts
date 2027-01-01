// A simulated host shows a recovered result. Recovery, the saved admission and session, and SQLite are real.
// The worker's owner, the display and the competing writer are local fixtures.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { reserveAttempt } from '../src/attempt.ts'
import { recoverAttempt } from '../src/recovery.ts'
import { retireSession, type Saved } from '../src/session.ts'
import { sessionStore } from '../src/store.ts'

const payload = { inputHash: 'input', revision: 'main-A', deadlineMs: 600_000, limitRef: 'limit-1' }
const layouts = [1, 2].flatMap(files => ['DELETE', 'WAL'].map(journal => ({ files, journal })))
type Layout = typeof layouts[number]
type Change = 'replace admission' | 'retire session'
type Guard = 'none' | 'admission only' | 'every file'
const changes: Change[] = ['replace admission', 'retire session']

function fixture(t: TestContext, { files, journal }: Layout) {
  const dir = mkdtempSync(join(tmpdir(), 'display-'))
  const opened: DatabaseSync[] = []
  t.after(() => {
    for (const db of opened) if (db.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const open = (path: string, readOnly = false) => {
    const db = new DatabaseSync(path, { readOnly, timeout: 0 })
    opened.push(db)
    return db
  }
  const admissions = join(dir, 'admissions.db'), sessions = files === 1 ? admissions : join(dir, 'sessions.db')
  const admissionWriter = open(admissions), sessionWriter = open(sessions)
  for (const db of [admissionWriter, sessionWriter]) db.exec('PRAGMA journal_mode=' + journal)
  const intent = { key: 'K', intentDigest: 'first' }
  const reserved = reserveAttempt(intent, admissionWriter)
  assert.ok(typeof reserved === 'object')
  const { attempt } = reserved
  assert.deepEqual(reserveAttempt(intent, admissionWriter, { attempt, payload }), { attempt, admitted: true })
  const binding = { attempt, route: 'local', account: 'A', model: 'M', role: 'worker' }
  const writer = sessionStore(sessionWriter, 'create')
  const save: Saved = { binding, session: 'S', turns: 1, turnOpen: false, delivered: [] }
  writer.transact(attempt, () => ({ result: undefined, save }))

  const reader = open(admissions, true), observer = open(sessions, true)
  const saved = () => JSON.stringify([
    reader.prepare('SELECT attempt, binding FROM attempts').all(), observer.prepare('SELECT state FROM sessions').all(),
  ])
  const write = (change: Change) => {
    if (change === 'retire session') return retireSession(binding, writer)
    assert.equal(admissionWriter.prepare("UPDATE attempts SET attempt='replacement' WHERE key='K'").run().changes, 1)
  }

  /** Recover once and show the result. The guard starts after the owner's reply and ends after the display. */
  async function show(guard: Guard, at: { asked?(): void, recovered?(): void, display?(): void } = {}) {
    const guards: DatabaseSync[] = [], view: { answerRef?: string, current: boolean }[] = []
    try {
      const result = await recoverAttempt('K', 0, {
        reservations: reader, sessions: sessionStore(observer, 'observe'), access: () => 'result',
        async cancel() { assert.fail('reading cancelled the worker') },
        async lookup() {
          at.asked?.()
          const reply = { binding, ...payload, session: 'S', turn: 1, disposition: 'Terminal' as const, exit: 0,
            outcome: 'answer' as const, answerRef: 'answer-1', events: 'session' as const }
          const paths = guard === 'none' ? [] : guard === 'admission only' ? [admissions] : new Set([admissions, sessions])
          for (const path of paths) {
            const held = open(path)
            guards.push(held)
            held.exec('BEGIN IMMEDIATE')
          }
          return reply
        },
      })
      const observed = saved()
      at.recovered?.()
      if (result === 'uncertain') return view
      // The display can take time. Its content must still match the saved state when it ends.
      await new Promise(resolve => setImmediate(resolve))
      at.display?.()
      view.push({ answerRef: result.answerRef, current: saved() === observed })
      return view
    } finally {
      // Closing also ends the transaction, even if the display failed.
      for (const held of guards) held.close()
    }
  }
  return { show, write, saved, admissions, sessions, open }
}

const shown = (current: boolean) => [{ answerRef: 'answer-1', current }]
const busy = { code: 'ERR_SQLITE_ERROR', errcode: 5 }

for (const layout of layouts) {
  const name = `${layout.files} file${layout.files === 1 ? '' : 's'}, ${layout.journal}`

  test(`a writer after the final read waits until the result is displayed (${name})`, async t => {
    for (const change of changes) for (const point of ['recovered', 'display'] as const) {
      const host = fixture(t, layout), before = host.saved()
      let blocked = 0
      const view = await host.show('every file', { [point]() {
        assert.throws(() => host.write(change), busy)
        blocked++
      } })
      assert.equal(blocked, 1)
      assert.deepEqual(view, shown(true), `${change} at ${point}`)
      assert.equal(host.saved(), before)
      host.write(change)
      assert.notEqual(host.saved(), before)
    }
  })

  test(`without the guard the same write leaves an old result on display (${name})`, async t => {
    for (const change of changes) for (const point of ['recovered', 'display'] as const) {
      const host = fixture(t, layout)
      assert.deepEqual(await host.show('none', { [point]() { host.write(change) } }), shown(false), `${change} at ${point}`)
    }
  })

  test(`an admission guard covers the session only in the same file (${name})`, async t => {
    const admission = fixture(t, layout)
    assert.deepEqual(await admission.show('admission only', { recovered() {
      assert.throws(() => admission.write('replace admission'), busy)
    } }), shown(true))
    const session = fixture(t, layout)
    const view = await session.show('admission only', { recovered() {
      if (layout.files === 1) assert.throws(() => session.write('retire session'), busy)
      else session.write('retire session')
    } })
    assert.deepEqual(view, shown(layout.files === 1))
  })

  test(`a write during the owner request is not held up and withholds the old result (${name})`, async t => {
    for (const change of changes) {
      const host = fixture(t, layout), before = host.saved()
      assert.deepEqual(await host.show('every file', { asked() { host.write(change) } }), [], change)
      assert.notEqual(host.saved(), before, 'the writer had to wait for the owner')
    }
  })

  test(`a failed display or a busy file releases every guard for the next read (${name})`, async t => {
    const host = fixture(t, layout)
    await assert.rejects(host.show('every file', { display() { throw Error('display lost') } }), /display lost/)
    const other = host.open(host.sessions)
    other.exec('BEGIN IMMEDIATE')
    assert.deepEqual(await host.show('every file'), [])
    other.exec('ROLLBACK')
    assert.deepEqual(await host.show('every file'), shown(true))
    // Each writer gets its lock again, and the next read sees what it saved.
    host.write('retire session')
    assert.deepEqual(await host.show('every file'), shown(true))
    host.write('replace admission')
    assert.deepEqual(await host.show('every file'), [])
  })
}
