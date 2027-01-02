import assert from 'node:assert/strict'
import childProcess, { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs, { chmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { PassThrough } from 'node:stream'
import { setImmediate } from 'node:timers/promises'
import test, { type TestContext } from 'node:test'
import { connection } from '../examples/app-server.mts'
import { reproduceFailure } from '../examples/delegate.mts'
import { collect, unverified } from '../examples/native.mts'
import { balanceChange, creditBalance, existingSetup, readApproval } from '../examples/supervised.mts'
import { reserveAttempt } from './attempt.ts'
import { openSession, type Run, type Saved, type Store } from './public-session.ts'
import { recoverAttempt } from './recovery.ts'
import { codexTurn, type CodexGrant, type CodexHost, type CodexObservation } from './codex.ts'

const key = 'one', prompt = 'Read the synthetic test and report its result.'
const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
const payload = { inputHash: hash('approved job'), revision: 'tested', deadlineMs: 50_000, limitRef: 'included' }
const tools = ['run:trim', 'write:report.txt']

// Shape captured separately from 0.172.0-alpha.2 with a local synthetic responder.
function accepted(id = 'turn') {
  return { turn: { id, rootTurnId: id, items: [], itemsView: 'notLoaded', status: 'inProgress',
    error: null, startedAt: null, completedAt: null, durationMs: null } }
}

function journal(attempt?: string) {
  let saved: Saved | undefined
  const sessions: Store = { transact(id, decide) {
    attempt ??= id
    assert.equal(id, attempt)
    const { save, result } = decide(structuredClone(saved))
    if (save) saved = structuredClone(save)
    return result
  } }
  return { sessions, session: () => saved! }
}

// Real admission, session and recovery. Only the host, native transport and observer are fixtures.
function fixture(t: TestContext, disk = false, issuedMs = 10_000) {
  const root = mkdtempSync(join(tmpdir(), 'runner-codex-'))
  const path = disk ? join(root, 'attempts.db') : ':memory:'
  const db = new DatabaseSync(path)
  t.after(() => {
    if (db.isOpen) db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const admission = { ...payload, deadlineMs: issuedMs + 40_000 }
  const intent = { key, intentDigest: hash(JSON.stringify(admission)) }
  const reserved = reserveAttempt(intent, db)
  assert.ok(typeof reserved === 'object')
  const { attempt } = reserved
  assert.deepEqual(reserveAttempt(intent, db, { attempt, payload: admission }), { attempt, admitted: true })
  const binding = { attempt, route: 'local', account: 'owner', role: 'developer', model: 'test-model', effort: 'high' }
  const run: Run = {
    binding, step: 'reproduce', revision: payload.revision, tools: { required: tools, permitted: tools },
    required: [], optional: [], maxGuideBytes: 0, hosted: false, progressIntervalMs: 0,
    limits: { turns: 1, callsPerTurn: 2, deadlineMs: admission.deadlineMs, spendCap: payload.limitRef },
  }
  const grant: CodexGrant = {
    binding: { ...binding }, ...admission, promptDigest: hash(prompt), threadId: 'thread', sessionId: 'session',
    cwd: '/work', modelProvider: 'openai', historyMode: 'legacy', tools: [...tools], callsPerTurn: 2, exclusive: true,
    fresh: true, durable: true, authorized: true, billing: 'subscription', included: true, paidFallback: false,
  }
  const witness: CodexObservation = {
    binding: { ...binding }, ...admission, threadId: 'thread', turnId: 'turn', exclusive: true, fromStart: true,
    nextCursor: null, finishedMs: issuedMs + 10_000, exit: 0, answerRef: 'publication', outputDigest: hash('independent report'),
  }
  const { sessions, session } = journal(attempt)
  const input = { type: 'userMessage', id: 'item', clientId: '', content: [{ type: 'text', text: prompt, text_elements: [] }] }
  const turn = { id: 'turn', status: 'completed', itemsView: 'full', items: [
    input, { type: 'agentMessage', id: 'message', text: 'Private reply' },
  ] as unknown[] }
  const thread = { id: 'thread', sessionId: 'session', modelProvider: 'openai', model: 'test-model', reasoningEffort: 'high',
    ephemeral: false, historyMode: 'legacy', cwd: '/work', status: { type: 'idle' }, turns: [turn] }
  const calls = { starts: [] as unknown[], reads: [] as unknown[], cancellations: 0 }
  const host: CodexHost = {
    key, reservations: db, sessions, now: () => issuedMs, access: () => 'result',
    grant: id => id === attempt ? grant : undefined,
    async start(method, params) {
      calls.starts.push([method, params])
      input.clientId = params.clientUserMessageId
      throw Error('Lost start response')
    },
    async read(method, params) {
      calls.reads.push([method, params])
      return { thread }
    },
    observe: id => id === attempt ? witness : undefined,
    async cancel() { calls.cancellations++ },
  }
  const { provider, recovery } = codexTurn(host)
  const open = () => openSession(run, provider, sessions, () => issuedMs)
  const submit = async () => {
    const handle = await open()
    assert.equal(handle.kind, 'ready')
    assert.deepEqual(await handle.turn(prompt), { kind: 'uncertain' })
    assert.equal(calls.starts.length, 1)
  }
  return { attempt, db, root, path, host, grant, run, calls, witness, input, thread, turn, open, submit, provider, recovery,
    sessions, session, lookup: () => recoverAttempt(key, 0, recovery) }
}

test('an accepted start with a lost reply can be identified without a second turn or original writer', async t => {
  const { attempt, calls, db, host, input, path, root, session, submit, thread, witness } = fixture(t, true)
  await submit()
  assert.equal(session().turnOpen, true)
  assert.match(input.clientId, /^[\da-f-]{36}$/)
  assert.deepEqual(calls.starts, [['turn/start', {
    threadId: 'thread', clientUserMessageId: input.clientId, input: [{ type: 'text', text: prompt, text_elements: [] }],
    model: 'test-model', effort: 'high',
  }]])
  // Restart the controlled host from an independent snapshot. No writer or in-memory session cache survives.
  const file = join(root, 'evidence.json')
  const snapshot = { saved: session(), thread, witness }
  writeFileSync(file, JSON.stringify(snapshot), { mode: 0o600 })
  db.close()
  const reservations = new DatabaseSync(path, { readOnly: true, returnArrays: true, readBigInts: true })
  t.after(() => reservations.close())
  const evidence = () => JSON.parse(readFileSync(file, 'utf8')) as typeof snapshot
  const { recovery } = codexTurn({
    key, reservations, cancel: host.cancel, access: host.access,
    sessions: { transact: (_, decide) => decide(evidence().saved).result },
    observe: () => evidence().witness,
    async read(method, params) {
      calls.reads.push([method, params])
      return { thread: { ...evidence().thread, status: { type: 'notLoaded' } } }
    },
  })
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await recoverAttempt(key, 0, recovery), { attempt, disposition: 'Terminal', events: [], exit: 0,
      outcome: 'answer', answerRef: 'publication', outputDigest: witness.outputDigest })
  }
  assert.deepEqual(calls.reads, Array(2).fill(['thread/read', { threadId: 'thread', includeTurns: true }]))
  assert.equal(calls.cancellations, 0)
  assert.equal(calls.starts.length, 1)
})

test('the standalone caller requires its own test and publication evidence after a lost reply', async t => {
  const { db, root, path, host, grant, witness, calls, input } = fixture(t, true)
  const baseline = mkdtempSync(join(root, 'baseline-')), snapshot = mkdtempSync(join(root, 'snapshot-'))
  // These are inert files. No tool, shell or subject test is invoked by this controlled observer.
  for (const folder of [baseline, snapshot]) writeFileSync(join(folder, 'trim.test.mjs'), '// fixture')
  const report = 'trim: failed\n', digest = hash(report), answerRef = 'published'
  const { route, model, account, effort, role } = grant.binding
  const subject = { route, model, account, effort, role }
  const job = { ...subject, key: 'repro', baseline, revision: 'fixed', limitRef: 'included', deadlineMs: Date.now() + 30_000 }
  const expected = 'Run trim.test.mjs once. Write only report.txt with the observed test name, a colon, a space, passed or failed, and one LF.'
  const { sessions } = journal()
  // Observe the actual admission at the public boundary. The host approves this one synthetic job.
  let admitted: Parameters<typeof reserveAttempt>[2]
  const runner = { openSession, recoverAttempt, reserveAttempt(...args: Parameters<typeof reserveAttempt>) {
    const result = reserveAttempt(...args)
    if (typeof result === 'object' && result.admitted) admitted = structuredClone(args[2])
    return result
  } }
  const writer = codexTurn({ ...host, key: job.key, sessions, now: Date.now,
    grant: attempt => admitted?.attempt === attempt ? { ...grant, ...admitted.payload,
      binding: { ...subject, attempt }, promptDigest: hash(expected) } : undefined,
    async start(method, params) {
      calls.starts.push(method)
      input.clientId = params.clientUserMessageId
      input.content = params.input
      throw Error('Disconnected')
    },
  })
  const start = () => reproduceFailure(runner, job, { kind: 'start', ...writer })
  const first = await start()
  assert.ok(admitted)
  const { attempt, payload } = admitted
  assert.deepEqual(first, { kind: 'recover', attempt, reason: 'uncertain' })
  assert.deepEqual(await start(), { ...first, reason: 'already admitted' })
  db.close()
  const reservations = new DatabaseSync(path, { readOnly: true })
  t.after(() => reservations.close())
  const finishedMs = Date.now()
  const { recovery } = codexTurn({ ...host, key: job.key, reservations, sessions, grant: undefined, start: undefined,
    observe: () => ({ ...witness, ...payload, binding: { ...subject, attempt }, finishedMs, answerRef, outputDigest: digest }),
  })
  const observation = { ...payload, finishedMs, attempt, snapshot, test: 'trim', subjectExit: 1, turn: 1,
    publication: { attempt, turn: 1, answerRef, digest } }
  const recover = () => reproduceFailure(runner, job, { kind: 'recover', recovery, observe: () => observation })
  assert.deepEqual(await recover(), { kind: 'unverified' })
  writeFileSync(join(snapshot, 'report.txt'), report)
  assert.deepEqual(await recover(), { kind: 'verified', attempt, digest })
  observation.subjectExit = 0
  assert.deepEqual(await recover(), { kind: 'unverified' })
  assert.deepEqual(calls.starts, ['turn/start'])
  assert.equal(calls.cancellations, 0)
})

test('reject a matching label in a partial, steered or substituted thread', async t => {
  const { host, thread, turn, input, calls, submit, lookup } = fixture(t)
  await submit()
  const original = host.read
  const other = { ...input, id: 'second', clientId: 'different' }
  const item = (patch: object) => ({ items: [{ ...input, ...patch }] })
  const invalid = {
    empty: { items: [] }, missing: { items: undefined }, unloaded: { itemsView: 'notLoaded' },
    omitted: { itemsView: undefined }, summary: { itemsView: 'summary' },
    crossed: { id: 'another' }, root: { rootTurnId: 'other' },
    prior: { items: [other, input] }, steered: { items: [input, other] },
    reused: { items: [input, { ...input, id: 'reused' }] }, duplicate: { items: [input, input] },
    compacted: { items: [input, { type: 'contextCompaction', id: 'compact' }] },
    hooked: { items: [input, { type: 'hookPrompt', id: 'injected', text: 'Different task' }] },
    unknownItem: { items: [input, { type: 'futureInput', id: 'another', text: 'Another instruction' }] },
    noId: item({ id: '' }), wrongKind: item({ type: 'agentMessage' }),
    nullId: item({ clientId: null }), mismatch: item({ clientId: input.id }),
    changedText: item({ content: [{ type: 'text', text: prompt + ' ' }] }),
    image: item({ content: [...input.content, { type: 'image', url: 'another' }] }),
    tagged: item({ content: [{ type: 'text', text: prompt, text_elements: [{}] }] }),
    truncated: { items: [input, null] }, failed: { status: 'completed', error: { message: 'broken' } },
    pending: { status: 'inProgress' }, unknown: { status: 'queued' },
    stale: { startedAt: 9 }, late: { completedAt: 21 }, unordered: { startedAt: 20, completedAt: 19 },
    invalidTime: { startedAt: '11' },
  }
  // A label-only lookup really would select the second input.
  assert.equal(invalid.prior.items.find(item => item.clientId === input.clientId)?.id, 'item')
  for (const [why, patch] of Object.entries(invalid)) {
    host.read = async () => ({ thread: { ...thread, turns: [{ ...turn, ...patch }] } })
    assert.equal(await lookup(), 'uncertain', why)
  }
  for (const patch of [
    { id: 'replacement' }, { sessionId: 'replacement' }, { cwd: '/another' }, { modelProvider: 'another' },
    { model: null }, { model: 'different' }, { reasoningEffort: 'low' }, { ephemeral: true },
    { historyMode: undefined }, { historyMode: 'paginated' }, { nextCursor: 'next' }, { turns: [] }, { turns: [turn, turn] },
    { forkedFromId: 'older' }, { parentThreadId: 'another' },
    { status: { type: 'active', activeFlags: [] } }, { status: { type: 'systemError' } }, { status: undefined },
  ]) {
    host.read = async () => ({ thread: { ...thread, ...patch } })
    assert.equal(await lookup(), 'uncertain', JSON.stringify(patch))
  }
  for (const broken of [null, false, [], {}, { thread, nextCursor: 'more' }, { thread, error: 'unavailable' }]) {
    host.read = async () => broken
    assert.equal(await lookup(), 'uncertain')
  }
  host.read = async () => { throw Error('Disconnected') }
  assert.equal(await lookup(), 'uncertain')
  host.read = original
  thread.status.type = 'notLoaded'
  Object.assign(turn, { startedAt: 10, completedAt: 20 })
  assert.notEqual(await lookup(), 'uncertain')
  assert.equal(calls.starts.length, 1)
})

for (const reply of ['lost', 'acknowledged']) {
  test('native times and duration must fit the original window — start reply ' + reply, async t => {
    const { host, calls, input, thread, turn, witness, attempt, submit, lookup } = fixture(t)
    if (reply === 'acknowledged') host.start = async (method, params) => {
      calls.starts.push(method)
      input.clientId = params.clientUserMessageId
      return accepted()
    }
    await submit()
    const read = (times: object) => {
      host.read = async () => ({ thread: { ...thread, turns: [{ ...turn, ...times }] } })
      return lookup()
    }
    const answer = { attempt, disposition: 'Terminal', events: [], exit: 0,
      outcome: 'answer', answerRef: 'publication', outputDigest: witness.outputDigest }
    // The observer bounds the turn to [10_000, 20_000] ms. A reported 10 s can be as late as 10_999 ms.
    const span = { startedAt: 10, completedAt: 20 }
    const same = { startedAt: 10, completedAt: 10 }
    const next = { startedAt: 10, completedAt: 11 }
    for (const times of [
      {}, { startedAt: null, completedAt: null, durationMs: null }, { durationMs: 10_000 }, span,
      { ...span, durationMs: 9_001 }, { ...span, durationMs: 10_000 },
      { ...same, durationMs: 0 }, { ...same, durationMs: 999 },
      { ...next, durationMs: 1 }, { ...next, durationMs: 1_000 }, { ...next, durationMs: 1_999 },
      { startedAt: 19, durationMs: 1_000 }, { startedAt: null, completedAt: 10, durationMs: 999 },
    ]) assert.deepEqual(await read(times), answer, JSON.stringify(times))
    for (const times of [
      { ...span, durationMs: -1 }, { ...span, durationMs: 9_000 }, { ...span, durationMs: 10_001 },
      { ...same, durationMs: 1_000 }, { ...next, durationMs: 0 }, { ...next, durationMs: 2_000 },
      { startedAt: 19, durationMs: 1_001 }, { completedAt: 10, durationMs: 1_000 },
      { startedAt: 10.5 }, { completedAt: false }, { startedAt: null, completedAt: null, durationMs: 10_001 },
      ...['10', false, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1].map(durationMs => ({ durationMs })),
    ]) assert.equal(await read(times), 'uncertain', JSON.stringify(times))
    assert.deepEqual(await read(span), answer)
    host.observe = () => ({ ...witness, exit: undefined, finishedMs: undefined })
    assert.deepEqual(await read({ durationMs: 40_000 }), { attempt, disposition: 'Started', events: [] })
    assert.equal(await read({ durationMs: 40_001 }), 'uncertain')
    assert.equal(calls.starts.length, 1)
  })
}

test('an 80 ms turn can cross a Unix second but cannot exceed the observed 80 ms', async t => {
  const { witness, turn, submit, lookup, calls } = fixture(t, false, 1_800_000_000_950)
  witness.finishedMs = 1_800_000_001_030
  await submit()
  Object.assign(turn, { startedAt: 1_800_000_000, completedAt: 1_800_000_001, durationMs: 81 })
  assert.equal(await lookup(), 'uncertain')
  Object.assign(turn, { durationMs: 80 })
  const result = await lookup()
  assert.ok(result !== 'uncertain' && result.outcome === 'answer')
  assert.equal(calls.starts.length, 1)
})

test('read only the original pending session with its unchanged deadline', async t => {
  const { calls, session, submit, lookup } = fixture(t)
  await submit()
  const saved = structuredClone(session())
  for (const patch of [
    { session: 'other' }, { session: undefined }, { turns: 0 }, { turnOpen: false },
    { deadlineMs: undefined }, { deadlineMs: payload.deadlineMs + 1 },
  ]) {
    Object.assign(session(), saved, patch)
    assert.equal(await lookup(), 'uncertain', JSON.stringify(patch))
    assert.equal(calls.reads.length, 0)
  }
  Object.assign(session(), saved, { retired: true })
  assert.notEqual(await lookup(), 'uncertain')
  assert.equal(calls.reads.length, 1)
  assert.equal(calls.starts.length, 1)
})

test('original binding, admission, history coverage and receipt must agree before history is read', async t => {
  const { host, calls, witness, submit, lookup } = fixture(t)
  await submit()
  for (const field of ['attempt', 'role', 'account', 'model', 'route', 'effort', 'funding', 'generation']) {
    host.observe = () => ({ ...witness, binding: { ...witness.binding, [field]: 'different' } })
    assert.equal(await lookup(), 'uncertain', field)
  }
  for (const patch of [
    { threadId: 'replacement' }, { turnId: '' }, { inputHash: 'other' }, { deadlineMs: payload.deadlineMs + 1 },
    { limitRef: 'other' }, { revision: 'next' }, { fromStart: false }, { exclusive: false },
    { nextCursor: 'more' }, { nextCursor: undefined },
  ]) {
    host.observe = () => ({ ...witness, ...patch }) as CodexObservation
    assert.equal(await lookup(), 'uncertain', JSON.stringify(patch))
  }
  host.observe = () => undefined
  assert.equal(await lookup(), 'uncertain')
  host.observe = () => { throw Error('Unavailable') }
  assert.equal(await lookup(), 'uncertain')
  assert.deepEqual(calls.reads, [])
  host.observe = () => ({ ...witness, turnId: 'another' })
  assert.equal(await lookup(), 'uncertain')
  assert.equal(calls.reads.length, 1)
  assert.equal(calls.starts.length, 1)
})

test('neither a final message nor a cancellation request proves exit or publication', async t => {
  const { recovery, attempt, witness, turn, calls, host, submit, lookup } = fixture(t)
  await submit()
  await recovery.cancel(attempt)
  const status = { attempt, disposition: 'Started', events: [] }
  host.observe = () => ({ ...witness, exit: undefined })
  assert.deepEqual(await lookup(), status)
  turn.status = 'inProgress'
  assert.deepEqual(await lookup(), status)
  turn.status = 'completed'
  for (const patch of [{ exit: 0.5 }, { finishedMs: 9_999 }, { finishedMs: 50_001 }, { finishedMs: undefined }]) {
    host.observe = () => ({ ...witness, ...patch })
    assert.equal(await lookup(), 'uncertain')
  }
  const terminal = { ...status, disposition: 'Terminal', exit: 0 }
  for (const patch of [{ answerRef: undefined }, { outputDigest: 'bad' }, { outputDigest: undefined }]) {
    host.observe = () => ({ ...witness, ...patch })
    assert.deepEqual(await lookup(), terminal)
  }
  for (const state of ['completed', 'failed', 'interrupted']) {
    turn.status = state
    host.observe = () => ({ ...witness, exit: 7 })
    assert.deepEqual(await lookup(), { ...terminal, exit: 7 })
  }
  assert.equal(calls.cancellations, 1)
  assert.equal(calls.starts.length, 1)
})

test('status reveals no prompt, worker, tools or publication, and revocation stops a pending read', async t => {
  const { db, host, attempt, calls, submit, lookup, witness } = fixture(t)
  await submit()
  const record = JSON.stringify(db.prepare('SELECT * FROM codex_turns').all())
  for (const secret of [prompt, 'test-model', 'owner', '/work', 'developer']) assert(!record.includes(secret))
  host.grant = () => { throw Error('No login on a read') }
  host.access = () => undefined
  assert.equal(await lookup(), 'uncertain')
  assert.equal(calls.reads.length, 0)
  host.access = () => 'status'
  assert.deepEqual(await lookup(), { attempt, disposition: 'Terminal', events: [] })
  assert.equal(calls.reads.length, 1)
  host.access = () => 'result'
  host.observe = async () => {
    host.access = () => undefined
    return witness
  }
  assert.equal(await lookup(), 'uncertain')
  assert.equal(calls.reads.length, 1)
  host.access = () => 'result'
  host.observe = () => witness
  const read = host.read
  host.read = async (...args) => {
    host.access = () => 'status'
    return read(...args)
  }
  assert.equal(await lookup(), 'uncertain')
  assert.equal(calls.reads.length, 2)
  assert.equal(calls.starts.length, 1)
  assert.equal(calls.cancellations, 0)
})

test('a reader for a different key cannot request private worker observations', async t => {
  const { host, submit, witness, calls, run, recovery } = fixture(t)
  await submit()
  let observations = 0
  host.observe = () => { observations++; return witness }
  const other = codexTurn({ ...host, key: 'other', grant: undefined, start: undefined })
  assert.equal(await recoverAttempt(key, 0, other.recovery), 'uncertain')
  host.access = () => undefined
  // A JavaScript caller might pass through missing access to the lower-level callback.
  assert.equal(await Reflect.apply(recovery.lookup, recovery, [run.binding, 0, undefined]), undefined)
  assert.equal(observations, 0)
  assert.equal(calls.reads.length, 0)
  assert.equal(calls.starts.length, 1)
})

test('JavaScript hosts need cancellation before opening and at dispatch', async t => {
  const { host, calls, open } = fixture(t)
  const cancel = host.cancel
  for (const invalid of [undefined, false, {}]) {
    Object.assign(host, { cancel: invalid })
    assert.equal((await open()).kind, 'unsupported')
  }
  host.cancel = cancel
  const ready = await open()
  assert.equal(ready.kind, 'ready')
  Object.assign(host, { cancel: undefined })
  assert.deepEqual(await ready.turn(prompt), { kind: 'stopped', reason: 'permissions' })
  assert.equal(calls.starts.length, 0)
})

test('a reader cannot omit or lose the host cancellation path', async t => {
  const { host, calls, submit, lookup } = fixture(t)
  await submit()
  const cancel = host.cancel, read = host.read
  for (const invalid of [undefined, 'cancel', {}]) {
    Object.assign(host, { cancel: invalid })
    assert.equal(await lookup(), 'uncertain')
  }
  assert.equal(calls.reads.length, 0)
  host.cancel = cancel
  host.read = async (...args) => {
    Object.assign(host, { cancel: undefined })
    return read(...args)
  }
  assert.equal(await lookup(), 'uncertain')
  assert.equal(calls.reads.length, 1)
  assert.equal(calls.cancellations, 0)
})

test('a first send requires the original standalone admission and live, included subscription authority', async t => {
  const { calls, host, grant, open, db } = fixture(t)
  for (const patch of [
    { authorized: false }, { fresh: false }, { exclusive: false }, { durable: false },
    { historyMode: 'paginated' }, { historyMode: undefined },
    { included: false }, { included: undefined }, { paidFallback: true }, { paidFallback: undefined },
    { billing: 'unknown' }, { billing: 'metered' }, { billing: undefined }, { promptDigest: 'unbound' },
    { threadId: '' }, { sessionId: '' }, { cwd: '' }, { modelProvider: '' },
    ...['route', 'account', 'model', 'role', 'effort', 'attempt', 'generation', 'funding'].map(name =>
      ({ binding: { ...grant.binding, [name]: 'different' } })),
  ]) {
    host.grant = () => ({ ...grant, ...patch }) as CodexGrant
    assert.equal((await open()).kind, 'unsupported', JSON.stringify(patch))
  }
  host.grant = () => { throw Error('Unavailable') }
  assert.equal((await open()).kind, 'unsupported')
  let checks = 0
  host.grant = () => { checks++; return grant }
  host.access = () => 'status'
  assert.equal((await open()).kind, 'unsupported')
  assert.equal(checks, 0)
  host.access = () => 'result'
  for (const clock of [NaN, -1, grant.deadlineMs]) {
    host.now = () => clock
    assert.equal((await open()).kind, 'unsupported')
  }
  host.now = () => 10_000
  db.prepare('UPDATE attempts SET binding=NULL').run()
  assert.equal((await open()).kind, 'uncertain')
  assert.equal(calls.starts.length, 0)
  assert.equal(calls.reads.length, 0)
})

// The host's approval names this admission's limit, route and attempt. Nothing else about the job changes.
function approved(t: TestContext) {
  const f = fixture(t)
  const { attempt, route } = f.grant.binding
  Object.assign(f.grant, { billing: 'metered', included: false,
    qualification: { reference: f.grant.limitRef, expiresMs: f.grant.deadlineMs, funding: 'metered', maximum: 50, route, attempt } })
  return f
}

test('one explicitly approved credit test sends once as metered, and its lost reply is recovered without a second start', async t => {
  const { calls, grant, lookup, open, submit, witness } = approved(t)
  await submit()
  assert.deepEqual([grant.billing, grant.included], ['metered', false])
  assert.equal((await open()).kind, 'uncertain')
  const found = await lookup()
  assert(found !== 'uncertain' && found.outcome === 'answer' && found.outputDigest === witness.outputDigest)
  assert.equal(calls.starts.length, 1)
  witness.finishedMs = witness.deadlineMs + 1
  assert.equal(await lookup(), 'uncertain', 'a late completion stays unresolved')
  assert.equal(calls.starts.length, 1)
})

test('cancelling an approved test asks once and never starts again', async t => {
  const { attempt, calls, lookup, open, recovery, submit, turn, witness } = approved(t)
  await submit()
  await recovery.cancel(attempt)
  turn.status = 'interrupted'
  delete witness.answerRef
  delete witness.outputDigest
  const found = await lookup()
  assert(found !== 'uncertain' && found.disposition === 'Terminal' && found.outcome === undefined)
  assert.equal((await open()).kind, 'uncertain')
  assert.deepEqual([calls.cancellations, calls.starts.length], [1, 1])
})

test('an incomplete, stale or foreign approval opens nothing and never turns credits into included use', async t => {
  const { calls, grant, host, open } = approved(t)
  const { qualification: given } = grant
  const patches: object[] = [
    { qualification: undefined }, { qualification: null }, { qualification: true }, { qualification: {} },
    { included: true }, { billing: 'subscription' }, { billing: 'subscription', included: true }, { billing: 'unknown' }, { paidFallback: true }, { authorized: false },
    ...[{ reference: 'other' }, { reference: undefined }, { expiresMs: grant.deadlineMs - 1 }, { expiresMs: NaN }, { expiresMs: undefined },
      { funding: 'subscription' }, { funding: 'unknown' }, { maximum: 0 }, { maximum: -1 }, { maximum: Infinity }, { maximum: '50' }, { maximum: undefined },
      { route: 'other' }, { route: undefined }, { attempt: 'other' }, { attempt: undefined }].map(change => ({ qualification: { ...given, ...change } })),
  ]
  for (const patch of patches) {
    host.grant = () => ({ ...grant, ...patch }) as CodexGrant
    assert.equal((await open()).kind, 'unsupported', JSON.stringify(patch))
  }
  const included = { ...grant, billing: 'subscription', included: true } as const
  host.grant = () => ({ ...included, qualification: null }) as unknown as CodexGrant
  assert.equal((await open()).kind, 'unsupported', 'an empty approval is not a missing one')
  for (const [maximum, kind] of [[1, 'unsupported'], [0, 'ready']] as const) {
    host.grant = () => ({ ...included, qualification: { ...given!, funding: 'subscription', maximum } })
    assert.equal((await open()).kind, kind, 'an included test approves no credits')
  }
  assert.equal(calls.starts.length, 0)
})

test('an approval that changes after the session opened stops the send', async t => {
  for (const change of [{ maximum: 60 }, { expiresMs: 90_000 }, { reference: 'other' }]) {
    const { calls, grant, open } = approved(t)
    const handle = await open()
    assert.equal(handle.kind, 'ready')
    Object.assign(grant.qualification!, change)
    assert.deepEqual(await handle.turn(prompt), { kind: 'stopped', reason: 'permissions' })
    assert.equal(calls.starts.length, 0)
  }
})

// A scripted client without a process. Its clock only moves when the test says so, also for a limit given to spawn.
function scripted(t: TestContext) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'runner-client-')), path = join(root, 'client'), bytes = '\x7fELF scripted'
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); rmSync(root, { recursive: true, force: true }) })
  mkdirSync(join(root, 'work'))
  writeFileSync(path, bytes, { mode: 0o755 })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let killed = false, ended = false
  function end(code: number | null) {
    if (!ended) { ended = true; killed = code === null; child.emit('close', code) }
    return true
  }
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: () => end(null) })
  child.stdin.on('finish', () => end(0))
  const spawned = t.mock.method(childProcess, 'spawn', (_: string, __: string[], { timeout }: { timeout?: number }) => {
    if (timeout) setTimeout(() => child.kill(), timeout)
    return child
  })
  syncBuiltinESMExports()
  const after = async (ms: number, id?: number) => {
    t.mock.timers.tick(ms)
    if (id && !ended) child.stdout.write(JSON.stringify({ id, result: {} }) + '\n')
    for (let i = 0; i < 5; i++) await setImmediate()
  }
  const open = (target: Parameters<typeof connection>[1] = 'http://127.0.0.1:1/a/v1') => connection(root, target, { path, sha256: hash(bytes) })
  return { after, killed: () => killed, open, root, starts: () => spawned.mock.callCount() }
}

