import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { Worker } from 'node:worker_threads'
import { reserveAttempt } from './attempt.ts'
import { openSession, type Provider, type Saved, type Store } from './session.ts'
import { recoverAttempt, type Receipt, type Recovery } from './recovery.ts'

const payload = { inputHash: 'input', revision: 'main-A', deadlineMs: 600_000, limitRef: 'limit-1' }
const scope = { work: 'T', generation: '4', child: 'A' }

// Use the real reservation database across a disconnect. Only the session store and owner are simulated.
function fixture(t: TestContext, local = false, key = 'K') {
  const dir = mkdtempSync(join(tmpdir(), 'recover-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'runs.db')
  const db = new DatabaseSync(path)
  const intent = { key, intentDigest: 'first', coordinated: local ? undefined : scope }
  const saved = reserveAttempt(intent, db)
  assert.equal(typeof saved, 'object')
  if (typeof saved !== 'object') throw Error('reservation failed')
  const { attempt } = saved
  const grant = { ...scope, attempt, owned: true, holdsClear: true, host: true, spend: true }
  assert.deepEqual(reserveAttempt(intent, db, { attempt, grant, payload }), { attempt, admitted: true })
  reserveAttempt({ key: 'not-admitted', intentDigest: 'different' }, db)
  db.close()
  const reservations = new DatabaseSync(path, { readOnly: true })
  t.after(() => reservations.close())
  const binding = { attempt, route: 'cloud', account: 'A', model: 'M', role: 'worker' }
  const session: Saved = { binding, session: 'S', turns: 1, turnOpen: true, delivered: [] }
  const sessions: Store = { transact(id, decide) {
    const row = decide(id === attempt ? structuredClone(session) : undefined)
    assert.equal(row.save, undefined)
    return row.result
  } }
  const event = (cursor: number, percent: number | null) =>
    ({ cursor, eventId: 'e' + cursor, attempt, step: 'build', percent, observedMs: 10 * cursor })
  const correction = { ...event(5, 40), requestId: 'tick-1' }
  const record: Receipt = {
    binding, generation: local ? undefined : scope.generation, ...payload, session: 'S', turn: 1, disposition: 'Started',
    events: [event(4, 60), correction, { ...correction }],
  }
  const calls: string[] = []
  const source: Recovery = {
    reservations, sessions, access: () => 'result',
    async lookup(which) { calls.push(which.attempt); return record },
    async cancel() { calls.push('cancel') },
  }
  return { source, record, session, attempt, calls, correction, event, path }
}

test('cold recovery preserves the original attempt and caller SQLite settings', async t => {
  const { source, path, correction, attempt } = fixture(t)
  for (const returnArrays of [false, true]) for (const readBigInts of [false, true]) {
    const reservations = new DatabaseSync(path, { readOnly: true, returnArrays, readBigInts })
    t.after(() => reservations.close())
    const sample = () => reservations.prepare('SELECT 1 AS n').get()
    const before = sample()
    const recovered = await recoverAttempt('K', 4, { ...source, reservations })
    assert.deepEqual(recovered, { attempt, disposition: 'Started', events: [correction] })
    assert.deepEqual(sample(), before)
  }
})

test('a cold reader resolves the original key and receives a downward correction once', async t => {
  const { source, correction, attempt, calls } = fixture(t)
  const result = await recoverAttempt('K', 4, source)
  assert.notEqual(result, 'uncertain')
  if (result === 'uncertain') return
  assert.deepEqual(result.events, [correction])
  assert.equal(result.attempt, attempt)
  assert.equal(result.disposition, 'Started')
  const again = await recoverAttempt('K', 5, source)
  assert.deepEqual(again, { ...result, events: [] })
  assert.deepEqual(calls, [attempt, attempt])
})

test('the SQLite admission keeps its original bytes across client versions', t => {
  const { source } = fixture(t)
  const saved = source.reservations.prepare('SELECT binding FROM attempts WHERE key = ?').get('K')
  assert.equal(saved?.binding, '["input","main-A",600000,"limit-1"]')
})

test('receipt, initial session and session after lookup must all agree', async t => {
  const { source, session, record } = fixture(t)
  const original = record.binding
  for (const field of ['attempt', 'route', 'account', 'model', 'role'] as const) {
    for (const receiptAlsoChanged of [false, true]) {
      session.binding = { ...original }
      const lookup = async () => {
        session.binding = { ...original, [field]: 'changed' }
        return { ...record, binding: receiptAlsoChanged ? session.binding : original }
      }
      assert.equal(await recoverAttempt('K', 0, { ...source, lookup }), 'uncertain', field)
    }
  }
  session.binding = { ...original }
  assert.notEqual(await recoverAttempt('K', 0, source), 'uncertain')
})

test('lost owner, empty lookup or old turn leaves the original pending, even with a matching handle', async t => {
  const { source, record, session } = fixture(t)
  for (const invalid of [{ stopped: true }, { exit: 0 }, { outcome: 'answer' }]) {
    const lookup = async () => Object.assign({}, record, invalid)
    assert.equal(await recoverAttempt('K', 4, { ...source, lookup }), 'uncertain')
  }
  for (const patch of [{ account: 'B' }, { route: 'local' }, { role: 'reviewer' }, { model: 'new' }, { attempt: 'next' }]) {
    const binding = { ...record.binding, ...patch }
    assert.equal(await recoverAttempt('K', 4, { ...source, lookup: async () => ({ ...record, binding }) }), 'uncertain')
  }
  for (const patch of [{ generation: '3' }, { session: 'new thread' }, { turn: 0 }, { deadlineMs: 900_000 },
    { revision: 'other' }, { inputHash: 'changed' }, { limitRef: 'fresh' }]) {
    assert.equal(await recoverAttempt('K', 4, { ...source, lookup: async () => ({ ...record, ...patch }) }), 'uncertain')
  }
  const missing = { ...source, lookup: async () => undefined }
  assert.deepEqual(await Promise.all([recoverAttempt('K', 4, missing), recoverAttempt('K', 4, missing)]),
    ['uncertain', 'uncertain'])
  assert.equal(await recoverAttempt('K', 4, { ...source, lookup: async () => { throw Error('offline') } }), 'uncertain')
  const delayed = await recoverAttempt('K', 5, source)
  assert.notEqual(delayed, 'uncertain')
  assert.equal(session.turnOpen, true)
  assert.equal(await recoverAttempt('K', 5, { ...source, lookup: async () => {
    session.turns++
    return record
  } }), 'uncertain')
})

test('an untrusted or revoked reader cannot recover a result or trigger a second launch', async t => {
  const { source, record, calls, attempt } = fixture(t)
  for (const cursor of [-1, NaN, 1.2, Number.MAX_SAFE_INTEGER + 1])
    assert.equal(await recoverAttempt('K', cursor, source), 'uncertain')
  assert.equal(await recoverAttempt('other', 0, source), 'uncertain')
  assert.equal(await recoverAttempt('not-admitted', 0, source), 'uncertain')
  assert.equal(await recoverAttempt('K', 0, { ...source, access: () => undefined }), 'uncertain')
  assert.deepEqual(calls, [])
  // The submitting provider cannot grant access. Recheck the trusted reader after the wait.
  let permitted = true
  source.access = (id, gen) => permitted && id === attempt && gen === '4' ? 'result' : undefined
  source.lookup = async () => { permitted = false; return record }
  assert.equal(await recoverAttempt('K', 4, source), 'uncertain')
})

test('only an authorized result reader sees private references, even if permission changes mid-read', async t => {
  const { source, record, attempt } = fixture(t)
  Object.assign(record, { answerRef: 'private', outputDigest: 'artifact', prompt: 'prompt', chat: 'chat' })
  Object.assign(record.events[1], { contents: 'secret' })
  const observed: string[] = []
  source.lookup = async (_, after, access) => { observed.push(access + ':' + after); return record }
  assert.deepEqual(await recoverAttempt('K', 5, { ...source, access: () => 'status' }),
    { attempt, disposition: 'Started', events: [] })
  assert.deepEqual(observed, ['status:5'])
  for (const direction of ['upgrade', 'downgrade']) {
    let before = true
    source.access = () => before === (direction === 'upgrade') ? 'status' : 'result'
    source.lookup = async () => { before = false; return record }
    assert.deepEqual(await recoverAttempt('K', 4, source), { attempt, disposition: 'Started', events: [] })
  }
  source.access = () => 'result'
  const result = await recoverAttempt('K', 4, source)
  assert.equal(/secret|prompt|chat|contents/.test(JSON.stringify(result)), false)
  assert.equal(await recoverAttempt('K', 0, { ...source, access: () => true as never }), 'uncertain')
})

test('conflicting IDs, unordered cursors, malformed estimates and foreign runs are not a replay', async t => {
  const { source, record, correction, event } = fixture(t)
  for (const bad of [event(3, 40), event(5, 100), { ...correction, step: 'other' }, { ...correction, eventId: 'e6' },
    { ...correction, cursor: 6 }, { ...event(6, 50), attempt: 'other' }, event(6, -1), event(6, 101),
    event(6, 1.5), event(5.5, 50), { ...event(6, null), step: ' ' }, { ...event(6, null), observedMs: -1 }]) {
    record.events = [correction, bad]
    assert.equal(await recoverAttempt('K', 4, source), 'uncertain', JSON.stringify(bad))
  }
  record.events = [event(6, null), event(8, 0)]
  const recovered = await recoverAttempt('K', 5, source)
  assert.deepEqual(recovered !== 'uncertain' && recovered.events, record.events)
})

test('a queued create can start late, while a cancellation request is never a stop receipt', async t => {
  const { attempt, session, source, record, calls } = fixture(t)
  session.turns = 0
  session.turnOpen = false
  delete session.session
  record.turn = 0
  record.events = []
  record.disposition = 'Queued'
  delete record.session
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
  record.requestRef = 'opaque'
  const queued = { attempt, disposition: 'Queued', requestRef: 'opaque', events: [] }
  assert.deepEqual(await recoverAttempt('K', 0, source), queued)
  Object.assign(record, { cancelRequested: true })
  assert.deepEqual(await recoverAttempt('K', 0, source), queued)
  record.disposition = 'Started'
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
  record.session = 'original'
  assert.deepEqual(await recoverAttempt('K', 0, source), { ...queued, disposition: 'Started' })
  record.disposition = 'Terminal'
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
  record.stopped = true
  assert.deepEqual(await recoverAttempt('K', 0, source), { ...queued, disposition: 'Terminal' })
  assert.equal(await recoverAttempt('K', 0, { ...source, cancel: undefined as never }), 'uncertain')
  assert.equal(calls.includes('cancel'), false)
  assert.equal(session.session, undefined)
})

test('only explicit non-start distinguishes retryable throttling from denial', async t => {
  const { attempt, session, source, record } = fixture(t)
  record.disposition = 'ProvenNonStart'
  record.nonStart = 'retryable'
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
  session.turns = record.turn = 0
  session.turnOpen = false
  delete session.session
  delete record.session
  record.events = []
  for (const nonStart of ['retryable', 'denied'] as const) {
    record.nonStart = nonStart
    assert.deepEqual(await recoverAttempt('K', 0, source),
      { attempt, disposition: 'ProvenNonStart', nonStart, events: [] })
  }
  delete record.nonStart
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
})

test('answer, independently recorded exit and remaining output arrive at the same cursor', async t => {
  const { attempt, source, record } = fixture(t)
  record.answerRef = 'Q'
  record.outcome = 'answer'
  const answer = { attempt, events: [], disposition: 'Started', outcome: 'answer', answerRef: 'Q' }
  assert.deepEqual(await recoverAttempt('K', 5, source), answer)
  record.disposition = 'Terminal'
  record.exit = 7
  const exited = { ...answer, disposition: 'Terminal', exit: 7 }
  assert.deepEqual(await recoverAttempt('K', 5, source), exited)
  record.outputDigest = 'output'
  Object.assign(record, { verified: true, delivered: true })
  assert.deepEqual(await recoverAttempt('K', 5, source), { ...exited, outputDigest: 'output' })
})

test('a tool limit, turn exception or final answer each describe the loop, never delivery', async t => {
  for (const outcome of ['tool-limit', 'turn-exception', 'answer'] as const) {
    const { attempt, source, record } = fixture(t)
    const detail = outcome === 'answer' ? { answerRef: 'A' } : {}
    Object.assign(record, { disposition: 'Terminal', outcome, exit: 0 }, detail)
    assert.deepEqual(await recoverAttempt('K', 5, source),
      { attempt, events: [], disposition: 'Terminal', exit: 0, outcome, ...detail })
  }
})

test('a changed handle, session or turn during lookup cannot reveal a later result', async t => {
  const { source, record, session } = fixture(t)
  for (const update of [{ retired: true }, { handle: 'new' }, { turns: 2 }, { session: 'S2' }]) {
    const copy = structuredClone(session)
    source.lookup = async () => {
      Object.assign(session, update)
      return { ...record, session: session.session, turn: session.turns, answerRef: 'later' }
    }
    assert.equal(await recoverAttempt('K', 5, source), 'uncertain')
    delete session.retired
    delete session.handle
    Object.assign(session, copy)
  }
})

test('two reconnects, one delivery or loss, each lookup reachable or down (48 histories)', async t => {
  const { source, record, session, attempt, calls } = fixture(t)
  session.turnOpen = false
  session.turns = record.turn = 0
  delete session.session
  record.events = []
  const confirmed = { attempt, disposition: 'Started', events: [] }
  for (const order of ['SAB', 'SBA', 'ASB', 'BSA', 'ABS', 'BAS']) {
    for (const delivered of [true, false]) for (const offline of ['', 'A', 'B', 'AB']) {
      let started = false
      const reads = []
      for (const action of order) {
        if (action === 'S') started = delivered
        else {
          const lookup: Recovery['lookup'] = async binding => {
            calls.push(binding.attempt)
            if (offline.includes(action)) throw Error('offline')
            return started ? record : undefined
          }
          reads.push(recoverAttempt('K', 0, { ...source, lookup }))
        }
      }
      const expected = [...order.replace('S', '')].map(reader =>
        delivered && !offline.includes(reader) && order.indexOf('S') < order.indexOf(reader)
          ? confirmed : 'uncertain')
      assert.deepEqual(await Promise.all(reads), expected, JSON.stringify({ order, delivered, offline }))
      assert.deepEqual(calls.splice(0), [attempt, attempt])
    }
  }
})

test('the real session stays busy on a lost turn even when its receipt becomes readable', async t => {
  const { source, record } = fixture(t)
  let row: Saved | undefined, opens = 0, sends = 0
  let openedAs: Saved['binding'] | undefined
  source.sessions = { transact(_key, decide) {
    const { result, save } = decide(row)
    if (save) row = save
    return result
  } }
  const provider: Provider = {
    async open(binding) { openedAs = binding; opens++; return 'S' },
    async find() { return 'S' },
    async restrict(session) {
      return { session, ...record.binding, revision: record.revision, tools: [], callsPerTurn: 1, uploadApproved: true }
    },
    async receipts() { return [] },
    async deliver() { assert.fail('no guide requested') },
    async turn() { sends++; throw Error('reply lost') },
  }
  const run = {
    binding: { ...record.binding }, revision: record.revision, step: 'build', hosted: true, progressIntervalMs: 0,
    required: [], optional: [], maxGuideBytes: 0, tools: { required: [], permitted: [] },
    limits: { turns: 2, callsPerTurn: 1, deadlineMs: record.deadlineMs, spendCap: record.limitRef },
  }
  const start = () => openSession(run, provider, source.sessions, () => 10)
  const malformed = () => openSession({ ...run, maxGuideBytes: NaN }, provider, source.sessions, () => 10)
  assert.deepEqual(await malformed(), { kind: 'unsupported', unmet: ['guide size'] })
  assert.deepEqual([row, opens, sends], [undefined, 0, 0])
  const opening = start()
  run.binding.account = 'other'
  assert.deepEqual(openedAs, record.binding)
  openedAs.route = 'local'
  const handle = await opening
  assert.equal(handle.kind, 'ready')
  assert.deepEqual(await handle.turn('once'), { kind: 'uncertain' })
  const outstanding = structuredClone(row)
  const conflict = await start()
  assert.equal(conflict.kind, 'conflict')
  assert.deepEqual(conflict.original, record.binding)
  conflict.original.account = 'other'
  assert.deepEqual(row, outstanding, 'a conflicting caller cannot retire or edit a pending turn')
  run.binding = { ...record.binding }
  assert.deepEqual(await malformed(), { kind: 'unsupported', unmet: ['guide size'] })
  assert.deepEqual(row, { ...outstanding, retired: true }, 'retire the sender without clearing an unknown turn')
  assert.equal(await recoverAttempt('K', 0, { ...source, lookup: async () => undefined }), 'uncertain')
  assert.notEqual(await recoverAttempt('K', 0, source), 'uncertain')
  assert.deepEqual(await start(), { kind: 'uncertain' })
  assert.deepEqual(row, { ...outstanding, retired: true }, 'a matching resume retires the handle without clearing the turn')
  assert.deepEqual([opens, sends], [1, 1])
})

test('a standalone reservation needs no grant generation or tracker', async t => {
  const { source, attempt, record } = fixture(t, true)
  assert.deepEqual(await recoverAttempt('K', 5, source), { attempt, disposition: 'Started', events: [] })
  record.generation = 'not local'
  assert.equal(await recoverAttempt('K', 5, source), 'uncertain')
})

test('the owner can prove a worker exited before receiving the final send', async t => {
  const { attempt, source, record, session } = fixture(t)
  session.turns = 2
  record.answerRef = 'previous-turn'
  assert.equal(await recoverAttempt('K', 5, source), 'uncertain')
  record.disposition = 'Terminal'
  record.exit = 1
  assert.deepEqual(await recoverAttempt('K', 5, source), {
    attempt, disposition: 'Terminal', exit: 1, events: [], unconfirmedTurn: 2,
  })
  assert.equal(session.turnOpen, true)
  session.turnOpen = false
  assert.equal(await recoverAttempt('K', 5, source), 'uncertain')
})

test('reported guides are compared only with the ones saved for the same turn', async t => {
  const { attempt, source, record, session, calls } = fixture(t)
  const started = { attempt, disposition: 'Started', events: [] }, known = { ...started, requiredGuides: 'reported' }
  const check = async (guides: unknown, expected: unknown, name: string) => {
    const lookup = async () => Object.assign({}, record, guides !== undefined && { guides })
    assert.deepEqual(await recoverAttempt('K', 5, { ...source, lookup }), expected, name)
    const { disposition } = record
    assert.deepEqual(await recoverAttempt('K', 5, { ...source, lookup, access: () => 'status' }),
      expected === 'uncertain' ? expected : { attempt, disposition, events: [] }, name + ', status')
  }
  const malformed = [null, 'a,b', { 0: 'a', 1: 'b' }, ['a', 'b', 7], ['a', 'b', ' ']]
  session.turnGuides = { turn: 1, digests: ['a', 'b'] }
  session.delivered = ['a', 'c']
  for (const list of [['a', 'b'], ['b', 'a'], ['a', 'optional', 'b']]) await check(list, known, list.join())
  for (const list of [[], ['a'], ['a', 'c'], ...malformed]) await check(list, 'uncertain', JSON.stringify(list))
  await check(undefined, started, 'an older receiver')
  // Another check still decides first. A right list cannot repair a wrong turn.
  record.turn = 2
  await check(['a', 'b'], 'uncertain', 'other turn')
  record.turn = 1

  session.turnGuides = { turn: 1, digests: [] }
  for (const list of [undefined, [], ['c']]) await check(list, started, 'no guide was required')
  for (const list of malformed) await check(list, 'uncertain', 'no guide was required, ' + JSON.stringify(list))

  // Without a list for this turn nothing is compared: an older row, or an older Runner that counted past the saved list.
  for (const turn of [undefined, 1]) {
    session.turns = record.turn = 2
    session.turnGuides = turn ? { turn, digests: ['a', 'b'] } : undefined
    for (const list of [undefined, [], ['a', 'b'], null]) await check(list, started, 'unknown guides')
  }

  // The second send was lost. Its guides say nothing about the first turn, where the worker stopped.
  session.turnGuides = { turn: 2, digests: ['a', 'c'] }
  Object.assign(record, { turn: 1, disposition: 'Terminal', exit: 0 })
  for (const list of [undefined, ['a', 'b'], ['a', 'c'], null])
    await check(list, { ...started, disposition: 'Terminal', exit: 0, unconfirmedTurn: 2 }, 'stopped before the second turn')
  assert.deepEqual(calls, [])
})

test('owner-reported retention bounds distinguish an expired or future cursor from a quiet stream', async t => {
  const { source, record, event } = fixture(t)
  record.events = [event(9, 10)]
  record.window = { from: 7, through: 9 }
  for (const [cursor, gap] of [[4, 'expired'], [99, 'ahead']] as const) {
    const result = await recoverAttempt('K', cursor, source)
    assert.notEqual(result, 'uncertain')
    if (result !== 'uncertain') assert.deepEqual([result.gap, result.events], [gap, []])
  }
  const ok = await recoverAttempt('K', 7, source)
  assert.deepEqual(ok !== 'uncertain' && ok.events, record.events)
  record.window = { from: 10, through: 9 }
  assert.equal(await recoverAttempt('K', 8, source), 'uncertain')
})

test('a session cursor reads only the authenticated generation and never reveals estimates to status readers', async t => {
  const { source, record, session, attempt, event } = fixture(t)
  const local: Recovery = {
    ...source,
    async lookup() { return { ...record, events: 'session' } },
  }
  const first = event(1, 0)
  session.progress = [first]
  assert.equal(await recoverAttempt('K', 0, local), 'uncertain', 'a coordinated report needs its own generation')
  session.binding.generation = scope.generation
  record.binding = { ...session.binding }
  assert.deepEqual(await recoverAttempt('K', 0, local), { attempt, disposition: 'Started', events: [first] })
  assert.deepEqual(await recoverAttempt('K', 2, local), { attempt, disposition: 'Started', events: [], gap: 'ahead' })
  assert.deepEqual(await recoverAttempt('K', 0, { ...local, access: () => 'status' }),
    { attempt, disposition: 'Started', events: [] })
  record.binding.effort = 'changed'
  assert.equal(await recoverAttempt('K', 0, local), 'uncertain')
  record.binding = { ...session.binding }
  session.progress = [{ ...first, attempt: 'another' }]
  assert.equal(await recoverAttempt('K', 0, local), 'uncertain')
})

test('a vanished caller can recover an exact fenced refusal before the first session', async t => {
  for (const local of [false, true]) {
    const { source, attempt, calls } = fixture(t, local)
    source.sessions = { transact: (_, decide) => decide(undefined).result }
    const answer = {
      attempt, intentDigest: 'first', ...payload, ...(local ? {} : { coordinated: scope }),
      disposition: 'ProvenNonStart', nonStart: 'denied', requestRef: 'fence-1', fenced: 'attempt',
    } as const
    const expected = { attempt, disposition: answer.disposition, events: [] }
    assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
    source.refusal = async id => id === attempt ? answer : undefined
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await recoverAttempt('K', 0, source), { ...expected, nonStart: 'denied', requestRef: 'fence-1' })
    }
    source.access = () => 'status'
    assert.deepEqual(await recoverAttempt('K', 0, source), expected)
    assert.deepEqual(calls, [])
  }
})

