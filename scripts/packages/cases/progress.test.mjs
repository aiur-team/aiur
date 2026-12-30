import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { chooseProvider } from '@aiur/group-providers/choose'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { openSession } from '@aiur/group-runner/session'
import { importTrace, importSummary, tracePositions } from '@aiur/group-telemetry/import'
import { observe } from '@aiur/group-telemetry/observe'
import { snapshot } from '@aiur/run-snapshots/snapshot'

function choose() {
  const route = { id: 'local', host: 'host', provider: 'fixture', transport: 'native', account: 'team',
    model: 'writer-3', family: 'writer', billing: 'subscription', billingRef: 'plan' }
  const choice = chooseProvider({
    host: 'host', operation: 'run', minimum: 'medium',
    candidates: [{ route, granted: true, funding: 'funded', operations: ['run'], efforts: ['medium', 'high'] }],
    policy: {
      decisionRef: 'approval', ticket: { revision: 't', tags: ['complexity:4'], authorized: ['complexity'] },
      gateway: { revision: 'g', levels: {} },
      repository: { revision: 'r', levels: { 4: { model: 'writer:latest', effort: 'high' } } },
      catalog: { revision: 'c', fresh: true, releases: [
        { provider: route.provider, alias: 'writer', id: route.model, channel: 'stable' },
      ] },
    },
  })
  assert.equal(choice.status, 'chosen')
  return { account: choice.route.account, route: choice.route.id, model: choice.route.model, effort: choice.effort }
}

test('A worker reports without a tick and corrects its estimate after a cold reconnect', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'progress-')), file = join(dir, 'runs.db')
  let db = new DatabaseSync(file)
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }) })
  db.exec('CREATE TABLE sessions (attempt TEXT PRIMARY KEY, state TEXT)')
  const sessions = { transact(attempt, decide) {
    const row = db.prepare('SELECT state FROM sessions WHERE attempt=?').get(attempt)
    const { result, save } = decide(row && JSON.parse(row.state))
    if (save) db.prepare('REPLACE INTO sessions VALUES (?, ?)').run(attempt, JSON.stringify(save))
    return result
  } }
  const selected = choose(), intent = { key: 'job', intentDigest: 'review' }
  assert.deepEqual([selected.model, selected.effort], ['writer-3', 'high'])
  const { attempt } = reserveAttempt(intent, db)
  const binding = { attempt, role: 'review', ...selected }
  const payload = { inputHash: JSON.stringify(binding), limitRef: 'limits', deadlineMs: 800, revision: 'R' }
  assert.equal(reserveAttempt(intent, db, { attempt, payload }).admitted, true)
  const body = 'guide', digest = createHash('sha256').update(body).digest('hex')
  const run = { binding, revision: 'R', step: 'review', hosted: false, required: [{ body, digest }], optional: [],
    tools: { required: [], permitted: [] }, limits: { deadlineMs: 800, callsPerTurn: 1, turns: 2, spendCap: 'plan' },
    maxGuideBytes: 4, progressIntervalMs: 0 }
  let now = 10, opened = 0, effort = 'high'
  const receipts = [], prompts = []
  const adapter = {
    async open() { opened++; return 'worker' },
    async find() { assert.fail('unexpected lookup') },
    async restrict(session, _, pin) {
      assert.deepEqual(pin, binding)
      return { session, role: 'review', model: 'writer-3', effort, revision: 'R', tools: [], callsPerTurn: 1 }
    },
    async receipts() { return receipts },
    async deliver(session, step, guide, scope) { receipts.push({ session, step, digest: guide.digest, scope }) },
    async turn(_, input, worker) {
      assert.deepEqual([input.deadlineMs, input.remainingMs], [800, 750])
      prompts.push(input.prompt)
      assert.deepEqual(worker.binding, binding)
      assert.equal(worker.report({ attempt, request: input.progressRequest, percent: 40, step: 'fix' }), true)
      return { output: 'continuing' }
    },
  }
  const open = () => openSession(run, adapter, sessions, () => now)
  const held = await open()
  assert.equal(held.setup.problem.shortfall, 1)
  assert.deepEqual(await open(), held)
  assert.equal(opened, 0)
  run.maxGuideBytes = 5
  const first = await open()
  const update = { attempt, key: 'build', percent: 100, step: 'compile' }
  assert.equal(first.milestone(update), true)
  db.close()
  db = new DatabaseSync(file)
  now = 30
  run.progressIntervalMs = 10
  run.limits.deadlineMs += now
  const next = await open()
  assert.equal(first.milestone({ ...update, key: 'late' }), false)
  assert.equal(next.milestone(update), true)
  assert.deepEqual([opened, prompts.length], [1, 0])
  const replay = after => recoverAttempt(intent.key, after, {
    reservations: db, sessions, access: () => 'result',
    async lookup() {
      return { binding, ...payload, disposition: 'Started', session: 'worker', turn: prompts.length, events: 'session' }
    },
    async cancel() { assert.fail('read cannot cancel') },
  })
  const before = await replay(0)
  assert.equal(before.events.length, 1)
  assert.deepEqual((await replay(1)).events, [])
  now = 50
  assert.equal((await next.turn('continue')).kind, 'done')
  effort = 'medium'
  assert.equal((await open()).setup.problem.reason, 'changed')
  assert.deepEqual([opened, prompts], [1, ['continue']])
  now = 800
  assert.deepEqual(await open(), { kind: 'unsupported', unmet: ['deadline'] })
  assert.deepEqual([opened, prompts], [1, ['continue']])
  const after = await replay(0)
  assert.deepEqual(after.events.map(e => e.requestId), [undefined, attempt + '/1'])
  assert.deepEqual((await replay(1)).events, after.events.slice(1))

  const scope = { project: 'demo', run: 'R', attempt }, history = new Map(), events = []
  for (const e of [...before.events, ...after.events]) {
    const meta = { scope, source: 'worker', epoch: attempt, kind: 'progress', seq: e.cursor,
      revision: 1, occurredMs: e.observedMs }
    const saved = observe({ ...meta, bytes: Buffer.from(JSON.stringify(e)), dataRef: e.eventId }, history)
    if (saved === 'duplicate') continue
    assert.equal(saved, 'inserted')
    events.push({ ...meta, position: events.length + 1, step: e.step, percent: e.percent })
  }
  assert.equal(history.size, 2)
  for (const [through, percent, ageMs] of [[1, 100, 50], [2, 40, 10]]) {
    const view = snapshot({ ...scope, events, through, asOfMs: 60, maxAgeMs: 20, terminal: null })
    assert.deepEqual([view.progress.percent, view.progress.ageMs, view.exit, view.verified], [percent, ageMs, null, null])
  }
  await checkSavedImports(dir, scope)
  await checkLateRevisions(dir, scope)
})