test('a slow connection takes nothing from the connected client, and each of the two limits still ends a stuck one', async t => {
  await t.test('15 seconds to connect and a 27 second turn both fit', async t => {
    const { after, killed, open } = scripted(t), opened = open()
    await after(15_000, 1)
    const server = await opened, answer = server.call('turn/start', {})
    await after(27_000, 2)
    assert.equal(killed(), false)
    assert.deepEqual(await answer, {})
    assert.equal((await server.close()).exit, 0)
    await after(100_000)
    assert.equal(killed(), false)
  })
  for (const connected of [false, true]) await t.test(connected ? 'a connected client that never answers' : 'a client that never connects', async t => {
    const { after, killed, open } = scripted(t), opened = open()
    let refused = connected ? undefined : assert.rejects(opened, /Could not initialize/)
    if (connected) {
      await after(15_000, 1)
      refused = assert.rejects((await opened).call('turn/start', {}), /Incomplete local RPC/)
    }
    await after(39_999)
    assert.equal(killed(), false)
    await after(1)
    assert.equal(killed(), true)
    await refused
    if (connected) await assert.rejects((await opened).close(), /did not shut down cleanly/)
  })
})

test('a client never starts on an approved setup that is open to others or has command rules', async t => {
  const { after, open, root, starts } = scripted(t), profile = join(root, 'codex')
  mkdirSync(profile, { mode: 0o700 })
  const live = { profile, approval: { reference: 'owner', route: 'codex-credits', funding: 'metered', maximum: 50, expiresMs: 1, limitRef: 'one', current: () => true } } as const
  for (const [change, reason] of [[() => chmodSync(profile, 0o755), /private profile required/],
    [() => { chmodSync(profile, 0o700); mkdirSync(join(profile, 'rules')) }, /setting not verified: rules/]] as const) {
    change(); const refused = assert.rejects(open(live), reason)
    await after(40_000); await refused // A client that started anyway ends here instead of hanging the test.
  }
  assert.equal(starts(), 0)
})