const competingWriter = `
  import { DatabaseSync } from 'node:sqlite'
  import { parentPort, workerData } from 'node:worker_threads'
  const { path, signal, mode } = workerData
  const db = new DatabaseSync(path)
  try {
    parentPort.postMessage('ready')
    if (Atomics.wait(signal, 0, 0, 10000) === 'timed-out') throw Error('reader never arrived')
    db.exec('BEGIN EXCLUSIVE')
    if (mode === 'changed') db.exec("UPDATE attempts SET intent='changed' WHERE key='K'")
    Atomics.store(signal, 0, 2)
    Atomics.notify(signal, 0)
    if (mode !== 'no wait') Atomics.wait(signal, 0, 2, 100)
    else if (Atomics.wait(signal, 0, 2, 10000) === 'timed-out') throw Error('reader never finished')
    Atomics.store(signal, 0, 3)
    db.exec('COMMIT')
  } finally { db.close() }
`

for (const mode of ['unchanged', 'arrays', 'changed', 'no wait', 'revoked', 'status', 'late session', 'late lock']) {
  test('fresh refusal read honors the caller busy timeout with ' + mode, async t => {
    const { source, attempt, path, calls, session } = fixture(t, true)
    const arrays = mode === 'arrays'
    const timeout = mode === 'no wait' ? 0 : 2000
    const reservations = new DatabaseSync(path, {
      readOnly: true, returnArrays: arrays, readBigInts: arrays, timeout: arrays ? 0 : timeout,
    })
    t.after(() => reservations.close())
    if (arrays) reservations.exec('PRAGMA busy_timeout=2000')
    const setting = () => reservations.prepare('PRAGMA busy_timeout').get()
    const before = setting()
    const signal = new Int32Array(new SharedArrayBuffer(4))
    const lock = () => {
      Atomics.store(signal, 0, 1)
      Atomics.notify(signal, 0)
      assert.notEqual(Atomics.wait(signal, 0, 1, 10000), 'timed-out')
    }
    const changed = () => Atomics.load(signal, 0) === 3
    let exit: Promise<unknown[]> | undefined
    source.access = () => {
      if (mode === 'late lock' && exit && Atomics.load(signal, 0) === 0) lock()
      if (changed() && mode === 'revoked') return undefined
      if (changed() && mode === 'status') return 'status'
      return 'result'
    }
    source.sessions = {
      transact: (_, decide) => decide(changed() && mode === 'late session' ? session : undefined).result,
    }
    source.refusal = async () => {
      const writer = new Worker(new URL('data:text/javascript,' + encodeURIComponent(competingWriter)), {
        workerData: { path, signal, mode },
      })
      exit = once(writer, 'exit')
      assert.deepEqual(await once(writer, 'message'), ['ready'])
      if (mode !== 'late lock') lock()
      return { ...payload, attempt, intentDigest: 'first', disposition: 'ProvenNonStart',
        nonStart: 'denied', requestRef: 'proof', fenced: 'attempt' }
    }
    const result = await recoverAttempt('K', 0, { ...source, reservations }).finally(() => {
      if (mode === 'no wait') {
        Atomics.store(signal, 0, 3)
        Atomics.notify(signal, 0)
      }
    })
    assert.deepEqual(await exit, [0])
    assert.deepEqual(setting(), before)
    assert.deepEqual(calls, [])
    const status = { attempt, disposition: 'ProvenNonStart', events: [] }
    if (mode === 'status') assert.deepEqual(result, status)
    else if (mode === 'unchanged' || mode === 'late lock' || arrays) {
      assert.deepEqual(result, { ...status, nonStart: 'denied', requestRef: 'proof' })
    } else assert.equal(result, 'uncertain')
  })
}

