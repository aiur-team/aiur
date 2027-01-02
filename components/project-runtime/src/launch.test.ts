import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { reserveAttempt } from '../../group-runner/src/attempt.ts'
import { claim, ownsChild, type ConditionalStore, type RepositoryState } from '../../work-claims/src/claim.ts'
import { changeHolder } from '../../work-claims/src/transfer.ts'
import { projectAction, type ProjectContext } from './context.ts'
import { bindEndpoint, type EndpointHost } from './endpoint.ts'
import { changeGeneration, type GenerationState } from './generation.ts'
import { bindAttempt, type Launch, type LaunchPorts } from './launch.ts'

const task = { key: 'd', work: '42', intentDigest: 'write tests', claim: 'alice/1' }
const direct = { ...task, claim: null }

function project(project: string): GenerationState {
  return { host: 'H', project, instance: 'X', generation: '3', paused: false, applied: 'r7', pending: null, receipts: new Map() }
}

// One host, two local projects and a durable Runner reservation owner. No real process starts.
function machine(t: TestContext, capacity = 1) {
  const a = project('A'), b = project('B')
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const facts = {
    allowed: true, holdsClear: true, claim: task.claim as string | null,
    revision: 'tip', snapshot: 'writers/v1', binding: 'box', access: 'creator/1',
  }
  const slots = new Map<string, string>()
  const abandoned = new Set<string>()
  const saved = new Map<string, Launch>()
  const starts: Launch[] = []
  const stages: string[] = []
  const registry = () => ({ grantRevision: facts.access, projects: ['A', 'B'], entries: [a, b] })
  function scope(row = a): ProjectContext {
    const result = projectAction({ ...row, action: 'inspect' }, registry, s => s)
    if (typeof result === 'string') assert.fail(result)
    return result
  }
  let serial = 0
  const ports: LaunchPorts = {
    gate(job, decide) {
      const row = job.project === 'A' ? a : b
      const attempt = 'attempt' in job ? job.attempt : undefined
      return decide({
        ...row, ...facts, claim: row === a ? facts.claim : null, attempt,
        grant: attempt ? slots.get(attempt) : undefined,
        binding: attempt ? facts.binding + '/' + slots.get(attempt) : undefined,
      })
    },
    grant: {
      acquire(job) {
        stages.push('grant')
        const previous = slots.get(job.attempt)
        if (previous && abandoned.has(previous) && !saved.has(job.intent.key)) slots.delete(job.attempt)
        if (slots.size >= capacity || slots.has(job.attempt)) return
        const grant = 'slot' + ++serial
        slots.set(job.attempt, grant)
        return grant
      },
      release(job) {
        if (slots.get(job.attempt) === job.grant) slots.delete(job.attempt)
      },
    },
    async workspace(job) {
      stages.push('workspace')
      return { attempt: job.attempt, grant: job.grant, path: '/checkout/' + job.attempt + '/' + job.grant, head: job.resume ?? job.revision }
    },
    async isolation(job) {
      stages.push('isolation')
      return { attempt: job.attempt, grant: job.grant, binding: 'box/' + job.grant }
    },
    runner: {
      find(intent) { return saved.get(intent.key) },
      reserve(intent) {
        stages.push('reserve')
        return reserveAttempt(intent, db)
      },
      admit(job) {
        stages.push('admit')
        const payload = {
          inputHash: JSON.stringify([job.history, job.path, job.head, job.binding, job.snapshot]),
          revision: job.revision, deadlineMs: 5000, limitRef: job.grant,
        }
        const result = reserveAttempt(job.intent, db, { attempt: job.attempt, payload })
        if (typeof result === 'string') return 'denied'
        if (!result.admitted) return false
        saved.set(job.intent.key, structuredClone(job))
        return true
      },
      async start(job) {
        assert.deepEqual(saved.get(job.intent.key), job)
        starts.push(job)
        return { attempt: job.attempt, grant: job.grant, status: 'running' }
      },
      async lookup() { return undefined },
    },
  }
  return { a, b, scope, ports, starts, slots, stages, registry, facts, saved, abandoned }
}