test('the caller\'s time limit also stops a client that ignores its closed input', t => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'runner-limit-')), node = realpathSync(process.execPath), pid = join(root, 'pid')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'work'))
  writeFileSync(join(root, 'work', 'app-server'), `require('node:fs').writeFileSync(${JSON.stringify(pid)}, String(process.pid)); setTimeout(() => {}, 20_000)`)
  const { status, signal } = spawnSync(node, ['--input-type=module', '-e', `import { connection } from ${JSON.stringify(new URL('../examples/app-server.mts', import.meta.url).href)}
    await connection(${JSON.stringify(root)}, 'http://127.0.0.1:1/a/v1', ${JSON.stringify({ path: node, sha256: hash(readFileSync(node)) })})`], { timeout: 3000 })
  assert.deepEqual([status, signal], [143, null])
  // A killed child without a parent can stay listed for a moment.
  const gone = () => { try { return readFileSync('/proc/' + child + '/stat', 'utf8').includes(') Z ') } catch { try { return !process.kill(child, 0) } catch { return true } } }
  const child = Number(readFileSync(pid, 'utf8'))
  for (let i = 0; i < 100 && !gone(); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
  const stopped = gone()
  if (!stopped) process.kill(child, 'SIGKILL')
  assert(stopped, 'the client is still running')
})