test('a missing session cannot turn a different or ambiguous admission into a refusal', async t => {
  const { source, attempt, session, path, calls } = fixture(t)
  const proof = { attempt, intentDigest: 'first', ...payload, coordinated: scope,
    disposition: 'ProvenNonStart', nonStart: 'retryable', requestRef: 'proof', fenced: 'attempt' } as const
  let live: Saved | undefined
  source.sessions = { transact: (_, decide) => decide(live).result }
  for (const change of [
    { disposition: 'Queued' }, { fenced: false }, { fenced: 'one-send' }, { requestRef: ' ' }, { nonStart: null },
    { attempt: 'other' }, { intentDigest: 'next' }, { limitRef: 'other' }, { inputHash: 'other' },
    { deadlineMs: 50 }, { revision: 'other' }, { session: 'late' }, { exit: 0 }, { turn: 1 },
    { coordinated: undefined }, ...Object.keys(scope).map(k => ({ coordinated: { ...scope, [k]: 'other' } })),
  ]) {
    source.refusal = async () => Object.assign({}, proof, change) as typeof proof
    assert.equal(await recoverAttempt('K', 0, source), 'uncertain', JSON.stringify(change))
  }
  source.refusal = async () => undefined
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
  source.refusal = async () => { throw Error('no connection') }
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
  source.refusal = async () => { live = session; return proof }
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
  live = undefined
  source.refusal = async () => { source.access = () => undefined; return proof }
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
  source.access = () => 'result'
  source.refusal = async () => {
    const db = new DatabaseSync(path)
    try { db.exec("UPDATE attempts SET intent = 'changed' WHERE key = 'K'") } finally { db.close() }
    return proof
  }
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
  assert.deepEqual(calls, [])
})

