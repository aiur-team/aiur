// Offline BO-30 consumer. The clock, queue store, machine, network and launch replies are fixtures.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { chooseProvider } from '../../group-providers/choose.ts'
import { commitQueue } from '../../group-queue/src/commit.ts'
import type { QueueStore } from '../../group-queue/src/queue.ts'
import { reserveAttempt } from '../../group-runner/src/attempt.ts'
import { recoverAttempt, type Receipt } from '../../group-runner/src/recovery.ts'
import { decide, type Snapshot } from '../../group-tickets/src/decide.ts'
import { reserveHost, type GrantTree, type HostAuthority } from '../../host-capacity/src/grants.ts'
import { reserve, spendSchema } from '../../spend-limits/reserve.ts'
import { settle } from '../../spend-limits/settle.ts'
import { claim, ownsChild, type Claim, type ConditionalStore, type RepositoryState } from '../../work-claims/src/claim.ts'
import { changeHolder } from '../../work-claims/src/transfer.ts'
import { commitEffect, type Effect } from '../../work-claims/src/commit.ts'
import { paceStart } from '../src/pace.ts'
import { place, type Task } from '../src/place.ts'
import { chargeProvisionally, rankWork } from '../src/service.ts'
import { rankHosts } from '../src/targets.ts'

const machine = { host: 'lab', boot: 'boot-1' }
const need = { cpuMillis: 0, memoryBytes: 2, diskBytes: 0, pids: 0 }
const step = { id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] } as const
const target = (gateway: string) => ({ gateway, binding: { ...machine, instance: gateway }, optionId: 'local' })
const initialService = { feature: '10', test: '11' }
type Head = NonNullable<ReturnType<QueueStore['read']>>
type Fleet = ReturnType<typeof fleet>

function fleet(t: TestContext) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(spendSchema + "INSERT INTO spend_policy VALUES (1,'p1',1,1);" +
    "INSERT INTO spend_windows VALUES ('pool','week','p1','tokens','100','owner',NULL,NULL,NULL)")
  const queue: Head = { queue: 'repo', revision: 'v1', order: ['feature', 'test'], holds: [], weights: { feature: 1, test: 2 },
    projects: { feature: 'feature', test: 'test' }, weeklyBps: {}, accounts: [] }
  const ready: Snapshot['evidence'] = { complete: true, closed: false, confirmedLaunch: false, attempt: 'none', owner: 'free',
    ready: true, automatic: true, granted: true, competingOffer: false, labels: [], steps: [step], children: [], prs: [], proof: null }
  const claims: RepositoryState = { leases: new Map(), receipts: new Map() }
  const f = {
    now: 1, db, claims, queue, test: ready, feature: structuredClone(ready), producer: 'head', stopped: false, required: false,
    service: { ...initialService } as Record<string, string>, impact: new Map([['feature', 0], ['test', 0]]),
    localJobs: new Map<string, string>(), impactRevision: 'v1', waiter: '', account: 'team', funding: 'funded' as 'funded' | 'unknown',
    tools: ['build'], pin: '', gateways: ['d', 'c', 'b', 'a'], draining: new Set<string>(), slots: 1, memory: 10, offerUntil: 30,
    initialWrites: db.prepare('SELECT total_changes() AS n').get()!.n,
    calls: [] as string[], starts: [] as string[], keys: new Map<string, string>(), receipts: new Map<string, Receipt>(),
    sessions: new Map<string, Receipt['binding']>(), trees: new Map<string, GrantTree>(), sealed: new Set<string>(),
  }
  const store: ConditionalStore = { transact: (_, apply) => apply(claims, f.now) }
  const host: HostAuthority = {
    current: () => ({ ...machine, nowMs: f.now, maxAgeMs: 100, allowed: true,
      sample: { ...machine, takenMs: f.now, free: { ...need, memoryBytes: f.memory }, used: [] },
      ceilings: [{ name: 'shared', kind: 'worker', limit: f.slots }], protect: { ...need, memoryBytes: 0 } }),
    observe: tree => ({ ...tree, sealed: f.sealed.has(tree.grant), members: f.sealed.has(tree.grant) ? 0 : 1 }),
  }
  return Object.assign(f, { store, host })
}

