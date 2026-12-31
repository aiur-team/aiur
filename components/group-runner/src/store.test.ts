import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { reserveAttempt } from './attempt.ts'
import { openSession, type ProgressEvent, type Provider, type Saved, type Store } from './public-session.ts'
import { sessionStore } from './store.ts'

const binding = { attempt: 'local', account: 'unit', route: 'trial', model: 'm', role: 'worker' }
const saved: Saved = { binding, turns: 0, turnOpen: false, delivered: [] }

function fileStore(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'runner-store-'))
  const file = join(folder, 'owner.db')
  const db = new DatabaseSync(file, { timeout: 20 })
  t.after(() => { db.close(); rmSync(folder, { recursive: true, force: true }) })
  return { file, db, store: sessionStore(db, 'create') }
}

async function work(store: Store, attempt: string, grant?: () => boolean, turns = 1) {
  let opens = 0, sends = 0
  const provider: Provider = {
    async open() { opens++; return 'one' },
    async find() { return null },
    async restrict(session, rules) { return { ...rules, session, revision: 'v', role: 'worker', model: 'm' } },
    async deliver() { assert.fail('no guides') },
    async receipts() { return [] },
    async turn(_session, { spent }) { sends++; assert.equal(typeof spent, 'string'); return { output: 'ok' } },
  }
  try {
    const worker = await openSession({
      binding: { ...binding, attempt }, step: 'test', revision: 'v', hosted: false, maxGuideBytes: 0,
      progressIntervalMs: 0, required: [], optional: [], tools: { required: [], permitted: [] },
      limits: { callsPerTurn: 1, turns, deadlineMs: 5000, spendCap: 'test' },
    }, provider, store, () => 1, grant)
    assert.equal(worker.kind, 'ready')
    const reply = await worker.turn('work')
    return { opens, sends, effect: reply.kind === 'stopped' ? reply.reason : reply.kind }
  } catch (error) {
    if ((error as { errcode?: number }).errcode !== 5) throw error
    return { opens, sends, effect: 'busy' }
  }
}

function otherProcess(file: string, mode: '--compete' | '--interrupt-save', attempt = binding.attempt) {
  const child = spawnSync(process.execPath, [import.meta.filename, mode, file, attempt], {
    timeout: 10_000, encoding: 'utf8', env: {}, maxBuffer: 8192,
  })
  assert.ifError(child.error)
  if (mode === '--interrupt-save') {
    assert.equal(child.status, 17, child.stderr)
    return
  }
  assert.equal(child.status, 0, child.stderr)
  return JSON.parse(child.stdout)
}

