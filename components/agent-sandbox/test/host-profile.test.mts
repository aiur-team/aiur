import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import test, { type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Tree } from '../src/cleanup.ts'
import type { Observation } from '../src/profile.ts'
import { qualifyProfile, type ProfileHost, type Report, type Seen } from './host-profile.mts'

const target = { kind: 'local', host: 'alpha', boot: 'b1', grant: 'g1' } as const
const profile = { workspaceRef: 'fixture', profileHash: 'policy-1', access: 'workspace', network: 'none', memoryBytes: '268435456', cpuMillis: 500, deadlineMs: 5000 } as const
const request = { ...profile, target }
const observed: Observation = {
  target, binding: 'X', expiresAtMs: 4000, effective: profile,
  enforcement: { access: 'tree', network: 'tree', memoryBytes: 'tree', cpuMillis: 'tree', deadlineMs: 'tree' },
}
const MARKER = 'AIUR_FIXTURE_MARKER', marker = 'harmless-host-only-value'

// The worker starts one helper. Each prints its own environment and then waits.
const helper = "console.log(JSON.stringify({ role: 'helper', pid: process.pid, env: process.env }));setInterval(() => {}, 1000)"
const worker = "const { spawn } = require('node:child_process');console.log(JSON.stringify({ role: 'worker', pid: process.pid, env: process.env }));" +
  "spawn(process.execPath, ['-e', process.argv[1]], { stdio: 'inherit', detached: process.argv[2] === 'escape' });setInterval(() => {}, 1000)"
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

// Real Node processes in one process group. Memory and CPU limits are only simulated values.
function machine(t: TestContext, options: { env?: Record<string, string>, escape?: boolean } = {}) {
  const pids: number[] = []
  let child: ChildProcess | undefined
  const f = {
    started: 0, observers: 0, stops: 0, missing: [] as string[], used: undefined as string | undefined, loseStart: false,
    live: observed as Observation | null, caps: { memoryBytes: '268435456', cpuMillis: 500 } as Pick<Seen, 'memoryBytes' | 'cpuMillis'>,
    alter: (seen: Seen): Seen | null => seen, reports: [] as (Report & { pid: number })[], freed: [] as Tree[], pids,
    running: () => pids.filter(alive).length,
  }
  const host: ProfileHost = {
    evidence: 'simulated',
    async missing() { return f.missing },
    async inspect() { return { observed: f.live, nowMs: 100 } },
    async admit(_, decide) {
      const { result, use } = decide({ observed: f.live, attempt: 'a1', nowMs: 100, usedBy: f.used })
      if (use) f.used = use.attempt
      return result
    },
    async start() {
      f.started++
      const own = child = spawn(process.execPath, ['-e', worker, helper, options.escape ? 'escape' : ''],
        { detached: true, stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: '', ...options.env } })
      let text = ''
      for await (const chunk of own.stdout!) {
        text += chunk
        if (text.split('\n').length === 3) break
      }
      f.reports = text.trim().split('\n').map(line => JSON.parse(line))
      pids.push(...f.reports.map(report => report.pid))
      if (f.loseStart) throw new Error('reply lost')
      return { worker: String(own.pid) }
    },
    async reports() { return f.reports },
    async stop() { f.stops++; if (child && alive(child.pid!)) process.kill(-child.pid!, 'SIGKILL') },
    observer() {
      f.observers++
      return { async read(tree) { return f.alter({ ...tree, ...f.caps, members: f.running(), sealed: !child || !alive(child.pid!) }) } }
    },
    capacity: {
      async released(tree) { return f.freed.find(row => row.binding === tree.binding) ?? null },
      async release(tree) { f.freed.push(tree); return tree },
    },
    async pause() { await sleep(20) },
  }
  t.after(() => { for (const pid of pids) if (alive(pid)) process.kill(pid, 'SIGKILL') })
  return Object.assign(f, { host, run: (change: object = {}, more: Partial<ProfileHost> = {}) => qualifyProfile({ request, attempt: 'a1', marker, ...change }, { ...host, ...more }) })
}
const clean = { kind: 'observed', host: 'alpha', boot: 'b1', binding: 'X', treeEmpty: true, released: true }
const limits = { memoryBytes: '268435456', cpuMillis: 500, members: 2 }
const options = { skip: process.platform === 'win32' && 'process groups are not available' }