test('a later balance only counts from the same single bucket', async () => {
  const bucket = { limitId: 'codex', credits: { unlimited: false, balance: '1' } }, other = { ...bucket, limitId: 'other' }
  for (const [rateLimits, rateLimitsByLimitId, found] of [[bucket, { codex: bucket }, '1'], [bucket, { other: bucket }, undefined], [other, { codex: other }, undefined]] as const)
    assert.equal(await creditBalance({ call: async () => ({ rateLimits, rateLimitsByLimitId }) }), found)
})

test('a failed attempt names public source lines and nothing else from the log', () => {
  const log = 'finished start failed Error: secret at submit (file:///home/private/native.mts:12:3) /home/private/app-server.mts:9 other.mts:4 native.mts:12:3'
  assert.deepEqual(unverified(Error(log)), { kind: 'unverified', submissions: 'unknown', retry: false, where: ['native.mts:12:3', 'app-server.mts:9'] })
  assert.deepEqual([unverified(Error('/home/private')).where, unverified('native.mts:1').where], [[], []])
})

test('a balance change is exact or unknown, never rounded to nothing', () => {
  for (const [before, after, change] of [
    ['12.5', '12.25', '-0.25'], ['12.5', '12.5', '0'], ['12', '20', '8'], ['0.3', '0.1', '-0.2'], ['999999999.000001', '999999999', '-0.000001'],
    // A double cannot hold these differences. They would otherwise read as no use at all or as a wrong amount.
    ['999999999999.000001', '999999999999', 'unknown'], ['12.0000000000000001', '12', 'unknown'], ['12.0000001', '12', 'unknown'],
    ['12', undefined, 'unknown'], [undefined, '1', 'unknown'], ['12', 'x', 'unknown'], ['12', '-1', 'unknown'], ['12', '1e1', 'unknown'],
  ]) assert.equal(balanceChange(before, after), change, before + ' to ' + after)
})