test('a separate admission reader sees a change while this connection still reads an old page', async t => {
  const { attempt, source, path } = fixture(t)
  const writer = new DatabaseSync(path)
  t.after(() => writer.close())
  writer.exec('PRAGMA journal_mode=WAL')
  const page = source.reservations.prepare('SELECT intent FROM attempts').iterate()
  try {
    assert.equal(page.next().done, false)
    source.sessions = { transact: (_, decide) => decide(undefined).result }
    source.refusal = async () => {
      writer.exec("UPDATE attempts SET intent='changed' WHERE key='K'")
      return { attempt, intentDigest: 'first', ...payload, coordinated: scope,
        disposition: 'ProvenNonStart', nonStart: 'denied', requestRef: 'proof', fenced: 'attempt' }
    }
    assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
  } finally {
    page.return?.(undefined)
  }
})

test('the final grant check cannot replace the admission or add a session unnoticed', async t => {
  for (const change of ['late session', 'new admission', 'replacement reader']) {
    const { attempt, session, source, path } = fixture(t)
    let live: Saved | undefined
    let checks = 0
    source.access = () => {
      if (++checks === 2) {
        if (change === 'late session') live = session
        else if (change === 'replacement reader') source.reservations = fixture(t).source.reservations
        else {
          const writer = new DatabaseSync(path)
          try { writer.exec("UPDATE attempts SET attempt = 'next' WHERE key = 'K'") }
          finally { writer.close() }
        }
      }
      return 'result'
    }
    source.sessions = { transact: (_, decide) => decide(live).result }
    source.refusal = async () => ({ attempt, intentDigest: 'first', ...payload, coordinated: scope,
      disposition: 'ProvenNonStart', nonStart: 'denied', requestRef: 'proof', fenced: 'attempt' })
    assert.equal(await recoverAttempt('K', 0, source), 'uncertain', change)
    assert.equal(checks, 2)
  }
})