function reorder(f: Fleet) {
  const { queue } = f
  const result = commitQueue({ ...queue, actor: 'owner', change: 'order', order: queue.order.toReversed(),
    key: 'move', expected: queue.revision, preview: false }, {
    transact: (_, apply) => apply({ actor: 'owner', allowed: () => true, nextRevision: 'v2', read: () => queue,
      receipt: () => undefined, save: (_, next) => { f.queue = { ...queue, ...next } } }),
  })
  assert.ok(typeof result === 'object')
}

function preview(f: Fleet, peer?: string) {
  const { revision, order, weights } = f.queue, atMs = f.now
  const intake = { target: 'repo/main', revision, atMs, window: 1, sampleMs: 10, horizonMs: 60, gap: false,
    mode: f.stopped ? 'stop' as const : 'normal' as const, severeSinceMs: null }
  const route = { id: 'route', host: machine.host, provider: 'model', transport: 'local', family: 'm', model: 'm1',
    account: f.account, billing: 'subscription' as const, billingRef: 'plan' }
  const provider = chooseProvider({ host: machine.host, operation: 'build', minimum: 'low',
    candidates: [{ route, granted: true, funding: f.funding, efforts: ['low'], operations: ['build'] }] })
  const offers = f.gateways.filter(g => (!peer || peer === g) && !f.draining.has(g)).map(gateway => ({
    ...target(gateway), capabilities: f.tools, observedMs: 0, validUntilMs: f.offerUntil, budget: machine.host, sampleId: 's1', slots: 1,
  }))
  const tasks: Task[] = order.map((work, index) => {
    const evidence = work === 'test' ? f.test : f.feature
    const decision = decide({ scope: 'repo', ref: work, generation: '1', revision: 'ticket', atMs, evidence })
    const eligible = decision.action === 'start' && !f.queue.holds.includes(work)
    const pace = paceStart({ ...intake, intake, policy: 'pace', baseIncident: false, nearReady: [], eligible })
    const supports = (id: string) => !f.localJobs.has(id) || f.localJobs.get(id) === work
    return { work, initiative: f.queue.projects[work], urgency: work === 'test' && f.required ? 2 : 1, order: index,
      eligible: !pace.hold, requires: ['build'], pin: f.pin ? target(f.pin) : undefined,
      routes: offers.map(o => ({ ...target(o.gateway), fit: supports(o.gateway) ? 'yes' : 'no', funded: provider.status === 'chosen' })) }
  })
  const initiatives = Object.fromEntries(order.map(k => [k, { weight: weights[k], slotMs: f.service[k], occupied: 0 }]))
  const facts = { initiatives, waiter: f.waiter }
  const picked = place({ revision, atMs, tasks, offers, rankHosts, impact: { revision: f.impactRevision, counts: f.impact },
    rankWork: (group, counts) => rankWork(group, facts, counts) })
  if (!picked.work || provider.status !== 'chosen') return
  const { work, gateway, binding, optionId, sampleId } = picked
  const projection = chargeProvisionally(facts, work, 10)!
  return { work, gateway, binding, optionId, sampleId, route: provider.route, revision, producer: f.producer,
    projected: projection.initiatives[work].slotMs }
}

function plan(f: Fleet, key = 'K', peer?: string) {
  const choice = preview(f, peer)
  assert.ok(choice)
  return { ...choice, key, peer }
}
type Plan = ReturnType<typeof plan>
type Hooks = { reserved?(): void, sent?(): void, loseReply?: boolean }

function open(f: Fleet) {
  const host = f.db.prepare('SELECT dispatch FROM host_grants WHERE open=1 ORDER BY dispatch').all()
  const spend = f.db.prepare('SELECT key FROM spend_holds WHERE open=1 ORDER BY key').all()
  return { host: host.map(r => r.dispatch), spend: spend.map(r => r.key) }
}

function hostGrant(f: Fleet, key: string, attempt: string, digest: string) {
  f.calls.push(key + ':host')
  const held = reserveHost({ ...machine, action: 'reserve', kind: 'worker', project: 'repo', attempt, dispatch: key,
    digest, binding: 'tree-' + key, need }, f.db, f.host)
  if (held.kind === 'held') return
  assert.ok(held.kind === 'granted')
  f.trees.set(key, held.tree)
  return held.tree
}

function sibling(f: Fleet) {
  assert.ok(hostGrant(f, 'J', 'other-attempt', 'other-input'))
}

function withdraw(f: Fleet, key: string) {
  const tree = f.trees.get(key)!
  f.sealed.add(tree.grant)
  f.calls.push(key + ':release')
  assert.equal(reserveHost({ ...tree, action: 'release' }, f.db, f.host).kind, 'released')
  f.trees.delete(key)
}