test('worker and helper run without the host marker and none remain, but simulated caps never qualify', options, async t => {
  process.env[MARKER] = marker
  t.after(() => { delete process.env[MARKER] })
  const f = machine(t)
  assert.deepEqual(await f.run(), { kind: 'unqualified', reasons: ['simulated host'], limits, cleanup: clean })
  assert.deepEqual(f.reports.map(report => report.role).sort(), ['helper', 'worker'])
  assert.deepEqual([f.running(), f.freed.length], [0, 1])
  assert.ok(f.observers >= 2, 'limits and cleanup use separate readers')
  // A copied host environment is caught in both processes.
  const leaky = machine(t, { env: { [MARKER]: process.env[MARKER]! } })
  const result = await leaky.run()
  assert.ok(result.kind === 'unqualified')
  assert.deepEqual(result.reasons, ['host environment reached the worker', 'host environment reached the helper', 'simulated host'])
  assert.equal(leaky.running(), 0)
})

test('a missing control or an unbound profile starts no worker', options, async t => {
  const f = machine(t)
  f.missing = ['memory controller']
  assert.deepEqual(await f.run(), { kind: 'unsupported', fields: ['memory controller'] })
  assert.deepEqual(await f.run({}, { async missing() { throw new Error('denied') } }), { kind: 'unsupported', fields: ['prerequisites unreadable'] })
  f.missing = []
  f.live = { ...observed, enforcement: { ...observed.enforcement, memoryBytes: 'process' } } as Observation
  const partial = await f.run()
  assert.equal(partial.kind, 'unsupported')
  f.live = { ...observed, target: { ...target, boot: 'b0' } }
  let admitted = 0
  assert.deepEqual(await f.run({}, { async admit() { admitted++; throw new Error('unexpected') } }), { kind: 'notStarted', reason: 'stale' })
  assert.equal(admitted, 0, 'a stale profile never reaches admission')
  f.live = null
  assert.notEqual((await f.run()).kind, 'qualified')
  f.live = observed
  assert.deepEqual(await f.run({ marker: '' }), { kind: 'notStarted', reason: 'invalid request' })
  const hosted = { ...request, target: { ...target, kind: 'hosted' } }
  assert.deepEqual(await f.run({ request: hosted }), { kind: 'notStarted', reason: 'invalid request' }, 'a hosted service needs its own check')
  assert.deepEqual(await f.run({ attempt: 'a2' }), { kind: 'notStarted', reason: 'stale' })
  f.used = 'other'
  assert.deepEqual(await f.run(), { kind: 'notStarted', reason: 'used' })
  assert.deepEqual([f.started, f.stops], [0, 0])
})

// These set evidence to live only to test the verdict. The limits are still simulated.
const pretend = { evidence: 'live' } as const

test('an accepted flag without an effective cap does not qualify, and the processes are still removed', options, async t => {
  assert.deepEqual(await machine(t).run({}, pretend), { kind: 'qualified', reasons: [], limits, cleanup: clean })
  const cases: [Partial<Seen> | null, string][] = [
    [{ memoryBytes: null }, 'memory cap not effective'], [{ memoryBytes: '268435457' }, 'memory cap not effective'],
    [{ cpuMillis: null }, 'CPU cap not effective'], [{ cpuMillis: 501 }, 'CPU cap not effective'],
    [{ members: 1 }, 'helper outside the tree'], [{ boot: 'b0' }, 'limits unreadable'], [null, 'limits unreadable'],
  ]
  for (const [change, reason] of cases) {
    const f = machine(t)
    f.alter = seen => f.stops ? seen : change && { ...seen, ...change }
    const result = await f.run({}, pretend)
    assert.ok(result.kind === 'unqualified', reason)
    assert.deepEqual([result.reasons, result.cleanup, f.running()], [[reason], clean, 0])
  }
})

test('a silent helper or a lost start is unqualified and still cleaned up', options, async t => {
  for (const role of ['worker', 'helper'] as const) {
    const f = machine(t)
    const result = await f.run({}, { ...pretend, async reports() { return f.reports.filter(report => report.role !== role) } })
    assert.ok(result.kind === 'unqualified')
    assert.deepEqual([result.reasons, f.running()], [[role + ' did not report'], 0])
  }
  const lost = machine(t)
  lost.loseStart = true
  assert.deepEqual(await lost.run({}, pretend), { kind: 'unqualified', reasons: ['start unconfirmed'], limits: null, cleanup: clean })
  assert.deepEqual([lost.started, lost.running()], [1, 0])
})

test('a helper that escapes cancellation keeps the slot reserved', options, async t => {
  const f = machine(t, { escape: true })
  const result = await f.run({}, pretend)
  assert.ok(result.kind === 'unqualified')
  assert.deepEqual(result.reasons, ['cleanup unconfirmed'])
  assert.deepEqual(result.cleanup, { ...clean, treeEmpty: false, released: false })
  assert.deepEqual([f.running(), f.freed.length], [1, 0])
})