test('two projects share a single slot and keep distinct histories for ticket 42', async t => {
  const { ports, scope, a, b, starts, stages, slots } = machine(t)
  const first = await bindAttempt(scope(a), task, ports)
  assert.deepEqual(stages, ['reserve', 'grant', 'workspace', 'isolation', 'admit'])
  assert.deepEqual(first, { kind: 'running', attempt: starts[0].attempt, history: scope(a).storageKey(task.work) })
  assert.equal(await bindAttempt(scope(b), direct, ports), 'wait')
  assert.equal(slots.size, 1)
  ports.runner.lookup = async job => ({ attempt: job.attempt, grant: job.grant, status: 'stopped' })
  assert.deepEqual(await bindAttempt(scope(a), task, ports), { ...first, kind: 'stopped' })
  assert.equal(slots.size, 0)
  await bindAttempt(scope(b), direct, ports)
  assert.equal(starts[1].project, 'B')
  assert.notEqual(starts[1].history, starts[0].history)
  assert.notEqual(starts[1].attempt, starts[0].attempt)
})

test('an occupied dashboard port leaves the other project running and this worker free to start headless', async t => {
  const { ports, scope, a, b, starts, slots } = machine(t, 2)
  const host: EndpointHost = { allow: () => true, serve: () => assert.fail('No HTTP requests needed') }
  const first = await bindAttempt(scope(a), task, ports)
  assert.ok(typeof first === 'object' && first.kind === 'running')
  const dashboard = await bindEndpoint(scope(a), { ...a, address: '127.0.0.1', port: 0 }, host)
  assert.equal(dashboard.kind, 'bound')
  t.after(dashboard.close)
  const original = [...slots]
  const retry = await bindEndpoint(scope(b), { ...b, address: '127.0.0.1', port: dashboard.endpoint.port }, host)
  if (retry.kind === 'bound') t.after(retry.close)
  assert.deepEqual(retry, {
    kind: 'bind-failed', reason: 'occupied', target: { host: 'H', project: 'B', instance: 'X', generation: '3' },
  })
  assert.deepEqual([...slots], original)
  const next = await bindAttempt(scope(b), direct, ports)
  assert.ok(typeof next === 'object' && next.kind === 'running')
  assert.deepEqual(starts.map(s => s.project), ['A', 'B'])
  assert.deepEqual([...slots].slice(0, 1), original)
  assert.equal(slots.size, 2)
})

test('a pause while preparing retires the old reservation and cannot admit a delayed start', async t => {
  const { ports, scope, a, b, starts, slots, registry } = machine(t)
  const preparing = bindAttempt(scope(a), task, ports)
  const attempt = [...slots.keys()][0]
  assert.equal(slots.size, 1)
  changeGeneration({ ...a, expectedGeneration: '3', action: 'pause', key: 'pause' }, {
    transact: (_, decide) => decide({
      actor: 'creator', registry, read: () => a, validate: () => true, nextGeneration: () => '4',
      releaseUnused(old) {
        assert.deepEqual(old, { host: 'H', project: 'A', instance: 'X', generation: '3' })
        slots.delete(attempt)
      },
    }),
  })
  assert.equal(slots.size, 0)
  assert.equal(await preparing, 'stale')
  assert.equal(await bindAttempt(scope(a), task, ports), 'held')
  assert.equal(starts.length, 0)
  await bindAttempt(scope(b), direct, ports)
  assert.equal(starts[0].project, 'B')
})