if (import.meta.main && process.argv[2] === '--compete') {
  const conn = new DatabaseSync(process.argv[3], { timeout: 50 })
  try { console.log(JSON.stringify(await work(sessionStore(conn), process.argv[4]))) }
  finally { conn.close() }
} else if (import.meta.main && process.argv[2] === '--interrupt-save') {
  const conn = new DatabaseSync(process.argv[3])
  conn.function('interrupt', () => process.exit(17))
  conn.exec('CREATE TEMP TRIGGER stop AFTER UPDATE ON main.sessions BEGIN SELECT interrupt(); END')
  sessionStore(conn).transact('local', () => ({ result: true, save: { ...saved, turns: 1 } }))
  assert.fail('did not interrupt the update')
} else {
  for (const options of [{ returnArrays: true }, { readBigInts: true }]) {
    test('statement defaults cannot change session decisions ' + JSON.stringify(options), t => {
      const db = new DatabaseSync(':memory:', options)
      t.after(() => db.close())
      const store = sessionStore(db, 'create')
      store.transact('local', () => ({ result: true, save: saved }))
      assert.deepEqual(store.transact('local', state => ({ result: state })), saved)
    })
  }

  test('observers read committed state even with a stale WAL cursor on the supplied handle', t => {
    const { file, db, store } = fileStore(t)
    db.exec('PRAGMA journal_mode=WAL')
    store.transact('local', () => ({ result: true, save: saved }))
    const reader = new DatabaseSync(file, { readOnly: true })
    const view = sessionStore(reader, 'observe')
    const cursor = reader.prepare('SELECT state FROM sessions').iterate()
    try {
      assert.equal(cursor.next().done, false)
      const updated = { ...saved, turns: 1 }
      store.transact('local', () => ({ result: true, save: updated }))
      assert.deepEqual(view.transact('local', state => ({ result: state })), updated)
    } finally {
      cursor.return?.()
      reader.close()
    }
  })

  test('a process exit during save leaves only the previous decision on disk', t => {
    const { file, store } = fileStore(t)
    store.transact('local', () => ({ result: true, save: saved }))
    otherProcess(file, '--interrupt-save')
    const reader = new DatabaseSync(file)
    try {
      assert.deepEqual(sessionStore(reader).transact('local', state => ({ result: state })), saved)
    } finally { reader.close() }
  })

  test('a corrupt spending value cannot reach a provider on the next turn', async t => {
    const { store, db } = fileStore(t)
    const first = { ...saved, session: 'one', turns: 1, deadlineMs: 5000 }
    const replace = db.prepare('INSERT OR REPLACE INTO sessions VALUES (?, ?)')
    replace.run('local', JSON.stringify({ ...first, spent: 42 }))
    let checked = 0
    await assert.rejects(work(store, 'local', () => { checked++; return true }, 2),
      { message: 'Unreadable saved session' })
    assert.equal(checked, 0)
    replace.run('local', JSON.stringify({ ...first, spent: '42' }))
    assert.deepEqual(await work(store, 'local', undefined, 2), { opens: 0, sends: 1, effect: 'done' })
  })

  test('an unreadable encoding cannot replace the previous session', t => {
    const { db, store } = fileStore(t)
    store.transact('local', () => ({ result: true, save: saved }))
    const missing = { ...saved, toJSON: () => ({}) }
    for (const save of [{ ...saved, delivered: new Array<string>(1) },
      { ...saved, progress: new Array<ProgressEvent>(1) }, missing]) {
      assert.throws(() => store.transact('local', () => ({ result: 'ready', save })),
        { message: 'Unreadable saved session' })
      assert.equal(db.isTransaction, false)
      assert.deepEqual(store.transact('local', state => ({ result: state })), saved)
    }
  })

  test('a damaged row cannot disclose stored text or poison another attempt', t => {
    const { store, db } = fileStore(t)
    db.prepare('INSERT INTO sessions VALUES (?, ?)').run('other', 'invalid saved text')
    store.transact('local', () => ({ result: true, save: saved }))
    assert.throws(() => store.transact('other', () => assert.fail('unexpected decision')),
      { message: 'Unreadable saved session' })
    assert.deepEqual(store.transact('local', state => ({ result: state })), saved)
  })

  test('a silently rejected save cannot report a successful decision', t => {
    const { db, store } = fileStore(t)
    db.exec('CREATE TEMP TRIGGER ignoreSave BEFORE INSERT ON main.sessions BEGIN SELECT RAISE(IGNORE); END')
    assert.throws(() => store.transact('local', () => ({ result: 'ready', save: saved })))
    assert.equal(db.isTransaction, false)
    assert.equal(store.transact('local', state => ({ result: state })), undefined)
  })

  test('a second process cannot read a pending open as a fresh attempt and send again', async t => {
    const { db, file, store } = fileStore(t)
    const intent = { key: 'work', intentDigest: 'test' }
    const reserved = reserveAttempt(intent, db)
    assert(typeof reserved === 'object')
    const { attempt } = reserved
    const payload = { inputHash: 'example', revision: 'v', deadlineMs: 5000, limitRef: 'test' }
    const admission = () => reserveAttempt(intent, db, { attempt, payload })
    assert.deepEqual(admission(), { attempt, admitted: true })
    const compete = () => otherProcess(file, '--compete', attempt)
    let second
    const first = await work(store, attempt, () => {
      second ??= compete()
      return true
    })
    assert.deepEqual(second, { opens: 0, sends: 0, effect: 'busy' })
    assert.deepEqual(first, { opens: 1, sends: 1, effect: 'done' })
    assert.deepEqual(admission(), { attempt, admitted: false })
    assert.deepEqual(compete(), { opens: 0, sends: 0, effect: 'turns' })
    const other = reserveAttempt({ ...intent, key: 'independent' }, db)
    assert(typeof other === 'object' && other.attempt !== attempt)
    assert.deepEqual(reserveAttempt({ ...intent, key: 'independent' }, db, { attempt: other.attempt, payload }),
      { attempt: other.attempt, admitted: true })
  })

  test('a busy commit leaves the prior row and releases the transaction', t => {
    const { file, db, store } = fileStore(t)
    store.transact('local', () => ({ result: 1, save: saved }))
    const reader = new DatabaseSync(file, { readOnly: true })
    try {
      reader.exec('BEGIN')
      reader.prepare('SELECT * FROM sessions').all()
      assert.throws(() => store.transact('local', () => ({ result: 2, save: { ...saved, turns: 1 } })),
        { errcode: 5 })
      assert.equal(db.isTransaction, false)
    } finally { reader.close() }
    assert.deepEqual(store.transact('local', state => ({ result: state })), saved)
    assert.equal(store.transact('local', () => ({ result: 3, save: { ...saved, turns: 1 } })), 3)
  })

  test('a failed or nested decision cannot commit partial changes or drop the outer lock', t => {
    const { db, store } = fileStore(t)
    db.exec('CREATE TABLE observation (attempt TEXT)')
    assert.throws(() => store.transact('local', () => {
      db.exec("INSERT INTO observation VALUES ('local')")
      assert.throws(() => store.transact('local', () => ({ result: 0 })), /transaction/)
      assert.equal(db.isTransaction, true)
      throw Error('incomplete')
    }), /incomplete/)
    assert.equal(db.isTransaction, false)
    assert.deepEqual(db.prepare('SELECT * FROM observation').all(), [])
    assert.equal(store.transact('local', state => ({ result: state })), undefined)
  })

  test('missing history, malformed state and a state for a different attempt are not permission to open', t => {
    const { db, store } = fileStore(t)
    const insert = db.prepare("INSERT OR REPLACE INTO sessions VALUES ('local', ?)")
    let called = 0
    const decide = () => ({ result: ++called })
    assert.throws(() => sessionStore(db, 'create'))
    assert.throws(() => store.transact('other', () => ({ result: 1, save: saved })))
    for (const bad of ['{', 'null', '{}', JSON.stringify({ ...saved, turns: -1 }),
      JSON.stringify({ ...saved, binding: { ...binding, attempt: 'other' } })]) {
      insert.run(bad)
      assert.throws(() => store.transact('local', decide))
      assert.equal(db.isTransaction, false)
    }
    for (const patch of [{ handle: [] }, { retired: 1 }, { deadlineMs: 1.5 }, { usageIntent: {} },
      { binding: { ...binding, funding: 1 } }, { progress: [null] }, { progress: {} }]) {
      insert.run(JSON.stringify({ ...saved, ...patch }))
      assert.throws(() => store.transact('local', decide), { message: 'Unreadable saved session' })
    }
    for (const key of ['', 'a\0b', '\ud800']) assert.throws(() => store.transact(key, decide))
    db.exec('DROP TABLE sessions')
    assert.throws(() => sessionStore(db))
    assert.throws(() => store.transact('local', decide))
    assert.equal(called, 0)
  })
}