test('an approval file that is linked, foreign, oversized, misplaced or changed before the end is refused', async t => {
  const trial = mkdtempSync(join(realpathSync(tmpdir()), 'runner-approval-')), folder = join(trial, 'approval'), home = join(trial, 'home')
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); rmSync(trial, { recursive: true, force: true }) })
  for (const dir of [folder, home]) mkdirSync(dir, { mode: 0o700 })
  const file = join(folder, 'approval.json'), aside = join(trial, 'aside'), expiresMs = Date.now() + 60_000
  const save = (change: object = {}, space = '') => writeFileSync(file, JSON.stringify({ reference: 'owner', route: 'codex-credits', funding: 'metered',
    maximumCredits: 50, automaticTopUp: false, expiresMs, profile: home, folder, ...change }) + space, { mode: 0o600 })
  const held = (reason: RegExp, path = file) => assert.throws(() => readApproval(path), reason)
  save()
  const { current } = readApproval(file).approval
  linkSync(file, aside)
  held(/private approval/); assert.equal(current(), false)
  rmSync(file); symlinkSync(aside, file)
  held(/private approval/)
  assert.equal(current(), false, 'the same bytes behind a link')
  rmSync(file); renameSync(aside, file)
  assert.equal(current(), true)
  symlinkSync(folder, aside)
  held(/private approval/, join(aside, 'approval.json'))
  save({}, ' '.repeat(4096)); held(/private approval/)
  for (const profile of [trial, folder, join(folder, 'codex')]) { save({ profile }); held(/approval incomplete/) }
  save()
  // The balance read fails in every case. Only an unchanged approval lets the verified result through.
  const env = { AIUR_RUNNER_APPROVAL: file, AIUR_RUNNER_APPROVAL_REF: readApproval(file).approval.limitRef }, usage = { balanceChange: 'unknown' }
  for (const [change, reason] of [[() => {}], [() => save({ maximumCredits: 60 }), /approval changed/], [() => rmSync(file), /private approval/]] as [() => void, RegExp?][]) {
    const ended = collect(action => { if (action === 'balance') { change(); throw Error('no balance') } return { usage } }, env)
    if (reason) await assert.rejects(ended, reason)
    else assert.deepEqual((await ended).first, { usage })
    save()
  }
  // Tests can run as root, so only the reported owner changes.
  const real = fs.lstatSync
  for (const [path, check] of [[file, () => held(/private approval/)], [folder, () => held(/private approval/)],
    [home, () => assert.throws(() => existingSetup(home), /private profile/)]] as const) {
    const mock = t.mock.method(fs, 'lstatSync', ((name: string, ...rest: []) => Object.assign(real(name, ...rest), name === path && { uid: 12_345 })) as typeof real)
    syncBuiltinESMExports()
    check()
    mock.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(readApproval(file).profile, existingSetup(home))
  for (const name of ['rules', 'AGENTS.md', 'AGENTS.override.md', 'instructions.md']) {
    mkdirSync(join(home, name)); assert.throws(() => existingSetup(home), /setting not verified/); rmSync(join(home, name), { recursive: true })
  }
  for (const [dir, mode] of [[home, 0o755], [trial, 0o777]] as const) {
    chmodSync(dir, mode); assert.throws(() => existingSetup(home), /private profile/); chmodSync(dir, 0o700)
  }
})