async function recover(f: Fleet, key: string, online: boolean) {
  const record = f.receipts.get(key)
  return recoverAttempt(key, 0, {
    reservations: f.db, access: () => 'status', async cancel() { assert.fail('unexpected cancellation') },
    sessions: { transact(id, read) {
      const binding = f.sessions.get(id)
      return read(binding && { binding, turns: 1, turnOpen: true, delivered: [] }).result
    } },
    async lookup() { return online ? record : undefined },
  })
}

function funding(f: Fleet, p: Plan, attempt: string) {
  const { provider, account } = p.route
  f.db.prepare("INSERT INTO spend_grants VALUES ('repo',?,?,?,?, 'owner',?,'p1','bound','tokens','10','verified',1,'blocked')")
    .run(provider, p.key, attempt, account, p.work)
  f.calls.push(p.key + ':spend')
  return reserve({ key: p.key, project: 'repo', provider, account, run: p.key, attempt, initiative: p.work,
    windows: ['week'], unit: 'tokens', ceiling: '10', enforcementRef: 'bound', policyRev: 'p1' }, f.db)
}

function releaseUnused(f: Fleet, lease: Claim, attempt: string, limitRef?: string) {
  const key = lease.holder
  if (limitRef) {
    const scope = { project: 'repo', run: key, attempt, provider: 'model', unit: 'tokens', account: 'owner' }
    const stopReceipt = 'refused-' + key, usageRef = 'zero-' + key
    f.calls.push(key + ':settle')
    assert.deepEqual(settle({ limitRef, stopReceipt, usageRef }, f.db, {
      stop: () => ({ ...scope, limitRef, stopReceipt, stopped: true }),
      currentUsage: () => ({ ...scope, usageRef, snapshot: 'final', actual: '0', complete: true }),
    }), { charged: '0', released: '10' })
  }
  if (f.trees.has(key)) withdraw(f, key)
  f.calls.push(key + ':unclaim')
  claim({ ...lease, action: 'release', op: 'release-' + key }, f.store)
}

function reservePlacement(f: Fleet, p: Plan) {
  const { key, peer, ...choice } = p
  const { work } = choice, intentDigest = JSON.stringify(choice)
  if (f.keys.has(key)) return f.keys.get(key) === intentDigest ? 'duplicate' : 'conflict'
  const current = () => isDeepStrictEqual(preview(f, peer), choice)
  if (!current()) return 'stale'

  f.keys.set(key, intentDigest)
  const request: Claim = { repoId: 'repo', holder: key, op: 'claim-' + key, workKey: work, scopes: [work, 'last-place'],
    action: 'acquire', ttlMs: 19, expectedGeneration: f.claims.leases.get(work)?.generation ?? '0' }
  f.calls.push(key + ':claim')
  const grant = claim(request, f.store)
  if (grant === 'lost') return 'lost'
  assert.ok(typeof grant === 'object')
  const lease = { ...request, expectedGeneration: grant.generation }
  const child = { ...lease, op: 'child-' + key, child: 'build' }
  f.calls.push(key + ':child')
  assert.equal(typeof claim(child, f.store), 'object')

  const coordinated = { work, generation: grant.generation, child: child.child }
  const intent = { key, intentDigest, coordinated }
  f.calls.push(key + ':attempt')
  const result = reserveAttempt(intent, f.db)
  assert.ok(typeof result === 'object')
  const { attempt } = result
  const tree = hostGrant(f, key, attempt, intentDigest)
  if (!tree) {
    releaseUnused(f, lease, attempt)
    return 'full'
  }
  const held = funding(f, p, attempt)
  if (typeof held === 'string') {
    assert.equal(held, 'exhausted')
    releaseUnused(f, lease, attempt)
    return held
  }

  return { p, current, child, lease, intent, attempt, tree, deadlineMs: grant.expiresAtMs, limitRef: held.limitRef }
}

type Reserved = Exclude<ReturnType<typeof reservePlacement>, string>