function recordedPositions(stream, db) {
  const { scope } = stream
  const permits = s => s.scope.project === scope.project && s.scope.run === scope.run &&
    s.scope.attempt === scope.attempt && s.source === stream.source && s.epoch === stream.epoch
  return tracePositions(stream, db, { after: 0, through: 'latest', limit: 6, permits })
}

async function checkLateRevisions(dir, scope) {
  const stream = { scope, source: 'worker', epoch: 'corrections' }
  const update = revision => ({
    ...stream, seq: 1, revision, kind: 'progress', occurredMs: 2, dataRef: 'estimate/' + revision,
    data: JSON.stringify({ step: 'build', percent: revision * 20 }),
  })
  const revisions = [3, 1, 4, 2]
  const bytes = Buffer.from(revisions.map(r => JSON.stringify(update(r)) + '\n').join(''))
  const trace = { file: 'estimates', fileEpoch: 'one', read: async (start, size) => bytes.subarray(start, start + size) }
  const file = join(dir, 'corrections.db')
  const writer = new DatabaseSync(file)
  try { await importTrace(trace, writer, 4096) } finally { writer.close() }
  const reader = new DatabaseSync(file, { readOnly: true })
  try {
    const allowed = key => key.file === trace.file && key.fileEpoch === trace.fileEpoch
    assert.deepEqual(importSummary(trace, reader, allowed), { offset: bytes.length, rejected: 0 })
    const { rows } = recordedPositions(stream, reader)
    assert.deepEqual(rows.map(row => row.revision), revisions)
    const events = rows.map(({ position, revision }) => {
      const { data, ...entry } = update(revision)
      return { ...entry, position, ...JSON.parse(data) }
    })
    const read = through => snapshot({ ...scope, through, events, asOfMs: 10, maxAgeMs: 20, terminal: null })
    assert.deepEqual(rows.map(row => read(row.position).progress.percent), [60, 60, 80, 80])
    assert.equal(events.at(-1).percent, 40) // Taking the last arrival would undo the correction.
  } finally { reader.close() }
}

async function checkSavedImports(dir, scope) {
  const stream = { scope, source: 'file', epoch: 'E' }
  const trusted = seq => ({
    ...stream, kind: 'progress', seq, revision: 1, occurredMs: seq,
    dataRef: 'history/' + seq, data: JSON.stringify({ step: 'build', percent: seq * 20 }),
  })
  const path = join(dir, 'history.db')
  let db = new DatabaseSync(path)
  const read = (file, ...observations) => {
    const bytes = Buffer.from(observations.map(row => JSON.stringify(row) + '\n').join(''))
    return { file, fileEpoch: 'first', size: bytes.length,
      read: async (start, size) => bytes.subarray(start, start + size) }
  }
  function visible() {
    const { rows, through } = recordedPositions(stream, db)
    const events = rows.map(({ seq, position, revision }) => {
      const { data, ...entry } = trusted(seq)
      assert.equal(revision, entry.revision)
      return { ...entry, ...JSON.parse(data), position }
    })
    // Our producer independently confirmed four events and a successful exit before these imports.
    return snapshot({ ...scope, events, through, asOfMs: 10, maxAgeMs: 20,
      ends: [{ ...stream, position: 0, throughSeq: 4 }], terminal: { scope, position: 0, exit: 0 } })
  }
  try {
    await importTrace(read('primary', trusted(1), trusted(3)), db, 4096)
    assert.deepEqual(visible().reasons, ['missing 2 from file E', 'missing 4 from file E'])
    const mirror = await importTrace(read('mirror', trusted(2), trusted(3)), db, 4096)
    assert.equal(mirror.duplicate, 1)
    assert.deepEqual(visible().reasons, ['missing 4 from file E'])
    const disputed = read('replay', trusted(4), { ...trusted(4), data: 'different bytes' })
    const allows = key => key.file === disputed.file && key.fileEpoch === disputed.fileEpoch
    await importTrace(disputed, db, 4096) // Lose the reply after the journal commits.
    db.close()
    db = new DatabaseSync(path)
    assert.equal((await importTrace(disputed, db, 4096)).rejected, 0)
    const view = visible(), prefix = importSummary(disputed, db, allows)
    assert.deepEqual(prefix, { offset: disputed.size, rejected: 1 })
    assert.deepEqual([view.coverage, view.progress.percent, view.exit, view.verified], ['complete', 80, 0, null])
    // All four numbers arrived. The file still contains a dispute.
    assert.equal(view.coverage === 'complete' && prefix?.rejected === 0, false)
    assert.throws(() => importSummary({ ...disputed, fileEpoch: 'new' }, db, allows), /not authorized/)
  } finally {
    if (db.isOpen) db.close()
  }
}