test('a changed payload, deadline, tool set or prompt cannot reach the native connection', async t => {
  for (const patch of [
    { inputHash: 'wrong' }, { deadlineMs: 60_000 }, { revision: 'wrong' }, { limitRef: 'wrong' },
    { tools: [...tools, 'extra'] }, { tools: [] }, { callsPerTurn: 3 }, { callsPerTurn: 1 },
  ]) {
    const { grant, calls, open } = fixture(t)
    Object.assign(grant, patch)
    assert.notEqual((await open()).kind, 'ready', JSON.stringify(patch))
    assert.equal(calls.starts.length, 0)
  }
  for (const other of [prompt + '\n', '']) {
    const { calls, open } = fixture(t)
    const handle = await open()
    assert.equal(handle.kind, 'ready')
    assert.deepEqual(await handle.turn(other), { kind: 'uncertain' })
    assert.deepEqual((await open()).kind, 'uncertain')
    assert.equal(calls.starts.length, 0)
  }
})

test('the operator must still authorize the exact original grant after setup and the SQLite write', async t => {
  for (const patch of [
    { threadId: 'another' }, { sessionId: 'another' }, { included: false }, { paidFallback: true },
    { modelProvider: 'another' }, { cwd: '/moved' }, { promptDigest: hash('new prompt') }, { tools: ['new'] },
  ]) {
    const { grant, open, calls } = fixture(t)
    const handle = await open()
    assert.equal(handle.kind, 'ready')
    Object.assign(grant, patch)
    assert.deepEqual(await handle.turn(prompt), { kind: 'stopped', reason: 'permissions' })
    assert.equal(calls.starts.length, 0)
  }
  for (const expired of [false, true]) {
    const { open, host, db, calls, grant } = fixture(t)
    const handle = await open()
    assert.equal(handle.kind, 'ready')
    const saved = () => db.prepare("SELECT 1 FROM sqlite_schema WHERE name='codex_turns'").get() &&
      db.prepare('SELECT 1 FROM codex_turns').get()
    host.now = () => expired && saved() ? payload.deadlineMs : 10_000
    host.grant = () => !expired && saved() ? undefined : grant
    assert.deepEqual(await handle.turn(prompt), { kind: 'uncertain' })
    assert.ok(saved())
    assert.equal(calls.starts.length, 0)
    assert.equal((await open()).kind, 'uncertain')
  }
})

