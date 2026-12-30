import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, mkdtempSync, mkdirSync, readSync, rmSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { deserialize, serialize } from 'node:v8'
import { resolveSettings } from '@aiur/configuration/resolve'
import { readQueueGroups } from '@aiur/group-queue/queue'
import { inspectAdmission, reserveAttempt } from '@aiur/group-runner/attempt'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { openSession } from '@aiur/group-runner/session'
import { reserveHost } from '@aiur/host-capacity/grants'
import { projectAction } from '@aiur/project-runtime/context'
import { changeGeneration } from '@aiur/project-runtime/generation'
import { bindAttempt } from '@aiur/project-runtime/launch'

if (process.argv[2] === 'control') {
  controlClient(process.argv[3], process.argv[4])
  process.exit(0)
}

test('replacing a paused client under load preserves both workers until confirmed exit and a fresh sample', async t => {
  await replaceClient(t)
  for (const mode of ['invalid', 'throw', 'uncommitted']) await replaceClient(t, mode)
  for (const cut of ['grant', 'launch', 'admission', 'start']) await interruptAndReopen(t, cut)
  await badOrders(t)
  await pauseWhilePreparing(t)
  await delayedStarts(t)
  await repeatedDelivery(t)
  await disconnectedPeer(t)
  await oldControlSnapshot(t)
  await pauseAfterInterruption(t)
  await delayedCleanup(t)
  await queueChangesWhilePreparing(t)
  await reloadWhileRunning(t)
})

