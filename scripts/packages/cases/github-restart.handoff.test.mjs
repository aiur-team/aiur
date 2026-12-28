import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { admitCall, settleCall } from '@aiur/github-access/admission'
import { reserveHost } from '@aiur/host-capacity/grants'

const quotaRef = 'shared', hour = 3_600_000
const limits = { actorPerHour: 1, idlePerHour: 0, keepForForeground: 0 }
const zero = { cpuMillis: 0, memoryBytes: 0, diskBytes: 0, pids: 0 }

// The caller supplies a serialized store and a quota clock that survives a simulated host reboot.
function store(db, now) {
  return {
    transact(key, decide) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const saved = db.prepare('SELECT body FROM quotas WHERE id=?').get(key)
        const state = saved ? JSON.parse(saved.body) : { cooldownUntilMs: 0, windows: {}, debits: [] }
        const result = decide(state, now)
        db.prepare('INSERT OR REPLACE INTO quotas VALUES (?, ?)').run(key, JSON.stringify(state))
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
}

function call(db, now, actor, pool = 'core', op = actor + '-' + pool) {
  return admitCall({ quotaRef, op, actor, pool, units: 1, background: false, limits }, store(db, now))
}

function reply(db, now, op, hints) {
  return settleCall({ quotaRef, op, hints: { limited: false, ...hints } }, store(db, now))
}

function host(db, boot) {
  const machine = { host: 'workstation', boot }
  const owner = {
    current: () => ({
      ...machine, allowed: true, nowMs: 1, maxAgeMs: 10, protect: zero,
      sample: { ...machine, takenMs: 1, free: { ...zero, pids: 4 }, used: [] },
      ceilings: [{ name: 'sessions', kind: 'worker', limit: 1 }],
    }),
    observe: () => null,
  }
  const decide = command => reserveHost(command, db, owner)
  return {
    decide,
    reserve: id => decide({
      ...machine, action: 'reserve', kind: 'worker', project: 'demo', attempt: id, dispatch: 'read-' + id,
      digest: 'read ticket', binding: 'tree-' + id, need: { ...zero, pids: 1 },
    }),
  }
}

if (!isMainThread) {
  const { path, actor } = workerData
  const db = new DatabaseSync(path, { timeout: 5000 })
  if (actor === 'A') {
    const original = host(db, 'first').reserve(actor)
    assert.equal(original.kind, 'granted')
    assert.equal(call(db, 0, actor, 'graphql').remaining, 0)
    assert.equal(call(db, 0, actor).kind, 'admitted')
    parentPort.postMessage(original.tree)
  } else {
    parentPort.postMessage('ready')
    const [now] = await once(parentPort, 'message')
    parentPort.postMessage(call(db, now, actor))
  }
  // The parent terminates callers while waiting for the simulated GitHub reply.
  await once(parentPort, 'message')
}

function caller(path, actor) {
  const worker = new Worker(new URL(import.meta.url), { workerData: { path, actor } })
  const read = async () => (await once(worker, 'message', { signal: AbortSignal.timeout(5000) }))[0]
  return {
    ready: read(),
    probe() {
      const result = read()
      worker.postMessage(60_000)
      return result
    },
    stop: () => worker.terminate(),
  }
}

async function race(path) {
  const clients = [caller(path, 'B'), caller(path, 'C')]
  try {
    assert.deepEqual(await Promise.all(clients.map(c => c.ready)), ['ready', 'ready'])
    const receipts = await Promise.all(clients.map(c => c.probe()))
    assert.deepEqual(receipts.map(r => r.kind).sort(), ['admitted', 'deferred'])
    assert.equal(receipts.find(r => r.kind === 'deferred').untilMs, 120_000)
    return receipts.find(r => r.kind === 'admitted').op
  } finally {
    await Promise.all(clients.map(c => c.stop()))
  }
}

test('a reboot recovers one host slot while a lost GitHub call stays charged', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'github-restart-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'budget.sqlite')
  const init = new DatabaseSync(path)
  try {
    init.exec('CREATE TABLE quotas (id TEXT PRIMARY KEY, body TEXT NOT NULL)')
    assert.equal(call(init, 0, 'seed', 'graphql').kind, 'admitted')
    assert.equal(reply(init, 0, 'seed-graphql', { remaining: 1, resetAtMs: hour }).kind, 'settled')
  } finally {
    init.close()
  }
  const a = caller(path, 'A')
  const old = await a.ready.finally(a.stop)
  const db = new DatabaseSync(path)
  try {
    const settle = { ...old, action: 'settle' }
    const restart = host(db, 'first')
    assert.equal(restart.decide(settle).kind, 'conflict')
    assert.equal(restart.decide({ ...old, action: 'release' }).kind, 'unknown')
    const next = host(db, 'second')
    assert.equal(next.reserve('B').kind, 'held')
    assert.equal(next.decide(settle).kind, 'released')
    const replacement = next.reserve('B')
    assert.equal(replacement.kind, 'granted')
    assert.equal(next.decide(settle).kind, 'ended')
    assert.equal(next.decide({ ...old, action: 'release', grant: replacement.tree.grant }).kind, 'conflict')
    assert.equal(next.reserve('another').kind, 'held')
    assert.deepEqual(next.reserve('B'), { kind: 'receipt', tree: replacement.tree })

    assert.equal(call(db, 59_999, 'A').kind, 'duplicate')
    assert.deepEqual(call(db, 59_999, 'B'), {
      kind: 'deferred', untilMs: 60_000, causes: [{ cause: 'unknown', untilMs: 60_000 }],
    })
    const winner = await race(path)
    assert.deepEqual(call(db, 60_000, 'B', 'graphql'), {
      kind: 'deferred', untilMs: hour, causes: [{ cause: 'pool', untilMs: hour }],
    })
    assert.deepEqual(call(db, 60_001, 'A', 'core', 'retry'), {
      kind: 'deferred', untilMs: hour, causes: [{ cause: 'actor', untilMs: hour }, { cause: 'unknown', untilMs: 120_000 }],
    })

    // A saw one unit left before the winning probe. Its duplicate must not return that unit.
    assert.equal(reply(db, 60_002, 'A-core', { remaining: 1, resetAtMs: hour }).kind, 'settled')
    assert.equal(reply(db, 60_003, 'A-core', { used: 0 }).kind, 'duplicate')
    assert.deepEqual(call(db, 60_004, 'reader'), {
      kind: 'deferred', untilMs: hour, causes: [{ cause: 'pool', untilMs: hour }],
    })
    assert.equal(reply(db, 60_005, winner, { used: 1 }).kind, 'settled')
    assert.equal(reply(db, hour, 'A-graphql', { used: 0 }).kind, 'invalid')
    assert.equal(call(db, hour, 'B', 'graphql').kind, 'admitted')
  } finally {
    db.close()
  }
})