test('two writers racing on separate database handles get one send, even with independent session copies', async t => {
  const { attempt, calls, open, grant, host, input, path, run, lookup } = fixture(t, true)
  const competing = new DatabaseSync(path, { returnArrays: true, readBigInts: true })
  t.after(() => competing.close())
  const { sessions } = journal(attempt)
  const rival = codexTurn({ ...host, reservations: competing, sessions })
  const [a, b] = await Promise.all([open(), openSession(run, rival.provider, sessions, () => 10_000)])
  assert.equal(a.kind, 'ready')
  assert.equal(b.kind, 'ready')
  const entered = Promise.withResolvers<void>(), reply = Promise.withResolvers<unknown>()
  host.start = async (method, params) => {
    calls.starts.push([method, params])
    input.clientId = params.clientUserMessageId
    entered.resolve()
    return reply.promise
  }
  const sending = a.turn(prompt)
  await entered.promise
  const row = competing.prepare('SELECT client,thread FROM codex_turns').get()
  assert.deepEqual(row, [input.clientId, grant.threadId])
  assert.deepEqual(await b.turn(prompt), { kind: 'uncertain' })
  assert.deepEqual(await a.turn(prompt), { kind: 'stopped', reason: 'busy' })
  assert.equal((await open()).kind, 'uncertain')
  reply.resolve(accepted())
  assert.deepEqual(await sending, { kind: 'uncertain' })
  assert.notEqual(await lookup(), 'uncertain')
  assert.equal(calls.starts.length, 1)
})

test('the same exclusive thread cannot start a different admitted attempt', async t => {
  const { calls, db, submit, run, grant, host } = fixture(t)
  await submit()
  const next = { key: 'two', intentDigest: 'separate' }
  const reserved = reserveAttempt(next, db)
  assert.ok(typeof reserved === 'object')
  const { attempt } = reserved
  assert.deepEqual(reserveAttempt(next, db, { attempt, payload }), { attempt, admitted: true })
  const binding = { ...run.binding, attempt }
  const { sessions } = journal(attempt)
  const rival = codexTurn({ ...host, sessions, key: next.key, grant: () => ({ ...grant, binding }) })
  const other = await openSession({ ...run, binding }, rival.provider, sessions, () => 10_000)
  assert.equal(other.kind, 'ready')
  assert.deepEqual(await other.turn(prompt), { kind: 'uncertain' })
  assert.equal(calls.starts.length, 1)
})

test('independent recovery stays uncertain during a pending start and after a conflicting reply', async t => {
  const { host, calls, input, open, path } = fixture(t, true)
  const reply = Promise.withResolvers<unknown>(), entered = Promise.withResolvers<void>()
  host.start = async (method, params) => {
    calls.starts.push([method, params])
    input.clientId = params.clientUserMessageId
    entered.resolve()
    return reply.promise
  }
  const handle = await open()
  assert.equal(handle.kind, 'ready')
  const pending = handle.turn(prompt)
  await entered.promise
  const reservations = new DatabaseSync(path, { readOnly: true })
  t.after(() => reservations.close())
  const { recovery } = codexTurn({ ...host, reservations, grant: undefined, start: undefined })
  const during = await recoverAttempt(key, 0, recovery)
  reply.resolve(accepted('other'))
  assert.deepEqual(await pending, { kind: 'uncertain' })
  assert.equal(during, 'uncertain')
  assert.equal(await recoverAttempt(key, 0, recovery), 'uncertain')
  assert.equal(calls.reads.length, 0)
  assert.equal(calls.starts.length, 1)
})

for (const fault of ['second connection write lock', 'local transaction', 'unsaved loss', 'synchronous throw']) {
  test('a start without a durable decision stays uncertain after restart — ' + fault, async t => {
    const { db, host, calls, input, submit, path, open } = fixture(t, true)
    const writer = fault === 'local transaction' ? db : new DatabaseSync(path)
    t.after(() => { if (writer.isOpen) writer.close() })
    host.start = (method, params) => {
      calls.starts.push(method)
      input.clientId = params.clientUserMessageId
      if (fault === 'synchronous throw') throw Error('Dispatch aborted')
      writer.exec('BEGIN IMMEDIATE')
      if (fault === 'unsaved loss') return Promise.reject(Error('Reply lost'))
      return Promise.resolve(accepted('other'))
    }
    await submit()
    if (fault !== 'synchronous throw') {
      assert.equal(writer.isTransaction, true)
      writer.exec('ROLLBACK')
    }
    assert.equal(db.prepare('SELECT turn FROM codex_turns').get()?.turn, null)
    assert.equal((await open()).kind, 'uncertain')
    db.close()
    const reservations = new DatabaseSync(path, { readOnly: true })
    t.after(() => reservations.close())
    const { recovery } = codexTurn({ ...host, reservations, grant: undefined, start: undefined })
    assert.equal(await recoverAttempt(key, 0, recovery), 'uncertain')
    assert.equal(calls.reads.length, 0)
    assert.deepEqual(calls.starts, ['turn/start'])
  })
}

for (const version of ['0.172.0-alpha.2', '0.180.0']) {
  test(`a delivered ${version} start pins one turn across independent recovery reads`, async t => {
    const { host, calls, input, submit, db, path } = fixture(t, true)
    host.start = async (method, params) => {
      calls.starts.push(method)
      input.clientId = params.clientUserMessageId
      const { turn } = accepted()
      return version === '0.180.0' ? { turn: { ...turn, clientTurnId: null } } : { turn }
    }
    await submit()
    db.close()
    const reservations = new DatabaseSync(path, { readOnly: true })
    t.after(() => reservations.close())
    assert.equal(reservations.prepare('SELECT turn FROM codex_turns').get()?.turn, 'turn')
    const { recovery } = codexTurn({ ...host, reservations, grant: undefined, start: undefined })
    const answer = await recoverAttempt(key, 0, recovery)
    assert.ok(answer !== 'uncertain' && answer.outcome === 'answer')
    assert.deepEqual(await recoverAttempt(key, 0, recovery), answer)
    assert.deepEqual(calls.starts, ['turn/start'])
    assert.equal(calls.reads.length, 2)
  })
}

