import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { Worker } from 'node:worker_threads'
import { reserveAttempt } from './attempt.ts'
import { recoverAttempt, type Recovery } from './recovery.ts'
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

  test('a fresh observer honors the current lock timeout and reads the committed decision', async t => {
    const { file, store } = fileStore(t)
    store.transact('local', () => ({ result: true, save: saved }))
    const db = new DatabaseSync(file, { readOnly: true, timeout: 2000, returnArrays: true, readBigInts: true })
    const view = sessionStore(db, 'observe')
    const updated = { ...saved, turns: 1 }
    const signal = new Int32Array(new SharedArrayBuffer(4))
    const lock = `
      import { DatabaseSync } from 'node:sqlite'
      import { parentPort, workerData } from 'node:worker_threads'
      const { file, signal, updated } = workerData
      const writer = new DatabaseSync(file)
      try {
        writer.exec('BEGIN EXCLUSIVE')
        writer.prepare('UPDATE sessions SET state=?').run(JSON.stringify(updated))
        parentPort.postMessage('locked')
        if (Atomics.wait(signal, 0, 0, 10000) === 'timed-out') throw Error('Missing reader')
        Atomics.wait(signal, 0, 1, 120)
        writer.exec('COMMIT')
      } finally { writer.close() }
    `
    const writer = new Worker(new URL('data:text/javascript,' + encodeURIComponent(lock)), {
      workerData: { file, signal, updated },
    })
    const exit = once(writer, 'exit')
    let calls = 0
    const read = () => view.transact('local', state => { calls++; return { result: state } })
    try {
      assert.deepEqual(await once(writer, 'message'), ['locked'])
      for (const wait of [0, 10]) {
        db.exec('PRAGMA busy_timeout=' + wait)
        assert.throws(read, { errcode: 5 })
        assert.equal(calls, 0)
      }
      db.exec('PRAGMA busy_timeout=2000')
      Atomics.store(signal, 0, 1)
      Atomics.notify(signal, 0)
      assert.deepEqual(read(), updated)
      assert.equal(calls, 1)
      assert.deepEqual(db.prepare('PRAGMA busy_timeout').get(), [2000n])
      assert.equal(db.isTransaction, false)
      assert.throws(() => view.transact('local', () => ({ result: true, save: saved })), /Read-only/)
      assert.deepEqual(read(), updated)
    } finally {
      Atomics.store(signal, 0, 2)
      Atomics.notify(signal, 0)
      db.close()
      assert.deepEqual(await exit, [0])
    }
  })

  function refusalCase(t: TestContext) {
    const { file, db, store } = fileStore(t)
    const request = { key: 'work', intentDigest: 'test' }
    const reserved = reserveAttempt(request, db)
    assert(typeof reserved === 'object')
    const { attempt } = reserved
    const payload = { inputHash: 'work', revision: 'one', deadlineMs: 1000, limitRef: 'cap' }
    assert.deepEqual(reserveAttempt(request, db, { attempt, payload }), { attempt, admitted: true })
    const handle = new DatabaseSync(file, { readOnly: true, timeout: 2000 })
    t.after(() => handle.close())
    const source: Recovery = {
      reservations: handle, sessions: sessionStore(handle, 'observe'), access: () => 'result',
      async lookup() { assert.fail('no owner receipt') },
      async refusal() {
        return { ...payload, attempt, intentDigest: request.intentDigest, disposition: 'ProvenNonStart',
          nonStart: 'denied', requestRef: 'private', fenced: 'attempt' }
      },
      async cancel() { assert.fail('a read must not cancel') },
    }
    const save = () => store.transact(attempt, () => ({
      result: true, save: { ...saved, binding: { ...binding, attempt } },
    }))
    return { db, file, attempt, save, source, recover: () => recoverAttempt(request.key, 0, source) }
  }

  test('recovery checks access again after a session read can wait', async t => {
    const { attempt, source, save, recover } = refusalCase(t)
    const reader = source.sessions
    let reads = 0, changeAt = 2, lookups = 0
    let after: 'status' | undefined
    source.sessions = { transact(key, decide) {
      const value = reader.transact(key, decide)
      reads++
      return value
    } }
    source.access = () => reads < changeAt ? 'result' : after
    source.lookup = async () => { lookups++; return undefined }
    assert.equal(await recover(), 'uncertain')
    reads = 0
    after = 'status'
    assert.deepEqual(await recover(), { attempt, disposition: 'ProvenNonStart', events: [] })
    save()
    reads = 0
    changeAt = 1
    after = undefined
    assert.equal(await recover(), 'uncertain')
    assert.equal(lookups, 0)
  })

  test('an empty journal cannot authorize an owner read or reverse a status restriction', async t => {
    const { attempt, source, recover } = refusalCase(t)
    const refusal = source.refusal!
    let calls = 0, grants = 0
    source.refusal = id => { calls++; return refusal(id) }
    source.access = () => ++grants === 2 ? undefined : 'result'
    assert.equal(await recover(), 'uncertain')
    assert.equal(calls, 0)
    grants = 0
    source.access = () => ++grants === 2 ? 'status' : 'result'
    assert.deepEqual(await recover(), { attempt, disposition: 'ProvenNonStart', events: [] })
    assert.equal(calls, 1)
  })

  for (const change of ['session', 'admission']) {
    test('the last access check cannot hide a new ' + change, async t => {
      const { db, source, save, recover } = refusalCase(t)
      let checks = 0
      source.access = () => {
        if (++checks === 4) {
          if (change === 'session') save()
          else db.exec("UPDATE attempts SET intent='changed'")
        }
        return 'result'
      }
      assert.equal(await recover(), 'uncertain')
      assert.equal(checks, 4)
    })
  }

  for (const [during, trigger] of [['initial read', 1], ['waiting read', 3], ['final check', 4]] as const) {
    test('an exclusive lock during the ' + during + ' cannot outlive permission', async t => {
      const { file, source, recover } = refusalCase(t)
      const signal = new Int32Array(new SharedArrayBuffer(4))
      const competing = `
        import { DatabaseSync } from 'node:sqlite'
        import { parentPort, workerData } from 'node:worker_threads'
        const { file, signal } = workerData
        const db = new DatabaseSync(file)
        try {
          parentPort.postMessage('ready')
          if (Atomics.wait(signal, 0, 0, 10000) === 'timed-out') throw Error('Missing grant')
          db.exec('BEGIN EXCLUSIVE')
          Atomics.store(signal, 0, 2)
          Atomics.notify(signal, 0)
          Atomics.wait(signal, 0, 2, 150)
          Atomics.store(signal, 0, 3)
          db.exec('COMMIT')
        } finally { db.close() }
      `
      const writer = new Worker(new URL('data:text/javascript,' + encodeURIComponent(competing)), {
        workerData: { file, signal },
      })
      const exit = once(writer, 'exit')
      assert.deepEqual(await once(writer, 'message'), ['ready'])
      let checks = 0, calls = 0
      const refusal = source.refusal!
      source.refusal = id => { calls++; return refusal(id) }
      source.access = () => {
        if (++checks === trigger) {
          Atomics.store(signal, 0, 1)
          Atomics.notify(signal, 0)
          Atomics.wait(signal, 0, 1, 10000)
          return 'result'
        }
        return Atomics.load(signal, 0) === 3 ? undefined : 'result'
      }
      const answer = await recover()
      assert.deepEqual(await exit, [0])
      assert.equal(Atomics.load(signal, 0), 3)
      assert.equal(answer, 'uncertain')
      assert.equal(calls, trigger === 1 ? 0 : 1)
      assert.equal(checks, trigger === 1 ? 2 : 4)
    })
  }

  // One writer connection changes the facts while a separate read-only connection recovers a finished turn.
  function resultCase(t: TestContext, coordinated?: { work: string, generation: string, child: string }) {
    const { file, db, store } = fileStore(t)
    const request = { key: 'work', intentDigest: 'test', coordinated }
    const reserved = reserveAttempt(request, db)
    assert(typeof reserved === 'object')
    const { attempt } = reserved
    const payload = { inputHash: 'work', revision: 'one', deadlineMs: 1000, limitRef: 'cap' }
    const grant = coordinated && { ...coordinated, attempt, owned: true, holdsClear: true, host: true, spend: true }
    assert.deepEqual(reserveAttempt(request, db, { attempt, payload, grant }), { attempt, admitted: true })
    const original = { ...binding, attempt, ...(coordinated && { generation: coordinated.generation }) }
    const event = (cursor: number): ProgressEvent =>
      ({ attempt, eventId: 'e' + cursor, cursor, step: 'build', percent: null, observedMs: cursor })
    const state: Saved = { binding: original, session: 'S', turns: 1, turnOpen: true, delivered: [], progress: [event(1)] }
    const save = (change: Partial<Saved> = {}) =>
      store.transact(attempt, () => ({ result: true, save: { ...state, ...change } }))
    save()
    const handle = new DatabaseSync(file, { readOnly: true, timeout: 2000 })
    t.after(() => handle.close())
    let step = (_at: string) => {}
    const calls = { access: 0, lookup: 0 }
    const asked: string[] = []
    const source: Recovery = {
      reservations: handle, sessions: sessionStore(handle, 'observe'),
      access() { step('access ' + ++calls.access); return 'result' },
      async lookup(_binding, _after, access) {
        calls.lookup++
        asked.push(access)
        step('lookup')
        return { ...payload, binding: original, generation: coordinated?.generation, session: 'S', turn: 1,
          disposition: 'Terminal', exit: 0, answerRef: 'private', events: 'session' }
      },
      async cancel() { assert.fail('a read must not cancel') },
    }
    const recoverWith = (steps: Record<string, () => void>, after = 0) => {
      Object.assign(calls, { access: 0, lookup: 0 })
      step = now => steps[now]?.()
      return recoverAttempt(request.key, after, source)
    }
    const recover = (at = '', change = () => {}, after = 0) => recoverWith({ [at]: change }, after)
    const answer = { attempt, disposition: 'Terminal', exit: 0, answerRef: 'private', events: [event(1)] }
    return { db, file, handle, save, source, recover, recoverWith, calls, asked, answer, original, event }
  }

  // Another thread holds the file for 100 ms after lock(). It commits sql when it lets go.
  async function brieflyLocked(file: string, sql = '') {
    const signal = new Int32Array(new SharedArrayBuffer(4))
    const holder = new Worker(new URL('data:text/javascript,' + encodeURIComponent(`
      import { DatabaseSync } from 'node:sqlite'
      import { parentPort, workerData } from 'node:worker_threads'
      const { file, signal, sql } = workerData
      const db = new DatabaseSync(file)
      parentPort.postMessage('ready')
      Atomics.wait(signal, 0, 0, 10000)
      db.exec('BEGIN EXCLUSIVE;' + sql)
      Atomics.store(signal, 0, 2)
      Atomics.notify(signal, 0)
      Atomics.wait(signal, 0, 2, 100)
      db.exec('COMMIT')
      db.close()
    `)), { workerData: { file, signal, sql } })
    const exit = once(holder, 'exit')
    assert.deepEqual(await once(holder, 'message'), ['ready'])
    return { exit, lock() {
      Atomics.store(signal, 0, 1)
      Atomics.notify(signal, 0)
      Atomics.wait(signal, 0, 1, 10000)
    } }
  }

  const scope = { work: 'T', generation: '4', child: 'A' }
  for (const [at, lookups] of [['access 1', 0], ['access 2', 0], ['lookup', 1], ['access 3', 1]] as const) {
    test('a result needs its original admission and session through ' + at, async t => {
      for (const [change, act] of Object.entries<(c: ReturnType<typeof resultCase>) => void>({
        intent: c => c.db.exec("UPDATE attempts SET intent='changed'"),
        scope: c => c.db.exec(`UPDATE attempts SET scope='["T","4","B"]'`),
        admission: c => c.db.exec("UPDATE attempts SET binding='changed'"),
        'no admission': c => c.db.exec('DELETE FROM attempts'),
        'no session': c => c.db.exec('DELETE FROM sessions'),
        account: c => c.save({ binding: { ...c.original, account: 'other' } }),
        generation: c => c.save({ binding: { ...c.original, generation: '5' } }),
        turn: c => c.save({ turns: 2 }),
        session: c => c.save({ session: 'other' }),
        handle: c => c.save({ handle: 'other' }),
        retired: c => c.save({ retired: true }),
        'host transaction': c => c.handle.exec('BEGIN'),
        'other session store': c => { c.source.sessions = { ...c.source.sessions } },
        'other reservations': c => { c.source.reservations = c.db },
      })) for (const coordinated of [undefined, scope]) {
        // The session is first read after access 1. Until then only the admission and the stores are fixed.
        if (at === 'access 1' && ['account', 'turn', 'session', 'handle', 'retired'].includes(change)) continue
        const c = resultCase(t, coordinated)
        assert.deepEqual(await c.recover(), c.answer)
        assert.equal(await c.recover(at, () => act(c)), 'uncertain', change)
        assert.equal(c.calls.lookup, lookups, change)
      }
    })
  }

  test('a saved generation that contradicts the admission never reaches the owner', async t => {
    for (const coordinated of [undefined, scope]) {
      const c = resultCase(t, coordinated)
      c.save({ binding: { ...c.original, generation: 'other' } })
      assert.equal(await c.recover(), 'uncertain')
      assert.equal(c.calls.lookup, 0)
    }
  })

  for (const [change, patch, allowed] of [
    ['turn', { turns: 2 }], ['session', { session: 'other' }], ['handle', { handle: 'other' }],
    ['retired', { retired: true }], ['account', { binding: { account: 'other' } }],
    ['generation', { binding: { generation: '5' } }],
    ['progress and the end of the turn', { turnOpen: false, progress: [] }, true],
  ] as const) {
    test('a change that was read stays seen after the session is restored: ' + change, async t => {
      const c = resultCase(t, scope)
      const separate = c.file + '.reservations'
      c.db.exec(`VACUUM INTO '${separate}'`)
      const reservations = new DatabaseSync(separate, { readOnly: true, timeout: 2000 })
      t.after(() => reservations.close())
      const next = 'binding' in patch ? { binding: { ...c.original, ...patch.binding } } : patch
      const { state } = c.db.prepare('SELECT state FROM sessions').get() as { state: string }
      const changed = JSON.stringify({ ...JSON.parse(state), ...next })
      const sql = `UPDATE sessions SET state='${changed}'`
      const check = async (steps: Record<string, () => void>, grants: number, lookups: number) => {
        c.save()
        const answer = await c.recoverWith(steps)
        if (allowed) return assert.deepEqual(answer, { ...c.answer, events: [c.event(1)] })
        assert.equal(answer, 'uncertain')
        assert.deepEqual(c.calls, { access: grants, lookup: lookups })
      }
      const alter = () => { c.db.exec(sql) }
      const restore = () => c.save()
      await check({ lookup: alter, 'access 3': restore }, 2, 1)
      // The first check meets a lock. The change is committed when it ends, so the waiting read sees it.
      for (const [at, back, grants, lookups] of [['access 2', 'access 3', 2, 0], ['access 3', 'access 4', 3, 1]] as const) {
        const { exit, lock } = await brieflyLocked(c.file, sql)
        await check({ [at]: lock, [back]: restore }, grants, lookups)
        assert.deepEqual(await exit, [0])
      }
      // The change is visible at once, while only the separate reservations are locked.
      c.source.reservations = reservations
      for (const [at, grants, lookups] of [['access 2', 2, 0], ['access 3', 3, 1]] as const) {
        const { exit, lock } = await brieflyLocked(separate)
        const waiting = c.source.sessions
        let reads = 0
        // Restore between the immediate read and the waiting one.
        c.source.sessions = { transact(key, decide) {
          const from = at === 'access 2' ? 3 : 5
          if (++reads === from) restore()
          return waiting.transact(key, decide)
        } }
        await check({ [at]: () => { alter(); lock() } }, grants, lookups)
        assert.deepEqual(await exit, [0])
        c.source.sessions = waiting
      }
    })
  }

  test('a changed admission that was read stays seen after it is restored', async t => {
    const c = resultCase(t, scope)
    const set = (intent: string) => () => { c.db.exec(`UPDATE attempts SET intent='${intent}'`) }
    assert.equal(await c.recoverWith({ lookup: set('changed'), 'access 3': set('test') }), 'uncertain')
    assert.deepEqual(c.calls, { access: 2, lookup: 1 })
    set('test')()
    const { exit, lock } = await brieflyLocked(c.file, "UPDATE attempts SET intent='changed'")
    assert.equal(await c.recoverWith({ 'access 2': lock, 'access 3': set('test') }), 'uncertain')
    assert.deepEqual(c.calls, { access: 2, lookup: 0 })
    assert.deepEqual(await exit, [0])
    set('test')()
    assert.deepEqual(await c.recover(), c.answer)
  })

  test('only a lock earns another read', async t => {
    const c = resultCase(t)
    const reader = c.source.sessions
    let reads = 0
    c.source.sessions = { transact(key, decide) {
      if (++reads === 2) throw Error('disk failure')
      return reader.transact(key, decide)
    } }
    assert.equal(await c.recover(), 'uncertain')
    assert.deepEqual([reads, c.calls], [2, { access: 2, lookup: 0 }])
  })

  test('progress and the end of a turn may arrive at any point and replay again', async t => {
    for (const at of ['access 1', 'access 2', 'lookup', 'access 3']) {
      const c = resultCase(t, scope)
      const later = { ...c.answer, events: [c.event(1), c.event(2)] }
      const grow = () => c.save({ turnOpen: false, progress: [c.event(1), c.event(2)] })
      assert.deepEqual(await c.recover(at, grow), later, at)
      assert.deepEqual(await c.recover(), later)
      assert.deepEqual(await c.recover(undefined, undefined, 1), { ...later, events: [c.event(2)] })
      c.source.access = () => 'status'
      assert.deepEqual(await c.recover(), { attempt: c.answer.attempt, disposition: 'Terminal', events: [] })
    }
  })

  for (const locked of ['one shared file', 'reopened store', 'sessions', 'reservations']) {
    test('a lock spends one caller wait and then needs a new grant: ' + locked, async t => {
      const c = resultCase(t)
      let { file, handle, db } = c
      if (locked === 'reopened store') {
        handle = new DatabaseSync(file, { timeout: 2000 })
        t.after(() => handle.close())
        Object.assign(c.source, { reservations: handle, sessions: sessionStore(handle) })
      } else if (locked !== 'one shared file') {
        const separate = c.file + '.reservations'
        c.db.exec(`VACUUM INTO '${separate}'`)
        const reservations = new DatabaseSync(separate, { readOnly: true, timeout: 2000 })
        const writer = new DatabaseSync(separate)
        t.after(() => { reservations.close(); writer.close() })
        c.source.reservations = reservations
        if (locked === 'reservations') { file = separate; handle = reservations; db = writer }
        assert.equal(await c.recover('lookup', () => reservations.exec('BEGIN')), 'uncertain')
        reservations.exec('ROLLBACK')
      }
      const setting = () => handle.prepare('PRAGMA busy_timeout').get()
      const before = setting()
      const holdBriefly = () => brieflyLocked(file)
      // An added wait always asks for access again, and that answer decides.
      for (const [at, grants, lookups] of [['access 2', 4, 1], ['lookup', 3, 1], ['access 3', 4, 1]] as const) {
        const { exit, lock } = await holdBriefly()
        assert.deepEqual(await c.recover(at, lock), c.answer, at)
        assert.deepEqual(await exit, [0])
        assert.deepEqual(c.calls, { access: grants, lookup: lookups }, at)
      }
      const allow = c.source.access
      for (const [at, denied, lookups] of [['access 2', 3, 0], ['access 3', 4, 1]] as const) {
        for (const narrowed of [undefined, 'status'] as const) {
          const { exit, lock } = await holdBriefly()
          c.source.access = (...args) => allow(...args) && c.calls.access === denied ? narrowed : 'result'
          const answer = await c.recover(at, lock)
          assert.deepEqual(await exit, [0])
          if (narrowed) assert.deepEqual(answer, { attempt: c.answer.attempt, disposition: 'Terminal', events: [] })
          else assert.deepEqual([answer, c.calls.lookup], ['uncertain', lookups])
          if (narrowed && at === 'access 2') assert.equal(c.asked.at(-1), 'status')
        }
        // The new grant can change the facts as well.
        const { exit, lock } = await holdBriefly()
        c.source.access = (...args) => {
          const grant = allow(...args)
          if (c.calls.access === denied) c.save({ turns: 2 })
          return grant
        }
        assert.equal(await c.recover(at, lock), 'uncertain')
        assert.deepEqual(await exit, [0])
        assert.equal(c.calls.lookup, lookups)
        c.save()
      }
      {
        // A later, wider grant cannot undo a restriction.
        const { exit, lock } = await holdBriefly()
        c.source.access = (...args) => allow(...args) && c.calls.access === 2 ? 'status' : 'result'
        assert.deepEqual(await c.recover('access 2', lock),
          { attempt: c.answer.attempt, disposition: 'Terminal', events: [] })
        assert.deepEqual(await exit, [0])
        assert.equal(c.asked.at(-1), 'status')
      }
      c.source.access = allow
      for (const [wait, limit] of [[0, 1000], [100, 1500]]) {
        handle.exec('PRAGMA busy_timeout=' + wait)
        for (const [at, lookups] of [['access 2', 0], ['lookup', 1], ['access 3', 1]] as const) {
          const started = performance.now()
          assert.equal(await c.recover(at, () => db.exec('BEGIN EXCLUSIVE')), 'uncertain')
          assert(performance.now() - started < limit, 'use the current timeout of the caller')
          assert.equal(c.calls.lookup, lookups)
          db.exec('ROLLBACK')
        }
      }
      handle.exec('PRAGMA busy_timeout=2000')
      assert.deepEqual(await c.recover(), c.answer)
      assert.deepEqual(setting(), before)
    })
  }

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

  const guide = (body: string) => ({ body, digest: createHash('sha256').update(body).digest('hex') })
  const A = guide('role'), B = guide('guide'), C = guide('changed guide'), O = guide('optional')
  const digests = (...guides: { digest: string }[]) => guides.map(({ digest }) => digest).sort()

  /** One attempt with real session and store operations. Each of them opens the file again. The receiver and the clock are simulated. */
  function guided(t: TestContext) {
    const { file, db } = fileStore(t), query = db.prepare("SELECT state FROM sessions WHERE attempt='local'")
    const row = () => JSON.parse(String(query.get()!.state)) as Saved
    const write = (state: object) => db.prepare('UPDATE sessions SET state=?').run(JSON.stringify(state))
    const store: Store = { transact(attempt, decide) {
      const again = new DatabaseSync(file)
      try { return sessionStore(again).transact(attempt, decide) } finally { again.close() }
    } }
    const receipts: Awaited<ReturnType<Provider['receipts']>>[number][] = []
    const f = { sends: 0, lose: false, undo: undefined as 'deadline' | 'receiver' | undefined, counted: undefined as Saved | undefined }
    // Only once the turn is counted and before it is sent.
    const reached = (path: typeof f.undo) => {
      if (f.undo !== path || !query.get() || !row().turnOpen) return false
      f.counted = row()
      return true
    }
    const provider: Provider = {
      get unsupported() { return reached('receiver') ? ['guides' as const] : [] },
      async open() { return 'one' }, async find() { assert.fail('the session is saved') },
      async restrict(session, rules) { return { ...rules, session, revision: 'v', role: 'worker', model: 'm' } },
      async deliver(session, step, { digest }, scope) { receipts.push({ session, step, digest, scope }) },
      async receipts() { return receipts },
      async turn() { f.sends++; if (f.lose) throw Error('no answer'); return { output: 'ok', spent: '1' } },
    }
    const open = (...required: typeof A[]) => openSession({
      binding, step: 'test', revision: 'v', hosted: false, maxGuideBytes: 999, progressIntervalMs: 0, required,
      optional: [{ id: 'o', digest: O.digest, about: 'o', load: async () => O.body }], tools: { required: [], permitted: [] },
      limits: { callsPerTurn: 1, turns: 3, deadlineMs: 5000, spendCap: 'test' },
    }, provider, store, () => reached('deadline') ? 5000 : 1)
    async function ready(...required: typeof A[]) {
      const worker = await open(...required)
      assert.ok(worker.kind === 'ready')
      return worker
    }
    return { f, row, write, store, open, ready }
  }

  test('the guides of the counted turn survive a new opening, and the next turn saves its own', async t => {
    for (const first of [[A, B], [B, A]]) {
      const { f, row, ready } = guided(t), worker = await ready(...first)
      assert.equal(row().turnGuides, undefined)
      // An optional guide is no requirement of the turn.
      assert.equal(await worker.loadOptional('o'), true)
      assert.equal((await worker.turn('one')).kind, 'done')
      const one = { turn: 1, digests: digests(A, B) }
      assert.deepEqual(row().turnGuides, one)
      const again = await ready(A, C)
      // Control: delivered belongs to the new opening. Read as the guides of turn 1 it names a guide that turn 1 never had.
      assert.deepEqual([row().turns, [...row().delivered].sort()], [1, digests(A, C)])
      assert.deepEqual(row().turnGuides, one)
      assert.equal(await again.loadOptional('o'), true)
      assert.deepEqual(row().turnGuides, one)
      assert.equal((await again.turn('two')).kind, 'done')
      assert.deepEqual([row().turns, row().turnGuides, f.sends], [2, { turn: 2, digests: digests(A, C) }, 2])
      // A turn without guides is known to have none.
      assert.equal((await (await ready()).turn('three')).kind, 'done')
      assert.deepEqual([row().turns, row().turnGuides, f.sends], [3, { turn: 3, digests: [] }, 3])
    }
  })

  test('a turn undone before it is sent restores the guides of the turn before it, or their absence', async t => {
    for (const undo of ['deadline', 'receiver'] as const) for (const prior of ['guides', 'older row', 'no turn'] as const) {
      const { f, row, write, store, ready } = guided(t), name = undo + ', ' + prior
      if (prior !== 'no turn') assert.equal((await (await ready(A, B)).turn('one')).kind, 'done')
      if (prior === 'older row') { const { turnGuides, ...older } = row(); write(older) }
      const worker = await ready(A, C), before = row(), sends = f.sends
      f.undo = undo
      assert.deepEqual(await worker.turn('two'), { kind: 'stopped', reason: undo }, name)
      assert.deepEqual(row(), { ...before, retired: undo === 'deadline' }, name)
      assert.equal(row().turnGuides?.turn, prior === 'guides' ? 1 : undefined, name)
      assert.equal(f.sends, sends, name)
      // Control: with only the count taken back, the row names the guides of a turn that was never sent, and no reader takes it.
      assert.deepEqual([f.counted!.turns, f.counted!.turnGuides], [before.turns + 1, { turn: before.turns + 1, digests: digests(A, C) }], name)
      write({ ...f.counted, turns: before.turns })
      assert.throws(() => store.transact('local', () => ({ result: 0 })), { message: 'Unreadable saved session' }, name)
    }
  })

  test('a lost reply keeps the counted turn and its guides, and nothing is sent again', async t => {
    const { f, row, open, ready } = guided(t)
    assert.equal((await (await ready(A, B)).turn('one')).kind, 'done')
    const worker = await ready(A, C)
    f.lose = true
    assert.deepEqual(await worker.turn('two'), { kind: 'uncertain' })
    const lost = row()
    assert.deepEqual([lost.turns, lost.turnOpen, lost.turnGuides, f.sends], [2, true, { turn: 2, digests: digests(A, C) }, 2])
    assert.deepEqual(await open(A, B), { kind: 'uncertain' })
    assert.deepEqual([row(), f.sends], [{ ...lost, retired: true }, 2])
  })

  test('an older row stays readable and gets no guides before its next turn', async t => {
    const { row, write, ready } = guided(t)
    assert.equal((await (await ready(A, B)).turn('one')).kind, 'done')
    const { turnGuides, ...older } = row()
    write(older)
    const worker = await ready(A, B)
    assert.deepEqual([row().turns, 'turnGuides' in row()], [1, false])
    assert.equal((await worker.turn('two')).kind, 'done')
    assert.deepEqual(row().turnGuides, { turn: 2, digests: digests(A, B) })
  })

  test('a malformed guide list is unreadable, and the list of an earlier turn is not', t => {
    const { db, store } = fileStore(t), insert = db.prepare("INSERT OR REPLACE INTO sessions VALUES ('local', ?)")
    const read = (turnGuides: unknown, turns = 2) => {
      insert.run(JSON.stringify({ ...saved, turns, turnGuides }))
      return store.transact('local', state => ({ result: state?.turnGuides }))
    }
    // An older Runner counts turn 2 and leaves the list of turn 1 in place.
    for (const good of [{ turn: 2, digests: ['a', 'b'] }, { turn: 2, digests: [] }, { turn: 1, digests: ['a'] }]) assert.deepEqual(read(good), good)
    for (const bad of [null, [], {}, 'a', { digests: ['a'] }, { turn: 2 }, { turn: 0, digests: [] }, { turn: 1.5, digests: [] }, { turn: '2', digests: [] },
      { turn: 3, digests: ['a'] }, { turn: 2, digests: 'a' }, { turn: 2, digests: { 0: 'a' } }, { turn: 2, digests: [1] }, { turn: 2, digests: [' '] },
      { turn: 2, digests: [null] }, { turn: 2, digests: ['a', 'a'] }]) assert.throws(() => read(bad), { message: 'Unreadable saved session' }, JSON.stringify(bad))
  })
}
