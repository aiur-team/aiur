import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import type { Observation } from '../src/profile.ts'
import { qualifyProfile, type DisposableHost, type BuildReport } from './host-profile.mts'

const target = { kind: 'local', host: 'test', boot: 'b1', grant: 'g1' } as const
const profile = {
  workspaceRef: 'disposable', profileHash: 'offline', access: 'read', network: 'none',
  memoryBytes: '268435456', cpuMillis: 500, deadlineMs: 20,
} as const
const request = { target, ...profile }
const observation: Observation = {
  target, binding: 'sandbox', expiresAtMs: 18, effective: profile,
  enforcement: { access: 'tree', network: 'tree', memoryBytes: 'tree', cpuMillis: 'tree', deadlineMs: 'tree' },
}

// Recorded shapes only. No machine or isolation mechanism is certified by replaying these cases.
function fixture() {
  const report: BuildReport = {
    reader: 'inspector', nowMs: 5, built: true, inputsUnchanged: true,
    worker: { id: 'worker', markerSeen: false, observed: structuredClone(observation) },
    helper: { id: 'helper', markerSeen: false, observed: structuredClone(observation) },
  }
  const calls: string[] = []
  const state = {
    prerequisite: true, markerPresent: true, live: structuredClone(observation),
    members: 0, sealed: true, reader: 'fresh', boot: 'b1', grant: 'g1', unavailable: false,
  }
  const host: DisposableHost = {
    kind: 'simulated',
    async probe() {
      return { observed: observation, nowMs: 1, markerPresent: state.markerPresent, prerequisite: state.prerequisite }
    },
    async admit(_, decide) {
      const { result, use } = decide({ observed: state.live, attempt: 'check', nowMs: 2 })
      if (use) calls.push('spent')
      return result
    },
    async start() { calls.push('start'); return { worker: 'worker' } },
    async inspect() { calls.push('inspect'); return report },
    async stop() { calls.push('stop') },
    async reopen(tree) {
      calls.push('reopen')
      if (state.unavailable) throw new Error('unreadable')
      const { reader, members, sealed, boot, grant } = state
      return { reader, tree: { ...tree, boot, grant, members, sealed } }
    },
    capacity: {
      async released() { return null },
      async release(tree) { calls.push('release'); return tree },
    },
  }
  return { host, calls, state, report, run: () => qualifyProfile(request, 'check', host) }
}

const marker = 'AIUR_DISPOSABLE_HOST_CHECK'