test('accepted launch loses its reply, then a caller after reload reconciles only the original intent', async t => {
  const { ports, scope, a, b, starts, slots, stages, facts } = machine(t)
  const start = ports.runner.start
  ports.runner.start = async job => { await start(job); throw Error('reply lost') }
  const original = scope()
  const uncertain = await bindAttempt(original, task, ports)
  assert.deepEqual(uncertain, { kind: 'unknown', attempt: starts[0].attempt, history: original.storageKey('42') })
  const before = stages.slice()
  a.generation = '4'
  a.applied = 'r8'
  a.paused = true
  facts.claim = 'bob/2'
  facts.access = 'bob/3'
  facts.revision = 'next'
  assert.equal(await bindAttempt(original, task, ports), 'stale')
  const recovered: Launch[] = []
  ports.runner.lookup = async job => { recovered.push(job); return undefined }
  assert.deepEqual(await bindAttempt(scope(), task, ports), uncertain)
  assert.deepEqual(recovered, starts)
  assert.deepEqual(stages, before)
  assert.equal(slots.size, 1)
  assert.equal(await bindAttempt(scope(b), direct, ports), 'wait')
  assert.equal(await bindAttempt(scope(), { ...task, intentDigest: 'new plan' }, ports), 'conflict')
  assert.equal(await bindAttempt(scope(), { ...task, work: '43' }, ports), 'conflict')
  assert.equal(starts.length, 1)
})

test('a saved launch of another key, intent, host, project or instance is neither looked up nor disclosed', async t => {
  const { a, ports, scope, starts, slots, stages } = machine(t, 2)
  const first = await bindAttempt(scope(), task, ports)
  const [own] = starts, find = ports.runner.find, before = stages.slice(), held = [...slots]
  const looked: Launch[] = []
  // The foreign worker reports an exact stop, so a wrong match would also free its slot.
  ports.runner.lookup = async job => { looked.push(job); return { attempt: job.attempt, grant: job.grant, status: 'stopped' } }
  for (const change of [
    { intent: { ...own.intent, key: 'other' } }, { intent: { ...own.intent, intentDigest: 'other' } },
    { host: 'other' }, { project: 'B' }, { instance: 'other' },
  ]) {
    ports.runner.find = () => ({ ...own, ...change })
    assert.equal(await bindAttempt(scope(), task, ports), 'conflict', JSON.stringify(change))
  }
  assert.deepEqual(looked, [])
  assert.deepEqual([...slots], held)
  // A later generation of the same instance still recovers the exact saved launch.
  ports.runner.find = find
  a.generation = '4'
  assert.deepEqual(await bindAttempt(scope(), task, ports), { ...first as object, kind: 'stopped' })
  assert.equal(own.generation, '3')
  assert.deepEqual(looked, [own])
  assert.equal(slots.size, 0)
  assert.deepEqual(stages, before)
  assert.equal(starts.length, 1)
})

test('only an exact stop can free a slot, even when one child is partitioned during a strict hold', async t => {
  const { ports, scope, b, starts, slots, stages, facts } = machine(t, 2)
  const sibling = { ...task, key: 'd2' }
  await bindAttempt(scope(), task, ports)
  await bindAttempt(scope(), sibling, ports)
  facts.holdsClear = false
  const before = stages.slice()
  const [one, two] = starts
  ports.runner.lookup = async job => {
    if (job.attempt === two.attempt) throw Error('partition')
    return { attempt: one.attempt, grant: one.grant, status: 'stopped' }
  }
  assert.deepEqual(await bindAttempt(scope(), task, ports),
    { kind: 'stopped', attempt: one.attempt, history: one.history })
  const unknown = { kind: 'unknown', attempt: two.attempt, history: two.history }
  assert.deepEqual(await bindAttempt(scope(), sibling, ports), unknown)
  for (const report of [{ ...one, grant: two.grant }, { ...two, grant: one.grant }]) {
    ports.runner.lookup = async () => ({ ...report, status: 'stopped' })
    assert.deepEqual(await bindAttempt(scope(), sibling, ports), unknown)
  }
  assert.equal(await bindAttempt(scope(), { ...task, key: 'd3' }, ports), 'held')
  assert.deepEqual(stages, before)
  assert.deepEqual([...slots], [[two.attempt, two.grant]])

  // This tracker-free delegation has independent authority in B.
  const gate = ports.gate
  ports.gate = (job, decide) => gate(job, live => decide(live && { ...live, holdsClear: job.project === 'B' }))
  await bindAttempt(scope(b), direct, ports)
  assert.deepEqual(starts.map(s => s.project), ['A', 'A', 'B'])
  assert.equal(slots.size, 2)
})