function send(f: Fleet, reservation: Reserved, hooks: Hooks) {
  const { p, current, child, lease, intent, attempt, tree, deadlineMs, limitRef } = reservation
  const { key, intentDigest, coordinated } = intent
  const { work, generation } = coordinated
  const payload = { inputHash: intentDigest, revision: p.producer, deadlineMs, limitRef }
  const authority = () => ({
    ...coordinated, attempt, owned: ownsChild(child, f.store), holdsClear: current(),
    host: !!f.db.prepare('SELECT 1 FROM host_grants WHERE open=1 AND dispatch=? AND grant=?').get(key, tree.grant),
    spend: !!f.db.prepare(`SELECT 1 FROM spend_holds h JOIN spend_grants g USING (project,run,attempt,account)
      JOIN spend_policy p ON g.policyRev=p.revision WHERE h.key=? AND h.limitRef=? AND h.open=1 AND p.accepting=1`)
      .get(key, limitRef),
  })
  hooks.reserved?.()
  f.calls.push(key + ':admit')
  const admission = reserveAttempt(intent, f.db, { attempt, payload, grant: authority() })
  if (admission === 'denied') {
    releaseUnused(f, lease, attempt, limitRef)
    return 'withheld'
  }
  assert.deepEqual(admission, { attempt, admitted: true })

  f.calls.push(key + ':send')
  hooks.sent?.()
  const check = authority()
  if (!check.owned || !check.host || !check.spend || !check.holdsClear) {
    releaseUnused(f, lease, attempt, limitRef)
    return 'refused'
  }
  f.calls.push(key + ':start')
  f.starts.push(work)
  const binding = { attempt, route: p.route.id, model: p.route.model, account: p.route.account, role: 'worker', generation }
  f.sessions.set(attempt, binding)
  const ticket = work === 'test' ? f.test : f.feature
  ticket.attempt = hooks.loseReply ? 'unknown' : 'running'
  f.receipts.set(key, { ...payload, binding, generation, session: 'session-' + key,
    disposition: 'Started', turn: 1, events: [] })
  return hooks.loseReply ? 'uncertain' : 'sent'
}

/**
 * Submit already computed previews in a chosen order to a serial authority and a fake launcher.
 * The two hooks change facts after reservation or in transit. No worker process is started.
 */
export function raceDispatch(f: Fleet, plans: readonly Plan[], hooks: Hooks = {}) {
  const reserved = plans.map(plan => reservePlacement(f, plan))
  return reserved.map(entry => typeof entry === 'string' ? entry : send(f, entry, hooks))
}

test('identical pure previews select by service, then one dispatch key starts exactly that work', t => {
  const f = fleet(t)
  const a = plan(f)
  f.gateways.reverse()
  const b = plan(f)
  assert.deepEqual(b, a)
  assert.deepEqual([a.work, a.gateway], ['test', 'a'])
  assert.equal(a.projected, '21')
  assert.deepEqual(f.calls, [])
  assert.equal(f.claims.leases.size, 0)
  assert.equal(f.db.prepare('SELECT total_changes() AS n').get()!.n, f.initialWrites)
  assert.deepEqual(raceDispatch(f, [a, b]), ['sent', 'duplicate'])
  assert.deepEqual(f.starts, ['test'])
  assert.deepEqual(f.calls, ['K:claim', 'K:child', 'K:attempt', 'K:host', 'K:spend', 'K:admit', 'K:send', 'K:start'])
  assert.deepEqual(open(f), { host: ['K'], spend: ['K'] })
})

test('a queue commit invalidates both previews even when service still selects the same work', t => {
  const f = fleet(t), plans = [plan(f), plan(f)]
  reorder(f)
  assert.equal(plan(f).work, plans[0].work)
  assert.deepEqual(raceDispatch(f, plans), ['stale', 'stale'])
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.starts, [])
})

const stops: Record<string, (f: Fleet) => void> = {
  'new queue': reorder,
  'paused and blocked': f => { f.test.labels = ['aiur:paused', 'aiur:blocked'] },
  'pause cleared, block remains': f => { f.test.labels = ['aiur:blocked'] },
  'pause only': f => { f.test.labels = ['aiur:paused'] },
  'required answer missing': f => { f.test.steps = [{ ...step, requests: [{ id: 'design', required: true, answered: false }] }] },
  'incomplete ticket facts': f => { f.test.complete = false },
  'unknown prerequisite': f => { f.test.steps = [{ ...step, prerequisites: [{ id: 'producer', delivered: null }] }] },
  'activation denied': f => { f.test.granted = false },
  'unknown ownership despite a machine label': f => { f.test.labels = ['machine:a']; f.test.owner = 'unknown' },
  'producer replaced': f => { f.producer = 'new-head' },
  'lost capability': f => { f.tools = [] },
  'changed pin': f => { f.pin = 'b' },
  'gateway draining': f => { f.draining.add('a') },
  'offer expired': f => { f.offerUntil = f.now },
  'funding unknown': f => { f.funding = 'unknown' },
  'provider changed account': f => { f.account = 'other' },
  'missing allowance grant': f => { f.db.exec("DELETE FROM spend_grants") },
  'revoked spend policy': f => { f.db.exec("UPDATE spend_policy SET revision='p2'") },
  'intake stopped': f => { f.stopped = true },
  'claim expired': f => { f.now = 20 },
  'host grant withdrawn': f => { withdraw(f, 'K') },
}