async function replaceClient(t, mode) {
  const host = machine(t)
  const b = host.connect('B'), a = host.connect('A')
  const runningB = await b.run(0)
  const runningA = await a.run(0)
  assert.equal(runningB.kind, 'running')
  assert.equal(runningA.kind, 'running')
  assert.notEqual(runningA.attempt, runningB.attempt)
  assert.notEqual(runningA.history, runningB.history)
  const peer = host.workers.get(runningB.attempt), worker = host.workers.get(runningA.attempt)
  const slots = [a.grantReceipt(), b.grantReceipt()]
  assert.notEqual(slots[0].grant, slots[1].grant)
  const before = b.inspect(), accepted = a.inspect()
  const launches = [a.record(), b.record()]
  let cursor = 0
  async function progress(percent) {
    assert.equal(peer.mark(percent), true)
    const events = (await b.read(cursor)).events
    cursor++
    assert.deepEqual(events.map(e => [e.attempt, e.cursor, e.percent]), [[runningB.attempt, cursor, percent]])
    assert.deepEqual(b.inspect(), before)
    assert.deepEqual(b.grantReceipt(), slots[1])
    assert.deepEqual(await b.run(0), runningB)
  }
  assert.deepEqual(before.queue.order, ['B/42', 'B/43'])
  assert.deepEqual(before.settings.effective, { worker: { turns: 3 } })
  assert.equal(worker.mark(10), true)
  const initial = await a.read(0)
  assert.deepEqual(initial.events.map(e => [e.cursor, e.percent]), [[1, 10]])
  assert.equal(await b.run(1), 'wait')
  assert.deepEqual(host.holds, [{ hold: 'full', resource: 'workers', open: 2, limit: 2 }])

  const blocked = Promise.withResolvers(), entered = Promise.withResolvers()
  const old = a.run(0, async () => { entered.resolve(); return blocked.promise })
  await entered.promise
  if (!mode) {
    assert.equal(a.change('reload', '1', 'bad').kind, 'invalid-settings')
    assert.equal(a.change('pause', '1').generation, '2')
    a.close()
  } else {
    if (mode === 'invalid') {
      const failure = Error('parent interrupted during validation')
      let closed
      await assert.rejects(interruptClient(a.file, mode, child => {
        child.once('close', (...status) => { closed = status })
        throw failure
      }), error => error === failure)
      assert.deepEqual(closed, [null, 'SIGKILL'])
      assert.deepEqual(a.inspect(), accepted)
    }
    await interruptClient(a.file, mode, () => progress(25), () => {
      const { control } = a.inspect()
      assert.deepEqual([control.generation, control.paused], mode === 'uncommitted' ? ['1', false] : ['2', true])
      assert.equal(control.pending, 'bad')
    })
    a.close()
    await progress(40)
    assert.equal(await b.run(1), 'wait')
    assert.deepEqual(host.holds, [{ hold: 'full', resource: 'workers', open: 2, limit: 2 }])
    const fresh = spawnSync(process.execPath, [import.meta.filename, 'control', a.file, 'resume'],
      { env: {}, encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL' })
    assert.equal(fresh.status, 0, fresh.stderr)
    const resume = JSON.parse(fresh.stdout)
    if (mode === 'uncommitted') {
      assert.equal(resume.kind, 'applied', 'without a committed pause, generation 1 still accepts a resume')
      blocked.resolve(worker.receipt)
      assert.equal(await old, 'stale')
      return
    }
    assert.equal(resume, 'stale')
    host.reconcile('A')
  }
  const replacement = host.connect('A')
  assert.equal(replacement.change('resume', '1'), 'stale')
  assert.equal(replacement.change('pause', '1').kind, 'receipt')
  const current = replacement.inspect()
  assert.deepEqual([current.control.generation, current.control.applied], ['2', 'base'])
  assert.deepEqual(current.settings, accepted.settings)
  assert.deepEqual(current.queue, accepted.queue)
  assert.deepEqual([replacement.record(), b.record()], launches)
  assert.deepEqual([current.control.paused, current.control.pending, current.settings.effective.worker.turns], [true, 'bad', 1])
  assert.equal(await replacement.run(1), 'held')
  const unknown = { ...runningA, kind: 'unknown' }
  assert.deepEqual(await replacement.run(0, async () => undefined), unknown)
  assert.equal(await b.run(1), 'wait')
  assert.deepEqual(host.releases, [])
  assert.deepEqual([replacement.grantReceipt(), b.grantReceipt()], slots)
  await progress(65)

  blocked.resolve(worker.receipt)
  assert.equal(await old, 'stale')
  assert.deepEqual(await replacement.run(0, async () => peer.receipt), unknown)
  assert.equal(worker.mark(55), true)
  const replay = await replacement.read(1)
  assert.deepEqual(replay.events.map(e => [e.attempt, e.cursor, e.percent]), [[runningA.attempt, 2, 55]])
  assert.deepEqual((await replacement.read(2)).events, [])
  assert.deepEqual(await replacement.run(0), runningA)
  assert.deepEqual([replacement.grantReceipt(), b.grantReceipt()], slots)
  assert.deepEqual(replacement.inspect(), current)
  assert.deepEqual(host.starts, [runningB.attempt, runningA.attempt])
  assert.deepEqual(host.releases, [])
  assert.equal(await b.run(1), 'wait')

  worker.receipt = { ...worker.receipt, disposition: 'Terminal' }
  host.fenced.add(slots[0].binding)
  host.seal(slots[0])
  assert.deepEqual(await replacement.run(0), unknown, 'a terminal label without exit or stop is insufficient')
  assert.deepEqual(host.releases, [])
  assert.deepEqual([replacement.grantReceipt(), b.grantReceipt()], slots)
  worker.receipt = { ...worker.receipt, exit: 0 }
  assert.deepEqual(await replacement.run(0), { ...runningA, kind: 'stopped' })
  assert.deepEqual(host.releases, [[runningA.attempt, 'released']])
  assert.equal(worker.mark(90), false)
  assert.equal(await b.run(1), 'wait')
  assert.deepEqual(host.holds, [{ hold: 'unknown', resource: 'diskBytes', reason: 'refresh disk sample after release' }])
  host.refresh()
  const next = await b.run(1)
  assert.equal(next.kind, 'running')
  assert.deepEqual(host.starts, [runningB.attempt, runningA.attempt, next.attempt])
  assert.equal(new Set(host.starts).size, 3)
  await progress(80)
  assert.deepEqual(host.cancelled, [])
}

// A has one admitted worker and no unused preparation. The parent owns the worker and shared ledger.
function controlClient(file, mode) {
  const { db, read, save } = journal(file, [])
  const target = { host: 'H', project: 'A', instance: 'local' }
  let validation
  function barrier(stage) {
    writeSync(1, stage + '\n')
    assert.equal(readSync(0, Buffer.alloc(1)), 1)
  }
  function change(action, settingsRevision) {
    return changeGeneration({ ...target, action, key: action, expectedGeneration: '1', settingsRevision }, {
      transact(_, decide) {
        db.exec('BEGIN IMMEDIATE')
        const control = read('control')
        const result = decide({
          actor: 'operator', read: () => control,
          registry: () => ({ grantRevision: 'g1', projects: ['A'], entries: [read('control')] }),
          nextGeneration: row => String(Number(row.generation) + 1),
          releaseUnused(scope) { assert.equal(scope.generation, '1') },
          validate(_, revision) {
            barrier('validating')
            if (mode === 'throw') {
              validation = 'threw'
              throw Error('settings parser failed')
            }
            validation = settings('A', revision).error ? 'rejected' : 'accepted'
            return validation === 'accepted'
          },
        })
        save('control', control)
        // The weaker client signals after the write but before SQLite commits it.
        if (action !== 'pause' || mode !== 'uncommitted') db.exec('COMMIT')
        if (action === 'pause') {
          assert.equal(result.kind, 'applied')
          barrier('pause written')
        }
        return result
      },
    })
  }
  try {
    if (mode === 'resume') return writeSync(1, JSON.stringify(change('resume')))
    assert.equal(change('reload', 'bad').kind, 'invalid-settings')
    assert.equal(validation, mode === 'throw' ? 'threw' : 'rejected')
    change('pause')
    assert.fail('pause returned to the first client')
  } finally { db.close() }
}

async function interruptClient(file, mode, advancePeer, checkSaved) {
  const child = spawn(process.execPath, [import.meta.filename, 'control', file, mode],
    { env: {}, stdio: ['pipe', 'pipe', 'inherit'], timeout: 5000, killSignal: 'SIGKILL' })
  const closed = new Promise(resolve => child.once('close', (...status) => resolve(status)))
  let problem
  const failed = error => { problem ??= error }
  try {
    child.on('error', failed)
    child.stdin?.on('error', failed)
    const events = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    assert.equal((await events.next()).value, 'validating')
    await advancePeer(child)
    child.stdin.write('1')
    assert.equal((await events.next()).value, 'pause written')
    checkSaved()
  } finally {
    const killed = child.pid && child.exitCode === null && child.signalCode === null && child.kill('SIGKILL')
    const status = await Promise.race([closed, delay(1000, 'close timeout', { ref: false })])
    if (problem) throw problem
    assert.equal(killed, true)
    assert.deepEqual(status, [null, 'SIGKILL'])
  }
}

async function interruptAndReopen(t, cut) {
  const host = machine(t), first = host.connect('A')
  const capacity = host.capacity, oldCapacity = capacity + '.old'
  copyFileSync(capacity, oldCapacity)
  host.cut = cut
  const lost = await first.run(0)
  assert.equal(host.cut, undefined)
  assert.equal(cut === 'grant' ? lost : lost.kind, cut === 'grant' ? 'unavailable' : 'unknown')
  const row = first.record(), tree = first.grantReceipt()
  const { launch, attempt, request } = row
  assert.equal(request.attempt, attempt)
  assert.equal(request.binding, tree.binding)
  if (cut === 'grant') assert.equal(launch, undefined)
  else {
    assert.equal(launch?.attempt, lost.attempt, 'missing original launch after admission')
    assert.deepEqual(launch.payload, { inputHash: row.intent.intentDigest, revision: 'main', deadlineMs: 500, limitRef: tree.grant })
    assert.equal(launch.grant, tree.grant)
    assert.equal(launch.binding, tree.binding)
  }
  if (cut === 'admission') {
    // A main file copied without the most recent WAL looks like an unused reservation.
    const stale = first.file + '.copy'
    copyFileSync(first.file, stale)
    const copy = host.connect('A', stale)
    const binding = { attempt, payload: payload(launch) }
    assert.equal(inspectAdmission(row.intent, copy.db, binding), 'reserved')
    assert.equal(inspectAdmission(row.intent, first.db, binding), 'admitted')
    assert.equal(await copy.run(0), 'unavailable')
    copy.close()
  }
  first.close()
  const a = host.connect('A')
  assert.deepEqual(a.record(), row)
  assert.deepEqual(a.grantReceipt(), tree)
  // Recovery of a persisted intent that never reached capacity cannot itself create a grant.
  const missing = { ...request, attempt: 'unissued', dispatch: 'unissued', binding: 'tree/unissued' }
  assert.equal(a.replay({ request: missing }), 'held')
  // The capacity witness protects every project, including one without any prior launch.
  host.capacity = oldCapacity
  const stalePeer = host.connect('B')
  assert.equal(await stalePeer.run(0), 'unavailable')
  assert.equal(stalePeer.shared.prepare('SELECT name FROM sqlite_schema').get(), undefined)
  stalePeer.close()
  host.capacity = capacity
  const b = host.connect('B')
  host.continuity.capacity = false
  for (const client of [a, b]) assert.equal(await client.run(0), 'unavailable')
  host.continuity.capacity = true
  for (const db of [a.db, a.shared]) {
    db.exec('BEGIN')
    assert.equal(await a.run(0), 'unavailable')
    db.exec('ROLLBACK')
  }
  for (const damaged of [undefined, { ...row, attempt: 'different' },
    { ...row, request: { ...request, binding: 'foreign' } }, { ...row, launch: { ...launch, grant: 'other' } }]) {
    a.damage(damaged)
    assert.equal(await a.run(0), 'unavailable')
  }
  a.damage(row)
  host.continuity.A = false
  assert.equal(await a.run(0), 'unavailable')
  const peer = await b.run(0)
  assert.equal(peer.kind, 'running')
  host.continuity.A = true
  assert.equal(await b.run(1), 'wait')
  const twin = host.connect('A')
  const admitted = cut === 'admission' || cut === 'start'
  const retry = () => a.run(0, async () => undefined)
  for (const answer of await Promise.all([retry(), twin.run(0, async () => undefined)])) {
    if (admitted) assert.deepEqual(answer, { kind: 'unknown', attempt, history: row.history })
    else assert.equal(answer, 'wait')
  }
  if (cut === 'start') {
    assert.equal((await a.run(0)).kind, 'running')
    const worker = host.workers.get(attempt)
    worker.receipt = { ...worker.receipt, disposition: 'Terminal', exit: 0 }
    host.fenced.add(tree.binding)
    assert.equal((await a.run(0, async () => ({ ...worker.receipt, limitRef: 'other' }))).kind, 'unknown')
  }
  async function stillHeld() {
    const result = await a.run(0)
    assert.equal(admitted ? result.kind : result, admitted ? 'unknown' : 'wait')
    assert.deepEqual(a.grantReceipt(), tree)
    assert.deepEqual(host.releases, [])
  }
  if (cut === 'grant') {
    host.seal(tree)
    await stillHeld() // The tree is empty but the old preparer still has authority.
  }
  host.preparersStopped.add(tree.binding)
  if (cut === 'admission') {
    host.seal(tree)
    await stillHeld() // A complete tree observation cannot tell us whether Runner submitted.
    assert.equal(host.refuse(launch), true)
  }
  if (cut === 'launch' || cut === 'start') {
    host.seal(tree, 0, false)
    await stillHeld()
    host.seal({ ...tree, grant: 'foreign' })
    await stillHeld()
    host.seal(tree, 1)
    await stillHeld()
  }
  host.seal(tree)
  host.denyRelease = true
  await stillHeld()
  host.denyRelease = false
  if (admitted) {
    const stopped = { kind: 'stopped', attempt, history: row.history }
    assert.deepEqual(await Promise.all([a.run(0), twin.run(0)]), [stopped, stopped])
    assert.deepEqual(await a.run(0), stopped)
    assert.equal(host.deliver(launch), false)
    assert.equal(await b.run(1), 'wait')
    host.refresh()
    assert.equal((await b.run(1)).kind, 'running')
  } else {
    // Retirement worked, but disk capacity still requires a sample later than the release.
    assert.equal(await a.run(0), 'wait')
    host.refresh()
    const [start, duplicate] = await Promise.all([a.run(0), twin.run(0)])
    assert.deepEqual(start, { kind: 'running', attempt, history: row.history })
    assert.equal(duplicate, 'wait')
    assert.deepEqual(await twin.run(0), start)
    const next = a.record(), fresh = a.grantReceipt()
    assert.notEqual(next.request.dispatch, request.dispatch)
    assert.notEqual(fresh.binding, tree.binding)
    assert.notEqual(fresh.grant, tree.grant)
    assert.equal(host.deliver({ attempt, binding: tree.binding }), false)
  }
  assert.equal(a.replay(row), 'ended')
  assert.deepEqual(host.releases, [[attempt, 'released']])
  assert.equal(host.starts.filter(id => id === attempt).length, cut === 'admission' ? 0 : 1)
  assert.deepEqual(await b.run(0), peer)
  assert.deepEqual(host.cancelled, [])
}

async function badOrders(t) {
  const broken = machine(t, 'admit first'), client = broken.connect('A')
  broken.cut = 'admission'
  const lost = await client.run(0)
  client.close()
  const next = broken.connect('A')
  assert.equal(next.record().attempt, lost.attempt)
  assert.equal(next.record().launch, undefined)
  assert.equal(await next.run(0), 'unavailable')
  assert.deepEqual(broken.starts, [])
  assert.deepEqual(broken.releases, [])

  // The weaker owner trusts the queued grant and mistakes a momentary zero for a seal.
  for (const weak of [true, false]) {
    const host = machine(t, weak ? 'trust queued grant' : undefined), owner = host.connect('A')
    host.delay = true
    assert.equal((await owner.run(0)).kind, 'unknown')
    const row = owner.record(), tree = owner.grantReceipt()
    if (weak) assert.equal(owner.releaseOnZero(tree), 'released')
    else {
      host.seal(tree, 0, false)
      assert.equal((await owner.run(0)).kind, 'unknown')
      host.refuse(row.launch)
      assert.equal((await owner.run(0)).kind, 'unknown')
      host.seal(tree)
      assert.equal((await owner.run(0)).kind, 'stopped')
    }
    assert.equal(owner.replay(row), 'ended')
    assert.equal(await host.delayed(), weak, 'only the weaker owner permits a late start after release')
    assert.equal(host.starts.length, weak ? 1 : 0)
  }
}

async function pauseWhilePreparing(t) {
  const host = machine(t), a = host.connect('A')
  host.preparing = () => {
    const tree = a.grantReceipt()
    assert.equal(a.change('pause', '1').generation, '2')
    host.preparersStopped.add(tree.binding)
    host.seal(tree)
  }
  assert.equal(await a.run(0), 'stale')
  assert.equal(await a.run(0), 'held')
  assert.deepEqual(host.starts, [])
  assert.deepEqual(host.releases, [[a.record().attempt, 'released']])
}

async function delayedStarts(t) {
  for (const change of ['pause', 'reload', 'permission', 'queue', 'continuity', 'ended', 'fence', 'seal', 'unchanged']) {
    const host = machine(t), first = host.connect('A')
    host.delay = true
    const pending = await first.run(0)
    assert.equal(pending.kind, 'unknown')
    const tree = first.grantReceipt()
    first.close()
    const a = host.connect('A')
    if (change === 'pause') assert.equal(a.change('pause', '1').generation, '2')
    if (change === 'reload') assert.equal(a.change('reload', '1', 'more-turns').generation, '2')
    if (change === 'permission') host.permitted.A = false
    if (change === 'queue') a.changeQueue('q2')
    if (change === 'continuity') host.continuity.capacity = false
    if (change === 'ended') assert.equal(a.releaseOnZero(tree), 'released')
    if (change === 'fence') host.refuse(a.record().launch)
    if (change === 'seal') host.seal(tree)
    const valid = change === 'unchanged'
    if (valid) assert.deepEqual(await a.run(0), pending)
    assert.equal(await host.delayed(), valid, change)
    assert.deepEqual(host.starts, valid ? [pending.attempt] : [])
    if (valid) {
      assert.deepEqual(await a.run(0), { ...pending, kind: 'running' })
      assert.equal(await host.delayed(), false)
      assert.deepEqual(host.starts, [pending.attempt])
    }
    if (change === 'pause') {
      assert.deepEqual(a.grantReceipt(), tree)
      assert.deepEqual(await a.run(0), pending)
      assert.deepEqual(host.releases, [])
      host.refuse(a.record().launch)
      host.seal(tree)
      assert.deepEqual(await a.run(0), { ...pending, kind: 'stopped' })
      assert.deepEqual(host.releases, [[pending.attempt, 'released']])
    }
  }
}

async function repeatedDelivery(t) {
  const host = machine(t), first = host.connect('A')
  const running = await first.run(0)
  assert.equal(running.kind, 'running')
  const duplicate = host.deliver(first.record().launch)
  first.close()
  const a = host.connect('A'), launch = a.record().launch
  const replay = host.deliver(launch), refused = host.refuse(launch)
  assert.deepEqual({ duplicate, replay, refused, count: host.starts.length },
    { duplicate: false, replay: false, refused: false, count: 1 })
  assert.equal(host.fenced.has(launch.binding), false)
  assert.deepEqual(await a.run(0, async () => undefined), { ...running, kind: 'unknown' })
  assert.deepEqual(await a.run(0), running)
  assert.deepEqual(host.releases, [])

  // Another binding in this project can start. Race its asynchronous session setup.
  host.delay = true
  const pending = await a.run(1)
  assert.equal(pending.kind, 'unknown')
  const other = a.record('43').launch
  assert.notEqual(other.binding, launch.binding)
  const sending = host.delayed()
  assert.deepEqual(host.starts, [running.attempt, pending.attempt])
  assert.equal(host.workers.has(pending.attempt), false)
  assert.equal(host.deliver(other), false)
  assert.equal(host.refuse(other), false)
  assert.equal(await sending, true)
  assert.deepEqual(await a.run(1), { ...pending, kind: 'running' })
  assert.deepEqual(host.starts, [running.attempt, pending.attempt])
}

async function oldControlSnapshot(t) {
  const host = machine(t), a = host.connect('A')
  a.db.exec('PRAGMA journal_mode=WAL')
  const reader = host.connect('A')
  reader.db.exec('BEGIN')
  assert.equal(reader.inspect().control.generation, '1')
  assert.equal(a.change('pause', '1').generation, '2')
  assert.equal(reader.inspect().control.generation, '1')
  assert.equal(await reader.run(0), 'unavailable')
  assert.equal(reader.change('resume', '1'), 'unavailable')
  assert.equal(await a.run(0), 'held')
  assert.equal(a.record(), undefined)
  assert.deepEqual(host.starts, [])
  assert.equal(a.change('resume', '2').generation, '3')
  const running = await a.run(0)
  assert.equal(running.kind, 'running')
  assert.equal(a.record().launch.generation, '3')
  assert.equal(reader.inspect().control.generation, '1')
  reader.db.exec('ROLLBACK')
  assert.deepEqual(await reader.run(0), running)
  assert.deepEqual(host.starts, [running.attempt])
}

async function disconnectedPeer(t) {
  const host = machine(t), a = host.connect('A'), b = host.connect('B')
  const running = await a.run(0), grant = a.grantReceipt()
  a.close()
  host.continuity.A = false
  const peer = await b.run(0)
  assert.equal(peer.kind ?? peer, 'running')
  assert.equal(await b.run(1), 'wait')
  assert.deepEqual(host.holds, [{ hold: 'full', resource: 'workers', open: 2, limit: 2 }])
  assert.deepEqual(host.releases, [])
  const replacement = host.connect('A')
  assert.equal(await replacement.run(0), 'unavailable')
  host.continuity.A = true
  assert.deepEqual(replacement.grantReceipt(), grant)
  assert.deepEqual(await replacement.run(0), running)
  assert.deepEqual(host.starts, [running.attempt, peer.attempt])
}

async function pauseAfterInterruption(t) {
  for (const cut of ['grant', 'launch', 'admission', 'start']) {
    const host = machine(t), first = host.connect('A')
    host.cut = cut
    await first.run(0)
    assert.equal(host.cut, undefined)
    const row = first.record(), tree = first.grantReceipt()
    first.close()
    const a = host.connect('A')
    host.preparersStopped.add(tree.binding)
    host.seal(tree)
    assert.equal(a.change('pause', '1').generation, '2')
    const unused = cut === 'grant' || cut === 'launch'
    // Inspect capacity before asking for any more work. Neither silence nor a pause proves non-start.
    assert.equal(a.replay(row), unused ? 'ended' : 'receipt', cut)
    assert.deepEqual(host.releases, unused ? [[row.attempt, 'released']] : [])
    assert.deepEqual(host.starts, cut === 'start' ? [row.attempt] : [])
    if (unused) assert.equal(await a.run(0), 'held')
  }
}

async function delayedCleanup(t) {
  const host = machine(t), a = host.connect('A')
  host.cut = 'launch'
  assert.equal((await a.run(0)).kind, 'unknown')
  const row = a.record(), tree = a.grantReceipt()
  host.seal(tree)
  assert.equal(a.change('pause', '1').generation, '2')
  assert.equal(a.replay(row), 'receipt') // The preparer can still act.
  host.preparersStopped.add(tree.binding)
  host.seal(tree, 1)
  host.reconcile('A')
  assert.equal(a.replay(row), 'receipt')
  host.seal(tree)
  a.damage(undefined)
  host.reconcile('A')
  assert.equal(a.replay(row), 'receipt')
  a.damage(row)
  host.denyRelease = true
  host.reconcile('A')
  assert.equal(a.replay(row), 'receipt')
  host.denyRelease = false
  host.reconcile('A')
  host.reconcile('A')
  assert.equal(a.replay(row), 'ended')
  assert.deepEqual(host.releases, [[row.attempt, 'released']])
  assert.deepEqual(host.starts, [])
}

async function queueChangesWhilePreparing(t) {
  const host = machine(t), a = host.connect('A')
  assert.equal(a.inspect().queue.revision, 'q1')
  host.preparing = () => a.changeQueue('q2')
  // Nothing else changes. Until the preparer is known stopped the old grant must stay open.
  assert.equal(await a.run(0), 'unavailable')
  const row = a.record(), tree = a.grantReceipt()
  assert.equal(row.launch, undefined)
  assert.equal(a.inspect().control.generation, '1')
  assert.equal(a.inspect().queue.revision, 'q2')
  assert.equal(await a.run(0, undefined, 'different input'), 'conflict')
  assert.deepEqual(host.starts, [])
  assert.deepEqual(host.releases, [])
  host.preparing = undefined
  host.preparersStopped.add(tree.binding)
  host.seal(tree)
  assert.equal(await a.run(0), 'wait')
  host.refresh()
  const retry = await a.run(0)
  assert.equal(retry.kind, 'running')
  assert.equal(retry.attempt, row.attempt)
  assert.equal(a.record().launch.snapshot, 'q2')
  assert.notEqual(a.grantReceipt().grant, tree.grant)
  assert.equal(a.replay(row), 'ended')
  assert.deepEqual(host.releases, [[row.attempt, 'released']])
  assert.deepEqual(host.starts, [row.attempt])
}

async function reloadWhileRunning(t) {
  const host = machine(t), a = host.connect('A')
  host.cut = 'start'
  const lost = await a.run(0)
  assert.equal(lost.kind, 'unknown')
  const before = a.inspect(), original = a.record()
  assert.equal(a.change('reload', '1', 'more-turns').generation, '2')
  a.close()
  const replacement = host.connect('A')
  assert.notEqual(replacement.inspect().settings.revision, before.settings.revision)
  assert.deepEqual(await replacement.run(0), { ...lost, kind: 'running' })
  assert.equal(await replacement.run(0, undefined, 'different input'), 'conflict')
  assert.deepEqual(replacement.record(), original)
  assert.deepEqual(host.starts, [lost.attempt])
  assert.deepEqual(host.releases, [])
}

// The client and worker have separate connections to the same project journal.
function journal(file, handles) {
  const db = new DatabaseSync(file)
  handles.push(db)
  db.exec('CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY, data BLOB)')
  function read(key) {
    const row = db.prepare('SELECT data FROM records WHERE key=?').get(key)
    if (row) return deserialize(row.data)
  }
  function save(key, data) {
    db.prepare('REPLACE INTO records VALUES (?, ?)').run(key, serialize(data))
  }
  const sessions = { transact(attempt, decide) {
    const { result, save: next } = decide(read(attempt))
    if (next) save(attempt, next)
    return result
  } }
  return { db, read, save, sessions }
}

function settings(project, revision) {
  const base = project === 'A' ? 1 : 3
  const turns = revision === 'bad' ? -1 : revision === 'more-turns' ? 2 : base
  const field = { default: 2, valid: n => Number.isSafeInteger(n) && n > 0 }
  return resolveSettings({ project, activeRun: project, nowMs: 10,
    owners: [{ id: 'worker', revision: 'v1', fields: { turns: field } }],
    profile: { revision: 'base', values: {} },
    projectValues: { revision, values: { worker: { turns } } } })
}

function payload(job) {
  return job.payload ?? { inputHash: job.intent.intentDigest, deadlineMs: 500, limitRef: job.grant, revision: job.revision }
}

async function openWorker(job, sessions, turns, host) {
  const { attempt, revision } = job
  const binding = { attempt, route: 'local', model: 'fixture', account: job.project, role: 'worker' }
  const handle = await openSession({
    binding, step: 'build', revision, hosted: false, required: [], optional: [], maxGuideBytes: 0,
    progressIntervalMs: 0, tools: { required: [], permitted: [] },
    limits: { turns, deadlineMs: payload(job).deadlineMs, callsPerTurn: 1, spendCap: 'fixture' },
  }, {
    async open() { return 'session/' + attempt },
    async restrict(session, rules) { return { session, ...rules, revision, role: binding.role, model: binding.model } },
  }, sessions, () => host.nowMs, () => !host.fenced.has(job.binding))
  assert.equal(handle.kind, 'ready')
  return {
    receipt: { binding, ...payload(job), disposition: 'Started', events: 'session', session: handle.session, turn: 0 },
    mark: percent => handle.milestone({ key: String(percent), step: 'build', percent, attempt }),
  }
}

// The parent owns both workers. The provider, gates, workspace, worker tree and clock are simulated.
function machine(t, fault) {
  const root = mkdtempSync(join(tmpdir(), 'peers-')), handles = []
  t.after(() => {
    for (const db of handles) if (db.isOpen) db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const projects = new Map()
  const physical = { host: 'H', boot: '1' }
  const zero = { pids: 0, cpuMillis: 0, memoryBytes: 0, diskBytes: 0 }
  const sample = { ...physical, takenMs: 10, free: { ...zero, diskBytes: 100 }, used: [] }
  // One simulated host lock serializes local decisions. No await crosses this boundary.
  let busy = false
  function locked(decide) {
    if (busy) throw Error('gate busy')
    busy = true
    try { return decide() } finally { busy = false }
  }
  // The independent host witnesses survive client replacement. Do not derive trust from a reopened file.
  const trees = new Map()
  const started = new Set(), refusals = new Map()
  const capacity = join(root, 'capacity.db')
  // The worker checks the live owner's facts in the same critical section as the counted start.
  function deliver(job) {
    if (started.has(job.binding) || host.fenced.has(job.binding) || trees.get(job.binding)?.sealed) return false
    try {
      if (!projects.get(job.project)?.canStart(job)) return false
    } catch { return false }
    started.add(job.binding) // A session or a reply may arrive much later.
    host.starts.push(job.attempt)
    return true
  }
  const host = { workers: new Map(), fenced: new Set(), preparersStopped: new Set(),
    starts: [], releases: [], cancelled: [], nowMs: 11, connect, capacity,
    continuity: { A: true, B: true, capacity: true }, permitted: { A: true, B: true },
    interrupt(stage) {
      if (this.cut !== stage) return
      this.cut = undefined
      throw Error('interrupted after ' + stage)
    },
    deliver: job => locked(() => deliver(job)),
    reconcile: project => locked(() => projects.get(project)?.releaseUnused()),
    refuse(job) {
      return locked(() => {
        if (started.has(job.binding)) return false
        this.fenced.add(job.binding)
        refusals.set(job.binding, { attempt: job.attempt, intentDigest: job.intent.intentDigest, ...payload(job),
          requestRef: job.binding, disposition: 'ProvenNonStart', nonStart: 'denied', fenced: 'attempt' })
        return true
      })
    },
    seal(tree, members = 0, sealed = true) {
      trees.set(tree.binding, { ...tree, sealed, members })
    },
    refresh() { sample.takenMs = ++this.nowMs } }
  const owner = {
    current: command => ({ ...physical, nowMs: host.nowMs, sample, maxAgeMs: 100, protect: zero,
      allowed: host.continuity.capacity && host.capacity === capacity && (command.action !== 'release' || !host.denyRelease),
      ceilings: [{ name: 'workers', kind: 'worker', limit: 2 }] }),
    observe: tree => trees.get(tree.binding) ?? null,
  }

  function connect(project, copy) {
    // Keep a project-owned connection outside every client's transaction and lifetime.
    if (!projects.has(project)) projects.set(project, connection(project))
    return connection(project, projects.get(project), copy)
  }

  function connection(project, authority, copy) {
    const dir = join(root, project), file = copy ?? join(dir, 'project.db')
    mkdirSync(dir, { recursive: true })
    const sharedFile = authority ? host.capacity : capacity
    const shared = new DatabaseSync(sharedFile)
    handles.push(shared)
    const { db, read, save, sessions } = journal(file, handles)
    const target = { host: 'H', project, instance: 'local' }
    const witnesses = authority?.witnesses ?? new Map()
    const registry = () => ({ grantRevision: 'g1', projects: [project], entries: [authority.control()] })
    if (!authority) {
      save('control', { ...target, generation: '1', paused: false, applied: 'base', pending: null, receipts: new Map() })
      const order = [project + '/42', project + '/43']
      save('queue', { queue: project, revision: 'q1', order, projects: Object.fromEntries(order.map(key => [key, project])),
        accounts: [], weights: { [project]: 1 }, holds: [], weeklyBps: {} })
    }
    function readQueue() {
      const head = read('queue')
      const queue = readQueueGroups({ queue: project, expected: head.revision, project },
        { read: () => head, allowed: id => id === project })
      if (typeof queue === 'string') throw Error('uncertain queue')
      return { ...queue, holds: head.holds }
    }
    function inspect() {
      const control = read('control')
      return { control, settings: settings(project, control.applied), queue: readQueue() }
    }
    function change(action, expectedGeneration, settingsRevision) {
      if (copy || !host.continuity[project] || !db.isOpen || db.isTransaction) return 'unavailable'
      return changeGeneration({ ...target, action, expectedGeneration, settingsRevision, key: action }, {
        transact: (_, decide) => locked(() => {
          const control = read('control')
          let previous
          const result = decide({ registry, actor: 'operator', read: () => control,
            validate: (_, rev) => !settings(project, rev).error, nextGeneration: row => String(Number(row.generation) + 1),
            releaseUnused(scope) { previous = scope } })
          // Save the generation first. Cleanup can then be retried without resuming the project.
          save('control', control)
          if (previous) authority.releaseUnused(previous.generation)
          return result
        }),
      })
    }
    const continuous = () => host.continuity.capacity && host.continuity[project] &&
      !copy && sharedFile === capacity && host.capacity === capacity
    const stamp = value => value && createHash('sha256').update(JSON.stringify(value)).digest('hex')
    function remember(record) {
      save(record.intent.key, record)
      witnesses.set(record.intent.key, stamp(record))
    }
    // Look up the original by key. bindAttempt and Runner compare the caller's intent with that original.
    function current({ key }) {
      if (!continuous() || db.isTransaction || shared.isTransaction) throw Error('uncertain store')
      const row = read(key)
      if (stamp(row) !== witnesses.get(key) || (row && row.intent.key !== key)) throw Error('missing or changed preparation')
      return row
    }

    function live(job) {
      const queue = readQueue(), work = project + '/' + job.work
      return { ...read('control'), allowed: continuous() && host.permitted[project] === true,
        holdsClear: queue.order.includes(work) && !queue.holds.includes(work),
        claim: null, revision: 'main', snapshot: queue.revision }
    }
    function canStart(job) {
      const now = live(job)
      if (!now.allowed || now.paused !== false || !now.holdsClear) return false
      for (const field of ['host', 'project', 'instance', 'generation', 'claim', 'revision', 'snapshot'])
        if (now[field] !== job[field]) return false
      const row = current(job.intent)
      if (!row?.launch || row.ended || row.retired || !isDeepStrictEqual(row.launch, { ...job, payload: payload(job) })) return false
      return fault === 'trust queued grant' || inspectGrant(row).status === 'admitted'
    }

    // A missing dispatch must not allocate on replay. Existing grants need no capacity sample.
    function replay(row) {
      return reserveHost(row.request, shared, { ...owner, current: command => ({ ...owner.current(command), sample: null }) })
    }
    function inspectGrant(row) {
      const result = replay(row)
      if (result.kind !== (row.ended ? 'ended' : 'receipt')) throw Error('uncertain capacity')
      const { tree } = result
      const job = row.launch ?? { ...row, grant: tree.grant }
      if (job.grant !== tree.grant || (row.launch && job.binding !== tree.binding)) throw Error('wrong tree')
      const status = inspectAdmission(row.intent, db, { attempt: row.attempt, payload: payload(job) })
      if (status === 'unknown' || (status === 'admitted' && !row.launch)) throw Error('uncertain launch')
      return { tree, status }
    }

    function settle(row, tree, admitted) {
      if (!host.preparersStopped.has(tree.binding) || (admitted && !host.fenced.has(tree.binding))) return false
      const result = reserveHost({ ...tree, action: 'release' }, shared, owner)
      if (result.kind !== 'released') return false
      remember({ ...row, ended: admitted, retired: !admitted })
      host.releases.push([row.attempt, result.kind])
      return true
    }

    function releaseUnused(generation) {
      // A control change targets the superseded generation. While paused the operator can revisit older holds.
      if (!continuous() || (generation === undefined && read('control')?.paused !== true)) return
      for (const key of witnesses.keys()) {
        try {
          const row = current({ key })
          if (row.retired || row.ended || (generation !== undefined && row.generation !== generation)) continue
          const { tree, status } = inspectGrant(row)
          if (status === 'reserved') settle(row, tree, false)
        } catch { /* Uncertain preparations keep their grants. */ }
      }
    }
    if (!authority) return { control: () => read('control'), witnesses, live, canStart, releaseUnused }

    function acquire(job) {
      const old = current(job.intent)
      if (old && old.attempt !== job.attempt) return
      if (old && !old.retired) {
        const { tree, status } = inspectGrant(old)
        if (status !== 'reserved' || !settle(old, tree, false)) return
      }
      const id = randomUUID()
      const request = { ...physical, project, attempt: job.attempt, dispatch: id, binding: 'tree/' + id,
        digest: job.intent.intentDigest, action: 'reserve', kind: 'worker', need: { ...zero, diskBytes: 10 } }
      const row = { ...job, request, revision: 'main' }
      save('work/' + job.work, job.intent.key)
      remember(row)
      const result = reserveHost(request, shared, owner)
      if (result.kind === 'held') {
        remember({ ...row, retired: true })
        host.holds = result.holds
      }
      if (result.kind !== 'granted') return
      host.interrupt('grant')
      return result.tree.grant
    }
    const receipt = async binding => host.workers.get(binding.attempt)?.receipt
    function recover(job, after, lookup = receipt) {
      return recoverAttempt(job.intent.key, after, { reservations: db, sessions, lookup,
        access: id => id === job.attempt ? 'result' : undefined,
        refusal: async () => refusals.get(job.binding),
        async cancel(id) { host.cancelled.push(id) } })
    }

    function run(index, lookup, input = 'build') {
      if (!continuous() || !db.isOpen || !shared.isOpen || db.isTransaction || shared.isTransaction) return 'unavailable'
      let state
      try { state = inspect() } catch { return 'unavailable' }
      const { queue, settings } = state
      const work = queue.order[index].split('/')[1]
      const dispatch = { work, key: work, claim: null, intentDigest: stamp({ work, input }) }
      let stopped
      const runner = {
        find(intent) {
          const row = current(intent)
          if (row && !row.retired && inspectGrant(row).status === 'admitted') return row.launch
        },
        reserve: intent => reserveAttempt(intent, db),
        admit(job) {
          const row = current(job.intent), launch = { ...job, payload: payload(job) }
          if (fault !== 'admit first') remember({ ...row, launch })
          host.interrupt('launch')
          if (host.cut === 'admission') db.exec('PRAGMA journal_mode=WAL')
          const result = reserveAttempt(job.intent, db, { attempt: job.attempt, payload: launch.payload })
          host.interrupt('admission')
          if (fault === 'admit first') remember({ ...row, launch })
          return result.admitted === true
        },
        async start(job) {
          host.preparersStopped.add(job.binding)
          async function send() {
            if (!deliver(job)) return
            const worker = await openWorker(job, journal(file, handles).sessions, settings.effective.worker.turns, host)
            host.workers.set(job.attempt, worker)
            host.interrupt('start')
            return { attempt: job.attempt, grant: job.grant, status: 'running' }
          }
          if (!host.delay) return send()
          let pending = true
          host.delayed = async () => {
            if (!pending) return false
            pending = false
            return (await locked(send)) !== undefined
          }
        },
        async lookup(job) {
          const observed = await recover(job, 0, lookup)
          if (observed === 'uncertain') return
          if (observed.disposition === 'Started') return { attempt: observed.attempt, grant: job.grant, status: 'running' }
          if (observed.disposition === 'Terminal' ||
              (observed.disposition === 'ProvenNonStart' && observed.requestRef === job.binding)) {
            stopped = job
            return { attempt: observed.attempt, grant: job.grant, status: 'stopped' }
          }
        },
      }
      const grant = {
        acquire,
        release(job) {
          locked(() => {
            const row = current(job.intent)
            if (!row || row.retired || row.attempt !== job.attempt) throw Error('wrong preparation')
            const { tree, status } = inspectGrant(row)
            if (tree.grant !== job.grant || (status === 'admitted' && stopped !== job)) throw Error('unconfirmed')
            if (!row.ended && !settle(row, tree, status === 'admitted')) throw Error('still occupied')
          })
        },
      }
      const ports = {
        runner, grant,
        gate(job, decide) {
          return locked(() => {
            const now = authority.live(job)
            if (!now.allowed) return decide(now)
            const row = job.attempt && current(job.intent)
            const tree = row && !row.retired && !row.ended && !host.preparersStopped.has(row.request.binding) &&
              !trees.get(row.request.binding)?.sealed && inspectGrant(row).tree
            return decide({ ...now, attempt: row?.attempt, grant: tree?.grant, binding: tree?.binding })
          })
        },
        async workspace({ attempt, grant, revision }) {
          await host.preparing?.()
          return { attempt, grant, head: revision, path: join(dir, attempt, grant) }
        },
        async isolation(job) {
          return { attempt: job.attempt, grant: job.grant, binding: current(job.intent).request.binding }
        },
      }
      return projectAction({ ...target, action: 'inspect' }, registry, scope => bindAttempt(scope, dispatch, ports))
    }
    function record(work = '42') {
      const key = read('work/' + work)
      return key && read(key)
    }
    function grantReceipt() {
      const row = record()
      const result = replay(row)
      assert.equal(result.kind, 'receipt')
      if (row.launch) assert.equal(result.tree.grant, row.launch.grant)
      return result.tree
    }
    return {
      run, inspect, change, grantReceipt, record, db, shared, file,
      changeQueue: revision => locked(() => save('queue', { ...read('queue'), revision })),
      damage: row => row ? save(read('work/42'), row) : db.prepare('DELETE FROM records WHERE key=?').run(read('work/42')),
      // Negative control only. The owner mistakes a momentary count for a durable seal.
      releaseOnZero: tree => reserveHost({ ...tree, action: 'release' }, shared,
        { ...owner, observe: seen => ({ ...seen, members: 0, sealed: true }) }).kind,
      replay: row => replay(row).kind,
      read: cursor => recover(record().launch, cursor),
      close() { db.close(); shared.close() },
    }
  }
  return host
}