for (const scenario of ['different item ID', 'contradictory times', 'wrong client', 'wrong text',
  'extra input', 'unknown item', 'partial', 'matching echo']) {
  test('an unsupported start reply stays unresolved — ' + scenario, async t => {
    const { host, calls, input, submit, lookup, db } = fixture(t)
    host.start = async (method, params) => {
      calls.starts.push(method)
      input.clientId = params.clientUserMessageId
      const { turn } = accepted()
      if (scenario === 'contradictory times') return { turn: { ...turn, startedAt: 40, completedAt: 12, durationMs: -1 } }
      const user = structuredClone(input)
      if (scenario === 'different item ID') user.id = 'different'
      if (scenario === 'wrong client') user.clientId = 'other'
      if (scenario === 'wrong text') user.content[0].text += ' extra'
      const items: unknown[] = [user]
      if (scenario === 'extra input') items.push({ ...user, id: 'other' })
      if (scenario === 'unknown item') items.push({ id: 'extra', type: 'futureInput' })
      const itemsView = scenario === 'partial' ? 'summary' : 'full'
      return { turn: { ...turn, itemsView, items } }
    }
    await submit()
    assert.equal(await lookup(), 'uncertain')
    assert.equal(db.prepare('SELECT turn FROM codex_turns').get()?.turn, null)
    assert.equal(calls.reads.length, 0)
    assert.equal(calls.starts.length, 1)
  })
}

test('a malformed acknowledgment cannot be upgraded to a successful turn', async t => {
  const { turn } = accepted()
  for (const reply of [
    {}, { error: 'denied', turn }, { turn: { ...turn, status: 'unknown' } }, { turn: { id: 'turn' } },
    { turn: { ...turn, rootTurnId: 'different' } }, { turn: { ...turn, error: { message: 'failed' } } },
    { turn: { ...turn, rootTurnId: null } }, { turn: { ...turn, status: 'completed' } },
    { turn: { ...turn, itemsView: 'full' } }, { turn: { ...turn, startedAt: 10 } },
    { turn: { ...turn, completedAt: 20 } }, { turn: { ...turn, durationMs: 0 } }, { turn: { ...turn, durationMs: -1 } },
    { turn: { ...turn, extra: 'unknown' } }, { turn, extra: 'unknown' },
    ...['turn', '', 0, false, undefined].map(clientTurnId => ({ turn: { ...turn, clientTurnId } })),
    ...[{ rootTurnId: 'other' }, { status: 'completed' }, { extra: null }, { items: [{}] }]
      .map(changes => ({ turn: { ...turn, clientTurnId: null, ...changes } })),
    ...Object.keys(turn).map(field => ({ turn: Object.fromEntries(Object.entries(turn).filter(([k]) => k !== field)) })),
  ]) {
    const { host, calls, input, lookup, submit } = fixture(t)
    host.start = async (method, params) => {
      calls.starts.push(method)
      input.clientId = params.clientUserMessageId
      return reply
    }
    await submit()
    assert.equal(await lookup(), 'uncertain')
    assert.equal(calls.reads.length, 0)
    assert.equal(calls.starts.length, 1)
  }
})

test('an old WAL snapshot cannot hide a conflicting server turn', async t => {
  const { db, path, host, calls, submit, thread } = fixture(t, true)
  db.exec('PRAGMA journal_mode=WAL')
  await submit()
  const reservations = new DatabaseSync(path, { readOnly: true })
  t.after(() => reservations.close())
  const snapshot = reservations.prepare('SELECT turn FROM codex_turns').iterate()
  try {
    assert.equal(snapshot.next().done, false)
    const { recovery } = codexTurn({ ...host, reservations, async read() {
      db.exec("UPDATE codex_turns SET turn='other'")
      return { thread }
    } })
    assert.equal(await recoverAttempt(key, 0, recovery), 'uncertain')
    assert.equal(calls.starts.length, 1)
  } finally {
    snapshot.return?.(undefined)
  }
})

test('a coordinated assignment is refused before the host is asked for its thread, and the direct job still sends once', async t => {
  const { host, provider, run: direct, sessions, session, submit, calls } = fixture(t)
  const run = { ...direct, maxGuideBytes: 100 }
  let asked = 0
  const { grant, access } = host
  host.grant = id => { asked++; return grant?.(id) }
  host.access = id => { asked++; return access(id) }
  const body = 'Review the assigned revision.', required = [{ body, digest: hash(body) }]
  const cases: [Partial<Run>, string[]][] = [
    [{ required }, ['receiver guides']],
    [{ binding: { ...run.binding, generation: '5' } }, ['receiver generation']],
    [{ binding: { ...run.binding, funding: 'hold' } }, ['receiver funding']],
    [{ required, binding: { ...run.binding, generation: '5', funding: 'hold' } },
      ['receiver guides', 'receiver generation', 'receiver funding']],
  ]
  for (const [patch, unmet] of cases) {
    assert.deepEqual(await openSession({ ...run, ...patch }, provider, { ...sessions, owns: () => true }, () => 10_000),
      { kind: 'unsupported', unmet })
    assert.deepEqual([asked, calls.starts.length, session()], [0, 0, undefined])
  }
  // A false claim of support reaches the older checks. They still send nothing.
  const claims = { ...provider, unsupported: [] }
  const claimed = { ...run, required, binding: { ...run.binding, generation: '5' } }
  assert.deepEqual(await openSession(claimed, claims, { ...sessions, owns: () => true }, () => 10_000),
    { kind: 'unsupported', unmet: ['permissions'] })
  assert.deepEqual([calls.starts.length, session()], [0, undefined])
  const other = fixture(t)
  assert.deepEqual(await openSession({ ...other.run, required, maxGuideBytes: 100 }, { ...other.provider, unsupported: [] },
    other.sessions, () => 10_000), { kind: 'pending', session: 'thread', missing: [hash(body)] })
  assert.equal(other.calls.starts.length, 0)

  await submit()
  assert.ok(asked > 0)

  // The refused refresh follows the ordinary rule and retires only a matching handle. The open turn stays recoverable.
  assert.deepEqual(await openSession({ ...run, required }, provider, sessions, () => 10_000), { kind: 'uncertain' })
  assert.partialDeepStrictEqual(session(), { retired: true, turnOpen: true, turns: 1 })
  assert.equal(calls.starts.length, 1)
})