for (const [name, stop] of Object.entries(stops)) {
  test(name + ' stops admission and an already sent launch', t => {
    for (const phase of ['reserved', 'sent'] as const) {
      const f = fleet(t), a = plan(f)
      const result = raceDispatch(f, [a], { [phase]: () => stop(f) })
      assert.deepEqual(f.starts, [], phase)
      assert.deepEqual(result, [phase === 'reserved' ? 'withheld' : 'refused'])
      assert.equal(f.calls.includes('K:send'), phase === 'sent')
      assert.deepEqual(open(f), { host: [], spend: [] })
      assert.deepEqual(f.service, initialService)
      assert.deepEqual(raceDispatch(f, [a]), ['duplicate'])
      assert.deepEqual(f.starts, [])
    }
  })
}

test('a workflow wake cannot override a block, even at high impact. Other work can proceed', t => {
  const f = fleet(t), a = plan(f)
  f.test.labels = ['aiur:paused', 'aiur:blocked']
  f.impact.set('test', 1000)
  assert.deepEqual(raceDispatch(f, [a]), ['stale'])
  f.test.labels = ['aiur:blocked']
  assert.deepEqual(raceDispatch(f, [a]), ['stale'])
  assert.deepEqual(f.calls, [])
  assert.deepEqual(raceDispatch(f, [plan(f, 'U')]), ['sent'])
  assert.deepEqual(f.starts, ['feature'])
})

test('four gateways, one publication place, one grant even with room on the host', t => {
  const f = fleet(t)
  f.slots = 4
  f.localJobs = new Map([['d', 'test'], ['c', 'feature'], ['b', 'test'], ['a', 'feature']])
  const contenders = f.gateways.map(g => plan(f, g, g))
  assert.deepEqual(contenders.map(p => p.work), ['test', 'feature', 'test', 'feature'])
  assert.deepEqual(raceDispatch(f, contenders), ['sent', 'lost', 'lost', 'lost'])
  const winner = contenders[0].key
  assert.deepEqual(open(f), { host: [winner], spend: [winner] })
  assert.deepEqual(f.starts, ['test'])
  assert.equal(f.calls.filter(c => c.endsWith(':claim')).length, 4)
  raceDispatch(f, contenders)
  assert.equal(f.calls.filter(c => c.endsWith(':host')).length, 1)
  assert.deepEqual(f.starts, ['test'])
})

test('a required check beats a feature for the last permit regardless of arrival order', t => {
  for (const reverse of [false, true]) {
    const f = fleet(t)
    f.service = { ...f.service, test: '1000' }
    const feature = plan(f, 'F')
    assert.equal(feature.work, 'feature')
    f.required = true
    const check = plan(f, 'T')
    const plans = [feature, check]
    raceDispatch(f, reverse ? plans.reverse() : plans)
    assert.deepEqual(f.starts, ['test'])
    assert.deepEqual(open(f), { host: ['T'], spend: ['T'] })
    assert.equal(f.calls.some(c => c.startsWith('F:')), false)
  }
})

test('a full host after preview leaves its writer intact. A new attempt rechecks capacity', t => {
  const f = fleet(t), a = plan(f)
  sibling(f)
  assert.deepEqual(raceDispatch(f, [a]), ['full'])
  assert.deepEqual(open(f), { host: ['J'], spend: [] })
  assert.deepEqual(f.starts, [])
  f.slots++
  assert.deepEqual(raceDispatch(f, [plan(f, 'next')]), ['sent'])
  assert.deepEqual(open(f), { host: ['J', 'next'], spend: ['next'] })
  assert.deepEqual(f.starts, ['test'])
})

