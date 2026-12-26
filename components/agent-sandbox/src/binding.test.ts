import assert from 'node:assert/strict'
import test from 'node:test'
import { bindWorker, type Host, type Live, type Workload } from './binding.ts'
import { prepare, type Observation } from './profile.ts'

const target = { kind: 'local', host: 'alpha', boot: 'b1', grant: 'g1' } as const
const profile = {
  workspaceRef: 'checkout-1', profileHash: 'policy-1', access: 'workspace', network: 'none',
  memoryBytes: '1000', cpuMillis: 500, deadlineMs: 5000,
} as const
const request = { ...profile, target }
const observed: Observation = {
  target, binding: 'worker-1', expiresAtMs: 4000, effective: profile,
  enforcement: { access: 'tree', network: 'tree', memoryBytes: 'tree', cpuMillis: 'tree', deadlineMs: 'tree' },
}
const prepared = (() => {
  const result = prepare(request, observed, 100)
  assert.equal(result.kind, 'bound')
  return result as Extract<typeof result, { kind: 'bound' }>
})()

// Simulated machine. Its lock queues callers, and no real process starts.
function machine(live: Partial<Live> = {}) {
  const used = new Map<string, Workload>(), started: Workload[] = []
  let queue = Promise.resolve()
  const f = {
    live: { observed, attempt: 'a1', nowMs: 200, ...live } as Live, used, started, fail: '' as '' | 'save' | 'start',
    host: {
      admit(binding, decide) {
        const turn = queue.then(() => {
          const { result, use } = decide({ ...f.live, usedBy: used.get(binding)?.attempt })
          if (use && f.fail === 'save') throw new Error('disk full')
          if (use) used.set(binding, use)
          return result
        })
        queue = turn.then(() => {}, () => {})
        return turn
      },
      async start(workload) {
        assert.deepEqual(used.get(workload.binding), workload, 'the binding is saved before the start')
        started.push(workload)
        if (f.fail === 'start') throw new Error('reply lost')
        return { worker: 'w' + started.length }
      },
    } as Host,
    bind: (more: Partial<Parameters<typeof bindWorker>[0]> = {}) => bindWorker({ request, prepared, attempt: 'a1', ...more }, f.host),
  }
  return f
}

test('a matching binding starts exactly one workload, and another host starts none', async () => {
  const alpha = machine()
  assert.deepEqual(await alpha.bind(), { kind: 'started', worker: 'w1', effectiveHash: prepared.effectiveHash, expiresAtMs: 4000 })
  assert.deepEqual(alpha.started, [{ binding: 'worker-1', attempt: 'a1', effectiveHash: prepared.effectiveHash, expiresAtMs: 4000 }])
  assert.deepEqual(await alpha.bind(), { kind: 'used', mine: true })
  assert.equal(alpha.started.length, 1)
  const beta = machine({ observed: { ...observed, target: { ...target, host: 'beta' } } })
  assert.deepEqual(await beta.bind(), { kind: 'stale' })
  assert.deepEqual([beta.started.length, beta.used.size], [0, 0])
})

test('two attempts racing for one binding start only the attempt that holds the grant', async () => {
  for (const order of [['a1', 'a2'], ['a2', 'a1']]) {
    const f = machine()
    const results = await Promise.all(order.map(attempt => f.bind({ attempt })))
    assert.deepEqual(results.map(result => result.kind), order.map(attempt => attempt === 'a1' ? 'started' : 'stale'))
    assert.deepEqual(f.started.map(workload => workload.attempt), ['a1'])
  }
  const twice = machine()
  assert.deepEqual((await Promise.all([twice.bind(), twice.bind()])).map(result => result.kind), ['started', 'used'])
  assert.equal(twice.started.length, 1)
  // The grant moved to another attempt after the first one used it.
  twice.live.attempt = 'a2'
  assert.deepEqual(await twice.bind({ attempt: 'a2' }), { kind: 'used', mine: false })
})

test('a restart, moved workspace, new grant, changed profile or expiry is stale', async () => {
  const f = machine()
  await f.bind()
  // The restart also lost the record of use. The boot ID still blocks the replay.
  f.used.clear()
  f.live.observed = { ...observed, target: { ...target, boot: 'b2' } }
  assert.deepEqual(await f.bind(), { kind: 'stale' })
  assert.equal(f.started.length, 1)
  for (const change of [
    { target: { ...target, grant: 'g2' } }, { effective: { ...profile, workspaceRef: 'other' } }, { effective: { ...profile, profileHash: 'other' } },
    { binding: 'worker-2' }, { expiresAtMs: 200 }, { expiresAtMs: 4500 },
  ]) {
    const g = machine({ observed: { ...observed, ...change } as Observation })
    assert.deepEqual(await g.bind(), { kind: 'stale' }, JSON.stringify(change))
    assert.deepEqual([g.started.length, g.used.size], [0, 0])
  }
  assert.deepEqual(await machine({ nowMs: 4000 }).bind(), { kind: 'stale' }, 'time passed since preparation')
  for (const input of [{ attempt: '' }, { prepared: { ...prepared, binding: 'worker-9' } }, { prepared: { ...prepared, binding: '' } }, { prepared: { ...prepared, effectiveHash: 'old' } }])
    assert.deepEqual(await machine({ attempt: input.attempt ?? 'a1' }).bind(input), { kind: 'stale' })
})

test('controls that weaken after preparation are refused without a fallback', async () => {
  for (const [change, fields] of [
    [{ effective: { ...profile, network: 'approved' } }, ['network']],
    [{ enforcement: { ...observed.enforcement, memoryBytes: 'command' } }, ['memoryBytes']],
    [{ effective: { ...profile, cpuMillis: undefined } }, ['cpuMillis']],
  ] as [Partial<Observation>, string[]][]) {
    const f = machine({ observed: { ...observed, ...change } })
    assert.deepEqual(await f.bind(), { kind: 'unsupported', fields })
    assert.deepEqual([f.started.length, f.used.size], [0, 0])
    f.live.observed = observed
    assert.equal((await f.bind()).kind, 'started', 'the unspent binding works once the controls are restored')
  }
  assert.deepEqual(await machine({ observed: null }).bind(), { kind: 'unsupported', fields: ['binding'] })
})

test('a failed save starts nothing and a lost start reply is never repeated', async () => {
  const f = machine()
  f.fail = 'save'
  assert.deepEqual(await f.bind(), { kind: 'unavailable' })
  assert.equal(f.started.length, 0)
  f.fail = 'start'
  assert.deepEqual(await f.bind(), { kind: 'uncertain' })
  f.fail = ''
  assert.deepEqual(await f.bind(), { kind: 'used', mine: true })
  // The binding expires or its controls change before the retry. The worker may still be running.
  for (const change of [{ nowMs: 4000 }, { observed: null }, { observed: { ...observed, effective: { ...profile, network: 'approved' } } }] as Partial<Live>[]) {
    Object.assign(f.live, { observed, nowMs: 200 }, change)
    assert.deepEqual(await f.bind(), { kind: 'used', mine: true }, JSON.stringify(change))
  }
  assert.equal(f.started.length, 1)
})