test('the cold reader preserves exact valid keys including the replacement character', async t => {
  for (const [key, other] of [['\ufffd', '\ud800'], [' e\u0301 ', 'e\u0301'], ['\u00e9', 'e\u0301'], ['🤝', '\ud83e']]) {
    const { source, calls, attempt } = fixture(t, false, key)
    assert.equal(await recoverAttempt(other, 5, source), 'uncertain')
    assert.deepEqual(calls, [])
    assert.deepEqual(await recoverAttempt(key, 5, source), { attempt, disposition: 'Started', events: [] })
    assert.deepEqual(calls, [attempt])
  }
})

test('a legacy blank intent preserves a known exit but cannot prove a non-start', async t => {
  const { path, source, record, attempt } = fixture(t, true)
  const writer = new DatabaseSync(path)
  try { writer.exec("UPDATE attempts SET intent=' ' WHERE key='K'") }
  finally { writer.close() }
  record.disposition = 'Terminal'
  record.exit = 1
  assert.deepEqual(await recoverAttempt('K', 5, source), { attempt, disposition: 'Terminal', exit: 1, events: [] })
  source.sessions = { transact: (_, decide) => decide(undefined).result }
  source.refusal = async () => ({ attempt, intentDigest: ' ', ...payload,
    disposition: 'ProvenNonStart', nonStart: 'denied', requestRef: 'proof', fenced: 'attempt' })
  assert.equal(await recoverAttempt('K', 0, source), 'uncertain')
})