test('a definitive provider refusal frees H exactly once and preserves sibling J', t => {
  const f = fleet(t)
  f.slots = 2
  sibling(f)
  const h = plan(f, 'H')
  f.db.exec("UPDATE spend_windows SET available='0'")
  assert.deepEqual(raceDispatch(f, [h, h]), ['exhausted', 'duplicate'])
  assert.deepEqual(f.calls.filter(c => c.endsWith(':release')), ['H:release'])
  assert.deepEqual(open(f), { host: ['J'], spend: [] })
  assert.deepEqual(f.starts, [])
  assert.deepEqual(f.service, initialService)
})

test('a lost reply survives drain and a newer queue. Recover by the original key only', async t => {
  const f = fleet(t), first = plan(f)
  assert.deepEqual(raceDispatch(f, [first], { loseReply: true }), ['uncertain'])
  f.draining.add('a')
  reorder(f)
  const next = plan(f, 'later')
  assert.deepEqual([next.work, next.gateway], ['feature', 'b'])
  assert.deepEqual(raceDispatch(f, [first, { ...next, key: first.key }]), ['duplicate', 'conflict'])
  assert.equal(await recover(f, 'missing', true), 'uncertain')
  assert.equal(await recover(f, first.key, false), 'uncertain')
  f.now = 21
  assert.deepEqual(raceDispatch(f, [next]), ['full'])
  assert.deepEqual(open(f), { host: ['K'], spend: ['K'] })
  const result = await recover(f, first.key, true)
  assert.ok(result !== 'uncertain')
  assert.equal(result.disposition, 'Started')
  assert.equal(result.attempt, f.receipts.get('K')!.binding.attempt)
  assert.deepEqual(f.starts, ['test'])
  assert.equal(f.calls.filter(c => c.endsWith(':send')).length, 1)
})

test('a delayed worker cannot use the old generation or release a successor’s claim', t => {
  const f = fleet(t)
  const [outcome] = raceDispatch(f, [plan(f)], { sent() {
    const moved = changeHolder({ repoId: 'repo', workKey: 'test', action: 'transfer', holder: 'K', nextHolder: 'peer',
      scopes: ['test', 'last-place'], op: 'handoff', ttlMs: 50, expectedGeneration: '1' }, f.store)
    assert.deepEqual(moved, { generation: '2', expiresAtMs: 51 })
  } })
  assert.equal(outcome, 'refused')
  assert.deepEqual(f.starts, [])
  assert.deepEqual(open(f), { host: [], spend: [] })
  assert.equal(f.claims.leases.get('test')!.holder, 'peer')
  assert.equal(f.claims.leases.get('test')!.expiresAtMs, 51)
})

test('current impact can break a tie once, never a protected wait or a real memory limit', t => {
  const f = fleet(t)
  f.service.test = '20'
  f.impact.set('test', 3)
  assert.equal(plan(f).work, 'test')
  f.waiter = 'feature'
  assert.equal(plan(f).work, 'feature')
  f.waiter = ''
  f.impactRevision = 'older'
  assert.equal(plan(f).work, 'feature')
  f.impactRevision = 'v1'
  const highImpact = plan(f)
  f.memory = 1
  assert.deepEqual(raceDispatch(f, [highImpact]), ['full'])
  assert.deepEqual(f.starts, [])
  assert.deepEqual(f.calls, ['K:claim', 'K:child', 'K:attempt', 'K:host', 'K:unclaim'])
})

test('a running worker cannot publish through a pressure stop. Keep its claim and recheck on resume', t => {
  const f = fleet(t)
  assert.deepEqual(raceDispatch(f, [plan(f)]), ['sent'])
  const receipts = new Map<string, Effect>()
  const writes: string[] = []
  const publish = () => commitEffect({ repoId: 'repo', holder: 'K', workKey: 'test', op: 'open', generation: '1',
    scope: 'test', place: 'last-place', digest: 'diff' }, {
    transactEffect: (effect, apply) => apply({ claims: f.claims, nowMs: f.now, receipts,
      access: f.stopped ? 'denied' : 'publish', write() { writes.push(effect.digest) } }),
  })
  f.stopped = true
  assert.equal(publish(), 'lost')
  assert.deepEqual(writes, [])
  assert.deepEqual(open(f), { host: ['K'], spend: ['K'] })
  f.stopped = false
  assert.deepEqual(publish(), { id: 'open' })
  assert.deepEqual(publish(), { id: 'open' })
  assert.deepEqual(writes, ['diff'])
})