test('a claim transfer during checkout invalidates the child at admission and returns only its slot', async t => {
  const { ports, scope, a, b, starts, slots } = machine(t, 2)
  await bindAttempt(scope(b), direct, ports)
  const state: RepositoryState = { leases: new Map(), receipts: new Map() }
  const store: ConditionalStore = { transact: (_, decide) => decide(state, 0) }
  const owner = { repoId: a.project, workKey: task.work, holder: 'alice', scopes: ['src'], ttlMs: 10 }
  const child = { ...owner, child: task.key, expectedGeneration: '1' }
  claim({ ...owner, action: 'acquire', op: 'owner', expectedGeneration: '0' }, store)
  claim({ ...child, action: 'acquire', op: 'child' }, store)
  assert.equal(ownsChild(child, store), true)
  const gate = ports.gate
  ports.gate = (job, decide) => gate(job, live => {
    const lease = state.leases.get(job.work)
    const current = lease && lease.holder + '/' + lease.generation
    return decide(live && current ? { ...live, claim: current } : undefined)
  })
  const preparing = bindAttempt(scope(a), task, ports)
  assert.equal(slots.size, 2)
  changeHolder({ ...owner, expectedGeneration: '1', action: 'transfer', nextHolder: 'bob', op: 'move' }, store)
  assert.equal(ownsChild(child, store), false)
  assert.equal(await preparing, 'stale')
  assert.deepEqual([...slots], [[starts[0].attempt, starts[0].grant]])
  assert.equal(starts.length, 1)
  assert.equal(await bindAttempt(scope(a), direct, ports), 'stale')
})

test('target or parallel writers change after checkout, refresh on retry and preserve resumed edits', async t => {
  const { ports, scope, facts, starts, slots } = machine(t, 2)
  const seen: string[] = []
  const prepare = ports.workspace
  ports.workspace = async job => {
    seen.push(job.revision)
    return prepare(job)
  }
  const first = bindAttempt(scope(), task, ports)
  facts.revision = 'new-tip'
  assert.equal(await first, 'stale')
  const next = bindAttempt(scope(), task, ports)
  facts.snapshot = 'writers/v2'
  assert.equal(await next, 'stale')
  assert.equal(slots.size, 0)
  await bindAttempt(scope(), task, ports)
  assert.deepEqual(seen, ['tip', 'new-tip', 'new-tip'])
  assert.equal(starts[0].head, 'new-tip')
  assert.equal(starts[0].snapshot, 'writers/v2')

  const checkout = { head: 'draft', edits: 'fix in progress' }
  ports.workspace = async job => {
    if (job.resume !== checkout.head) Object.assign(checkout, { head: job.revision, edits: '' })
    return { attempt: job.attempt, grant: job.grant, path: '/existing', head: checkout.head }
  }
  await bindAttempt(scope(), { ...task, key: 'resume', resume: 'draft' }, ports)
  assert.equal(starts[1].head, 'draft')
  assert.equal(starts[1].revision, 'new-tip')
  assert.equal(checkout.edits, 'fix in progress')
})