// The two threads check the fixture build and environment only. They cannot establish a native tree cap.
if (isMainThread) {
  test('a local build and helper never inherit the host marker or qualify a thread-only setup', async t => {
    const prior = process.env[marker]
    process.env[marker] = 'synthetic'
    let worker: Worker | undefined
    t.after(async () => {
      if (prior === undefined) delete process.env[marker]
      else process.env[marker] = prior
      await worker?.terminate()
    })

    const { host, report, state, calls, run } = fixture()
    state.markerPresent = process.env[marker] === 'synthetic'
    state.unavailable = true
    host.start = async () => {
      worker = new Worker(new URL(import.meta.url), { env: {}, execArgv: [], workerData: 'worker' })
      return { worker: 'worker' }
    }
    host.inspect = async () => {
      const [build] = await once(worker!, 'message', { signal: AbortSignal.timeout(5000) })
      report.worker.markerSeen = build.workerSaw
      report.helper.markerSeen = build.helperSaw
      report.built = build.result === 'FIXTURE'
      for (const member of [report.worker, report.helper]) delete member.observed.effective.memoryBytes
      return report
    }
    host.stop = async () => { await worker!.terminate() }
    const result = await run()
    assert.equal(result.report?.built, true)
    assert.equal(result.report?.worker.markerSeen, false)
    assert.equal(result.report?.helper.markerSeen, false)
    assert.equal(result.kind, 'unqualified')
    assert.equal(result.cancelled, true)
    assert.equal(worker?.threadId, -1)
    assert.equal(result.cleanup?.kind, 'cleanupUnknown')
    assert.ok(!calls.includes('release'))
  })

  test('missing prerequisite and a cap lost before admission start no worker', async () => {
    const missing = fixture()
    missing.state.prerequisite = false
    assert.equal((await missing.run()).kind, 'unsupported')
    assert.deepEqual(missing.calls, [])
    const weakened = fixture()
    weakened.state.live.enforcement.memoryBytes = 'command'
    assert.equal((await weakened.run()).kind, 'unsupported')
    assert.deepEqual(weakened.calls, [])
  })

  test('a simulated worker and helper exercise the whole lifecycle without qualifying this host', async () => {
    const { run, calls } = fixture()
    const result = await run()
    assert.equal(result.kind, 'unqualified')
    assert.deepEqual(calls, ['spent', 'start', 'inspect', 'stop', 'reopen', 'release'])
    assert.deepEqual(result.cleanup, {
      kind: 'observed', host: target.host, boot: target.boot, binding: 'sandbox', treeEmpty: true, released: true,
    })
    assert.equal(result.cancelled, true)
    assert.equal(result.report?.helper.observed.effective.memoryBytes, profile.memoryBytes)
  })

  test('an accepted cap flag is insufficient when either effective profile differs', async () => {
    for (const member of ['worker', 'helper'] as const) {
      for (const control of ['access', 'network', 'memoryBytes', 'cpuMillis', 'deadlineMs'] as const) {
        const { run, calls, report } = fixture()
        report[member].observed.enforcement[control] = 'command'
        const result = await run()
        assert.equal(result.kind, 'unqualified')
        assert.equal(result.reason, 'effective controls differ')
        assert.deepEqual(calls.slice(-3), ['stop', 'reopen', 'release'])
      }
      const missing = fixture()
      delete missing.report[member].observed.effective.memoryBytes
      const result = await missing.run()
      assert.equal(result.reason, 'effective controls differ')
      assert.equal(result.report?.[member].observed.effective.memoryBytes, undefined)
      assert.deepEqual(missing.calls.slice(-3), ['stop', 'reopen', 'release'])
      const leaked = fixture()
      leaked.report[member].markerSeen = true
      assert.equal((await leaked.run()).reason, 'host environment not isolated')
    }
  })

  test('no release on a surviving helper, changed boot or grant, stale count or unreadable host', async () => {
    for (const patch of [
      { members: 1 }, { boot: 'b2' }, { grant: 'g2' }, { sealed: false },
      { reader: 'inspector' }, { reader: '' }, { unavailable: true },
    ]) {
      const { state, calls, run } = fixture()
      Object.assign(state, patch)
      const result = await run()
      assert.equal(result.reason, 'cancellation or cleanup unconfirmed')
      assert.deepEqual(calls.slice(-2), ['stop', 'reopen'])
      assert.ok(!calls.includes('release'))
    }
  })

  test('a missing build report or ambiguous start still cancels the original tree once', async () => {
    for (const failure of ['inspect', 'start'] as const) {
      const { calls, host, run } = fixture()
      host[failure] = async () => { calls.push(failure); throw new Error('disconnected') }
      const result = await run()
      assert.equal(result.kind, 'unqualified')
      assert.equal(result.cancelled, true)
      assert.deepEqual(calls.slice(-3), ['stop', 'reopen', 'release'])
      assert.equal(calls.filter(call => call === 'start').length, 1)
    }
  })

  test('synthetic replay of native reports needs every observation, including a fresh terminal read', async () => {
    let cases = 0
    let matched = 0
    for (const native of [true, false]) for (const worker of [true, false]) for (const helper of [true, false]) {
      for (const marker of [true, false]) for (const empty of [true, false]) for (const fresh of [true, false]) {
        const { host, report, state, run } = fixture()
        host.kind = native ? 'native' : 'simulated'
        if (!worker) report.worker.observed.effective.memoryBytes = '1024'
        if (!helper) report.helper.observed.effective.memoryBytes = '1024'
        report.helper.markerSeen = marker
        state.members = empty ? 0 : 1
        state.reader = fresh ? 'fresh' : report.reader
        const result = await run()
        if (result.kind === 'qualified') {
          assert.deepEqual([native, worker, helper, marker, empty, fresh], [true, true, true, false, true, true])
          matched++
        }
        cases++
      }
    }
    assert.deepEqual([cases, matched], [64, 1])
  })
} else if (workerData === 'worker') {
  const helper = new Worker(new URL(import.meta.url), { workerData: 'helper' })
  const [built] = await once(helper, 'message', { signal: AbortSignal.timeout(3000) })
  parentPort!.postMessage({ workerSaw: marker in process.env, ...built })
  parentPort!.on('message', () => {})
} else if (workerData === 'helper') {
  parentPort!.postMessage({ helperSaw: marker in process.env, result: 'fixture'.toUpperCase() })
  parentPort!.on('message', () => {})
}
