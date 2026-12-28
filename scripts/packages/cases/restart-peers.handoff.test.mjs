import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { resolveSettings } from '@aiur/configuration/resolve'
import { readQueueGroups } from '@aiur/group-queue/queue'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { openSession } from '@aiur/group-runner/session'
import { reserveHost } from '@aiur/host-capacity/grants'
import { projectAction } from '@aiur/project-runtime/context'
import { changeGeneration } from '@aiur/project-runtime/generation'
import { bindAttempt } from '@aiur/project-runtime/launch'

test('replacing a paused client under load preserves both workers until confirmed exit and a fresh sample', async t => {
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
  const before = b.inspect()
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
  assert.equal(a.change('reload', '1', 'bad').kind, 'invalid-settings')
  assert.equal(a.change('pause', '1').generation, '2')
  a.close()
  const replacement = host.connect('A')
  assert.equal(replacement.change('resume', '1'), 'stale')
  const current = replacement.inspect()
  assert.deepEqual([current.control.paused, current.control.pending, current.settings.effective.worker.turns], [true, 'bad', 1])
  assert.equal(await replacement.run(1), 'held')
  const unknown = { ...runningA, kind: 'unknown' }
  assert.deepEqual(await replacement.run(0, async () => undefined), unknown)
  assert.equal(await b.run(1), 'wait')
  assert.deepEqual(host.releases, [])
  assert.deepEqual([replacement.grantReceipt(), b.grantReceipt()], slots)
  assert.equal(peer.mark(65), true)
  const progress = await b.read(0)
  assert.deepEqual(progress.events.map(e => [e.attempt, e.cursor, e.percent]), [[runningB.attempt, 1, 65]])
  assert.deepEqual(b.inspect(), before)
  assert.deepEqual(await b.run(0), runningB)

  blocked.resolve(worker.receipt)
  assert.equal(await old, 'stale')
  assert.deepEqual(await replacement.run(0, async () => peer.receipt), unknown)
  assert.equal(worker.mark(55), true)
  const replay = await replacement.read(1)
  assert.deepEqual(replay.events.map(e => [e.attempt, e.cursor, e.percent]), [[runningA.attempt, 2, 55]])
  assert.deepEqual((await replacement.read(2)).events, [])
  assert.deepEqual(await replacement.run(0), runningA)
  assert.deepEqual([replacement.grantReceipt(), b.grantReceipt()], slots)
  assert.equal(replacement.inspect().control.paused, true)
  assert.deepEqual(host.starts, [runningB.attempt, runningA.attempt])
  assert.deepEqual(host.releases, [])
  assert.equal(await b.run(1), 'wait')

  worker.receipt = { ...worker.receipt, disposition: 'Terminal', exit: 0 }
  host.sealed.add(runningA.attempt)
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
  assert.equal(peer.mark(80), true)
  assert.deepEqual(b.grantReceipt(), slots[1])
  assert.deepEqual((await b.read(1)).events.map(e => [e.cursor, e.percent]), [[2, 80]])
  assert.deepEqual(await b.run(0), runningB)
  assert.deepEqual(b.inspect(), before)
  assert.deepEqual(host.cancelled, [])
})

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
  const turns = revision === 'bad' ? -1 : project === 'A' ? 1 : 3
  const field = { default: 2, valid: n => Number.isSafeInteger(n) && n > 0 }
  return resolveSettings({ project, activeRun: project, nowMs: 10,
    owners: [{ id: 'worker', revision: 'v1', fields: { turns: field } }],
    profile: { revision: 'base', values: {} },
    projectValues: { revision, values: { worker: { turns } } } })
}

function payload(job) {
  return { inputHash: job.intent.intentDigest, deadlineMs: 500, limitRef: job.grant, revision: job.revision }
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
  }, sessions, () => host.nowMs, () => !host.sealed.has(attempt))
  assert.equal(handle.kind, 'ready')
  return {
    receipt: { binding, ...payload(job), disposition: 'Started', events: 'session', session: handle.session, turn: 0 },
    mark: percent => handle.milestone({ key: String(percent), step: 'build', percent, attempt }),
  }
}