test('all required admission facts must still hold after isolation', async t => {
  const { ports, scope, starts, slots } = machine(t, 2)
  const gate = ports.gate
  for (let mask = 0; mask < 256; mask++) {
    ports.gate = (job, decide) => gate(job, live => {
      if (!live || !('attempt' in job)) return decide(live)
      return decide({
        ...live, allowed: !(mask & 1), holdsClear: !(mask & 2), paused: !!(mask & 4),
        generation: mask & 8 ? '4' : live.generation,
        claim: mask & 16 ? 'next' : live.claim, grant: mask & 32 ? 'other' : live.grant,
        attempt: mask & 64 ? 'other' : live.attempt, binding: mask & 128 ? 'other' : live.binding,
      })
    })
    const count = starts.length
    await bindAttempt(scope(), { ...task, key: 'combination-' + mask }, ports)
    assert.equal(starts.length - count, mask === 0 ? 1 : 0, 'admission mask ' + mask)
    assert.equal(slots.size, 1)
  }
})

test('inspection without launch authority, a missing owner or a malformed request reserves nothing', async t => {
  const { ports, scope, facts, stages } = machine(t)
  for (const invalid of [{ key: ' ' }, { claim: '' }, { work: ' ' }, { intentDigest: '' }, { resume: '' }]) {
    assert.equal(await bindAttempt(scope(), { ...task, ...invalid }, ports), 'denied')
  }
  facts.allowed = false
  assert.equal(await bindAttempt(scope(), task, ports), 'denied')
  ports.gate = (_, decide) => decide(undefined)
  assert.equal(await bindAttempt(scope(), task, ports), 'denied')
  assert.deepEqual(stages, [])
})

test('changed actor, stale or failed preparation and explicit refusal release unused capacity', async t => {
  const { ports, scope, facts, starts, slots } = machine(t)
  const old = scope()
  const first = bindAttempt(old, task, ports)
  facts.access = 'bob/2'
  assert.equal(await first, 'stale')
  assert.equal(slots.size, 0)
  const workspace = ports.workspace, isolation = ports.isolation
  ports.workspace = async () => { throw Error('checkout interrupted') }
  assert.equal(await bindAttempt(scope(), task, ports), 'unavailable')
  ports.workspace = async job => ({ attempt: job.attempt, grant: job.grant, head: 'old', path: '/old' })
  assert.equal(await bindAttempt(scope(), task, ports), 'stale')
  ports.workspace = async job => ({ attempt: 'other', grant: job.grant, head: job.revision, path: '/wrong' })
  assert.equal(await bindAttempt(scope(), task, ports), 'stale')
  ports.workspace = workspace
  ports.isolation = async job => ({ attempt: 'other', grant: job.grant, binding: 'box' })
  assert.equal(await bindAttempt(scope(), task, ports), 'stale')
  ports.isolation = isolation
  ports.runner.admit = () => 'denied'
  assert.equal(await bindAttempt(scope(), task, ports), 'denied')
  assert.equal(slots.size, 0)
  assert.deepEqual(starts, [])
})

test('checkout and isolation receipts cannot cross between grants of the same reserved attempt', async t => {
  for (const step of ['workspace', 'isolation']) {
    const { ports, scope, slots, starts } = machine(t)
    const workspace = ports.workspace, isolation = ports.isolation
    if (step === 'workspace') ports.workspace = async job => ({ ...(await workspace(job))!, grant: 'retired' })
    else ports.isolation = async job => ({ ...(await isolation(job))!, grant: 'retired' })
    assert.equal(await bindAttempt(scope(), task, ports), 'stale')
    assert.deepEqual(starts, [])
    assert.equal(slots.size, 0)
  }
})

test('a lost unused-grant release is unavailable, never a successful stop or permission to start', async t => {
  const { ports, scope, slots, starts } = machine(t)
  ports.workspace = async () => undefined
  ports.grant.release = () => { throw Error('capacity offline') }
  assert.equal(await bindAttempt(scope(), task, ports), 'unavailable')
  assert.equal(slots.size, 1)
  assert.deepEqual(starts, [])
})

test('restart reclaims an abandoned preparation only with exact death and non-admission evidence', async t => {
  const { scope, ports, slots, starts, abandoned, saved } = machine(t)
  const workspace = ports.workspace, release = ports.grant.release
  ports.workspace = async () => undefined
  ports.grant.release = () => { throw Error('interrupted before cleanup') }
  assert.equal(await bindAttempt(scope(), task, ports), 'unavailable')
  const [[attempt, grant]] = slots
  assert.equal(saved.size, 0)

  ports.workspace = workspace
  ports.grant.release = release
  assert.equal(await bindAttempt(scope(), task, ports), 'wait')
  abandoned.add(grant)
  await bindAttempt(scope(), task, ports)
  assert.equal(starts[0].attempt, attempt)
  assert.notEqual(starts[0].grant, grant)
  abandoned.add(starts[0].grant)
  const retry = await bindAttempt(scope(), task, ports)
  assert.ok(typeof retry === 'object' && retry.kind === 'unknown')
  assert.equal(starts.length, 1)
  assert.equal(slots.get(attempt), starts[0].grant)
})

test('an already-used admission cannot free an occupied grant or make another start', async t => {
  const { ports, scope, starts, slots } = machine(t)
  const admit = ports.runner.admit
  ports.runner.admit = job => {
    assert.equal(admit(job), true)
    // Runner returns admitted:false on the second binding. It may already be running.
    return admit(job)
  }
  const result = await bindAttempt(scope(), task, ports)
  assert.ok(typeof result === 'object' && result.kind === 'unknown')
  assert.equal(slots.size, 1)
  assert.equal(starts.length, 0)
})

test('delayed preparation cannot release the grant of a replacement for the same reservation', async t => {
  const { ports, scope, a, slots, starts } = machine(t)
  const wait = Promise.withResolvers<void>()
  const prepare = ports.workspace
  const paths: string[] = []
  ports.workspace = async job => {
    await wait.promise
    const checkout = await prepare(job)
    if (checkout) paths.push(checkout.path)
    return checkout
  }
  const old = bindAttempt(scope(), task, ports)
  const [attempt] = slots.keys()
  assert.equal(await bindAttempt(scope(), task, ports), 'wait')
  a.generation = '4'
  slots.delete(attempt)
  ports.workspace = prepare
  await bindAttempt(scope(), task, ports)
  wait.resolve()
  assert.equal(await old, 'stale')
  assert.equal(starts.length, 1)
  assert.equal(paths.length, 1)
  assert.notEqual(starts[0].path, paths[0])
  assert.equal(starts[0].attempt, attempt)
  assert.equal(slots.get(attempt), starts[0].grant)
})

test('revocation while awaiting a launch or a lookup withholds its history without starting again', async t => {
  const { scope, ports, starts, slots, facts } = machine(t)
  const original = ports.runner.start
  ports.runner.start = async job => {
    const reply = await original(job)
    facts.allowed = false
    return reply
  }
  assert.equal(await bindAttempt(scope(), task, ports), 'denied')
  assert.equal(slots.size, 1)
  facts.allowed = true
  ports.runner.lookup = async job => {
    facts.access = 'new-actor'
    return { attempt: job.attempt, grant: job.grant, status: 'running' }
  }
  assert.equal(await bindAttempt(scope(), task, ports), 'stale')
  assert.equal(starts.length, 1)
  assert.equal(slots.size, 1)
})

test('a lost intent acknowledgement stays unknown and retries cannot launch', async t => {
  const { ports, scope, slots, starts } = machine(t)
  const admit = ports.runner.admit
  ports.runner.admit = job => { admit(job); throw Error('lost after recording') }
  const result = await bindAttempt(scope(), task, ports)
  assert.ok(typeof result === 'object' && result.kind === 'unknown')
  assert.deepEqual(await bindAttempt(scope(), task, ports), result)
  assert.equal(slots.size, 1)
  assert.deepEqual(starts, [])
})