// Local stores are real. The provider, gates, workspace, process tree and clock are simulated.
function machine(t) {
  const root = mkdtempSync(join(tmpdir(), 'peers-')), handles = []
  t.after(() => {
    for (const db of handles) if (db.isOpen) db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const projects = ['A', 'B'], clients = new Map()
  const registry = () => ({ grantRevision: 'g1', projects, entries: [...clients.values()].map(c => c.read('control')) })
  const physical = { host: 'H', boot: '1' }
  const zero = { pids: 0, cpuMillis: 0, memoryBytes: 0, diskBytes: 0 }
  const sample = { ...physical, takenMs: 10, free: { ...zero, diskBytes: 100 }, used: [] }
  const host = { workers: new Map(), sealed: new Set(), starts: [], releases: [], cancelled: [], nowMs: 11, connect,
    refresh() { sample.takenMs = ++this.nowMs } }
  const owner = {
    current: () => ({ ...physical, nowMs: host.nowMs, sample, allowed: true, maxAgeMs: 100, protect: zero,
      ceilings: [{ name: 'workers', kind: 'worker', limit: 2 }] }),
    observe: tree => host.sealed.has(tree.binding) ? { ...tree, sealed: true, members: 0 } : null,
  }

  function connect(project) {
    const dir = join(root, project), file = join(dir, 'project.db')
    mkdirSync(dir, { recursive: true })
    const shared = new DatabaseSync(join(root, 'capacity.db'))
    handles.push(shared)
    const local = journal(file, handles)
    const { db, read, save, sessions } = local
    const target = { host: 'H', project, instance: 'local' }
    clients.set(project, local)
    if (!read('control')) {
      save('control', { ...target, generation: '1', paused: false, applied: 'base', pending: null, receipts: new Map() })
      const order = [project + '/42', project + '/43']
      save('queue', { queue: project, revision: 'q1', order, projects: Object.fromEntries(order.map(key => [key, project])),
        accounts: [], weights: { [project]: 1 }, holds: [], weeklyBps: {} })
    }
    function inspect() {
      const control = read('control')
      const queue = readQueueGroups({ queue: project, expected: 'q1', project }, { read: () => read('queue'), allowed: id => id === project })
      return { control, settings: settings(project, control.applied), queue }
    }
    function change(action, expectedGeneration, settingsRevision) {
      return changeGeneration({ ...target, action, expectedGeneration, settingsRevision, key: action }, {
        transact(_, decide) {
          const control = read('control')
          const result = decide({ registry, actor: 'operator', read: () => control,
            validate: (_, rev) => !settings(project, rev).error, nextGeneration: row => String(Number(row.generation) + 1),
            releaseUnused() {} })
          save('control', control)
          return result
        },
      })
    }
    const reserve = job => reserveHost({
      ...physical, project, attempt: job.attempt, dispatch: job.intent.key, binding: job.attempt,
      digest: job.intent.intentDigest, action: 'reserve', kind: 'worker', need: { ...zero, diskBytes: 10 },
    }, shared, owner)
    const grant = {
      acquire(job) {
        const result = reserve(job)
        if (result.kind === 'granted') return result.tree.grant
        host.holds = result.holds
      },
      release(job) {
        const result = reserveHost({ ...physical, grant: job.grant, binding: job.attempt, action: 'release' }, shared, owner)
        host.releases.push([job.attempt, result.kind])
      },
    }
    const receipt = async binding => host.workers.get(binding.attempt)?.receipt
    function recover(job, after, lookup = receipt) {
      return recoverAttempt(job.intent.key, after, { reservations: db, sessions, lookup,
        access: id => id === job.attempt ? 'result' : undefined,
        async cancel(id) { host.cancelled.push(id) } })
    }

    function run(index, lookup) {
      const { queue, settings } = inspect()
      const work = queue.order[index].split('/')[1]
      const dispatch = { work, key: work, claim: null, intentDigest: settings.revision }
      const runner = {
        find: intent => read(intent.key),
        reserve: intent => reserveAttempt(intent, db),
        admit(job) {
          const result = reserveAttempt(job.intent, db, { attempt: job.attempt, payload: payload(job) })
          if (result.admitted) {
            save(job.intent.key, job)
            save('work/' + job.work, job.intent.key)
          }
          return result.admitted === true
        },
        async start(job) {
          host.starts.push(job.attempt)
          const worker = await openWorker(job, journal(file, handles).sessions, settings.effective.worker.turns, host)
          host.workers.set(job.attempt, worker)
          return { attempt: job.attempt, grant: job.grant, status: 'running' }
        },
        async lookup(job) {
          const observed = await recover(job, 0, lookup)
          if (observed === 'uncertain') return
          if (observed.disposition === 'Started') return { attempt: observed.attempt, grant: job.grant, status: 'running' }
          if (observed.disposition === 'Terminal') return { attempt: observed.attempt, grant: job.grant, status: 'stopped' }
        },
      }
      const ports = {
        runner, grant,
        gate(job, decide) {
          const reservation = job.attempt && reserve(job)
          const tree = reservation?.kind === 'receipt' && reservation.tree
          return decide({ ...clients.get(project).read('control'), allowed: true, holdsClear: true, claim: null,
            revision: 'main', snapshot: queue.revision, attempt: tree?.binding, grant: tree?.grant, binding: tree?.binding })
        },
        async workspace({ attempt, grant, revision }) { return { attempt, grant, head: revision, path: join(dir, attempt) } },
        async isolation({ attempt, grant }) { return { attempt, grant, binding: attempt } },
      }
      return projectAction({ ...target, action: 'inspect' }, registry, scope => bindAttempt(scope, dispatch, ports))
    }
    const original = () => read(read('work/42'))
    function grantReceipt() {
      const job = original()
      const result = reserve(job)
      assert.equal(result.kind, 'receipt')
      assert.equal(result.tree.grant, job.grant)
      return result.tree
    }
    return {
      run, inspect, change, grantReceipt,
      read: cursor => recover(original(), cursor),
      close() { db.close(); shared.close() },
    }
  }
  return host
}
