// Real local Runner and Host Capacity stores. The lease clock, host counters, native session and tree are simulated.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { finish, type TreeState } from '../../agent-sandbox/src/cleanup.ts'
import { reserveAttempt } from '../../group-runner/src/attempt.ts'
import { recoverAttempt, type Receipt } from '../../group-runner/src/recovery.ts'
import { claim, ownsChild, type ConditionalStore, type RepositoryState } from '../../work-claims/src/claim.ts'
import { changeHolder } from '../../work-claims/src/transfer.ts'
import { reserveHost, type GrantTree, type HostAuthority, type HostReservation } from '../src/grants.ts'
import { sampleHost } from '../src/sample.ts'

const machine = { host: 'builder', boot: 'boot-3' }
const zero = { memoryBytes: 0, cpuMillis: 0, diskBytes: 0, pids: 0 }

function worker(project: string, attempt: string): HostReservation {
  return {
    ...machine, project, attempt, action: 'reserve', kind: 'worker', dispatch: project + '/' + attempt,
    digest: 'build@abc', binding: 'scope-' + project + '-42', need: { ...zero, pids: 2, diskBytes: 4096 },
  }
}

function host(t: TestContext, workers = 1) {
  const dir = mkdtempSync(join(tmpdir(), 'project-budget-'))
  const connections: DatabaseSync[] = []
  function open(name = 'host') {
    const db = new DatabaseSync(join(dir, name + '.sqlite'))
    connections.push(db)
    return db
  }
  t.after(() => {
    for (const db of connections) if (db.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  function read(nowMs: number, pids = 32, blocks = 32n) {
    return sampleHost({ checkout: dir, cgroup: null }, {
      clock: () => ({ ...machine, nowMs }),
      machine: () => ({ ...zero, pids, descriptors: 12 }),
      statfs: () => ({ bavail: blocks, bsize: 4096n }),
    })
  }
  const view: ReturnType<HostAuthority['current']> = {
    ...machine, aliases: ['container'], allowed: true, nowMs: 100, protect: zero, sample: read(100), maxAgeMs: 10,
    ceilings: [{ name: 'workers', kind: 'worker', limit: workers }, { name: 'builds', kind: 'step', limit: 1 }],
  }
  const owner: HostAuthority = { current: () => view, observe: () => null }
  return { dir, open, owner, view, read }
}

function recoverGrant(job: HostReservation, budget: DatabaseSync, owner: HostAuthority) {
  const answer = reserveHost(job, budget, owner)
  assert.ok(answer.kind === 'receipt' || answer.kind === 'ended')
  return answer
}

test('a second project must recheck disk after the last write, even after a lost release reply', t => {
  const { open, view, owner, read } = host(t)
  const one = open(), a = worker('A', '1'), b = { ...worker('B', '1'), host: 'container' }
  let blocks = 1n
  view.sample = read(100, 32, blocks)
  const first = reserveHost(a, one, owner)
  assert.equal(first.kind, 'granted')
  const release = { ...first.tree, action: 'release' } as const
  const cached: ReturnType<typeof read>[] = []
  view.nowMs = 101
  view.sample = null
  owner.current = () => ({ ...view })
  owner.observe = tree => {
    // B samples during the check. A writes its last block in the same tick as the second sample.
    cached.push(read(102, 32, blocks), read(103, 32, blocks))
    view.nowMs = 103
    blocks = 0n
    cached.push(read(103, 32, blocks))
    return { ...tree, sealed: true, members: 0 }
  }
  reserveHost(release, one, owner)
  one.close()
  const two = open()
  owner.observe = () => null
  view.nowMs = 104
  assert.equal(reserveHost(release, two, owner).kind, 'ended')
  assert.equal(recoverGrant(a, two, owner).kind, 'ended')
  assert.equal(cached.length, 3)
  for (const sample of cached) {
    view.sample = sample
    assert.deepEqual(reserveHost(b, two, owner), {
      kind: 'held', holds: [{ hold: 'unknown', resource: 'diskBytes', reason: 'refresh disk sample after release' }],
    })
  }
  view.sample = read(104, 32, blocks)
  assert.deepEqual(reserveHost(b, two, owner), {
    kind: 'held', holds: [{ hold: 'pressure', resource: 'diskBytes', left: 0, need: 4096 }],
  })
  view.nowMs = 105
  view.sample = read(105, 32, 1n)
  assert.equal(reserveHost(b, two, owner).kind, 'granted')
  assert.equal(recoverGrant(b, two, owner).kind, 'receipt')
})

test('a transferred claim and a second project share the old worker hold after launcher loss', async t => {
  const { dir, open, owner, view, read } = host(t)
  const state: RepositoryState = { leases: new Map(), receipts: new Map() }
  const leases: ConditionalStore = { transact: (_, decide) => decide(state, view.nowMs) }
  const request = {
    repoId: 'A', workKey: '42', scopes: ['build'], holder: 'first', op: 'acquire',
    ttlMs: 500, expectedGeneration: '0', action: 'acquire',
  } as const
  const first = claim(request, leases)
  assert.ok(typeof first === 'object')
  const child = { ...request, expectedGeneration: first.generation, child: 'worker', op: 'start' }
  assert.deepEqual(claim(child, leases), first)
  const coordinated = { work: request.workKey, generation: first.generation, child: child.child }
  const intent = { key: 'A/42/1', intentDigest: 'build@abc', coordinated }
  const payload = { inputHash: 'build@abc', revision: 'abc', deadlineMs: 500, limitRef: 'local' }
  const runner = open('A'), launcher = open(), other = open()
  const attempt = reserveAttempt(intent, runner)
  assert.ok(typeof attempt === 'object')
  const job = { ...worker('A', attempt.attempt), host: 'container' }
  const b = worker('B', '42')
  const journal = join(dir, 'launch.json')

  // Lose the launch reply after both commits. The host-issued tree binding is independent of the attempt ID.
  assert.throws(() => {
    const grant = reserveHost(job, launcher, owner)
    assert.equal(grant.kind, 'granted')
    const admitted = reserveAttempt(intent, runner, {
      ...attempt, payload, grant: {
        ...attempt, ...coordinated, owned: ownsChild(child, leases), holdsClear: true, host: true, spend: true,
      },
    })
    assert.deepEqual(admitted, { ...attempt, admitted: true })
    writeFileSync(journal, JSON.stringify({ job, tree: grant.tree }))
    throw new Error('lost launch reply')
  }, /lost launch reply/)
  const reopen = (): { job: HostReservation, tree: GrantTree } => JSON.parse(readFileSync(journal, 'utf8'))
  const saved = reopen()
  assert.equal(saved.tree.host, machine.host)
  assert.notEqual(saved.tree.binding, saved.job.attempt)
  assert.deepEqual(recoverGrant(saved.job, other, owner), { kind: 'receipt', tree: saved.tree })

  const binding = { attempt: saved.job.attempt, route: 'local', role: 'worker', account: 'fixture', model: 'one' }
  const exited: Receipt = {
    ...payload, binding, generation: first.generation, session: 'native', disposition: 'Terminal', exit: 0,
    turn: 1, events: [],
  }
  const releases: GrantTree[] = []
  async function reconcile(
    db: DatabaseSync, budget: DatabaseSync, receipt: Receipt | undefined, observed: TreeState | null,
  ) {
    const status = await recoverAttempt(intent.key, 0, {
      reservations: db, access: () => 'status',
      sessions: {
        transact: (_, apply) => apply({ binding, session: 'native', turns: 1, turnOpen: true, delivered: [] }).result,
      },
      lookup: async () => receipt, cancel: async () => assert.fail('lookup must not cancel'),
    })
    if (status === 'uncertain' || status.disposition !== 'Terminal') return false
    const prior = recoverGrant(reopen().job, budget, owner)
    const proof = await finish(prior.tree, { async stop() {}, observe: async () => observed }, {
      released: async () => prior.kind === 'ended' ? prior.tree : null,
      async release(tree) {
        const result = reserveHost({ ...tree, action: 'release' }, budget, owner)
        if (result.kind !== 'released') throw Error('unconfirmed')
        releases.push(result.tree)
        throw Error('lost release reply')
      },
    })
    return proof.kind === 'observed' && proof.released
  }

  const empty = { ...saved.tree, sealed: true, members: 0 }
  const helper = { ...empty, members: 1 }
  owner.observe = () => helper
  assert.equal(await reconcile(runner, launcher, exited, helper), false)
  launcher.close()
  runner.close()
  view.sample = null
  const restarted = open(), reopened = open('A')
  assert.deepEqual(recoverGrant(reopen().job, restarted, owner), { kind: 'receipt', tree: saved.tree })
  assert.equal(reserveHost({ ...saved.job, digest: 'changed' }, other, owner).kind, 'conflict')

  const moved = changeHolder({
    ...request, expectedGeneration: first.generation, action: 'transfer', nextHolder: 'second', op: 'transfer',
  }, leases)
  assert.ok(typeof moved === 'object')
  const next = { ...child, holder: 'second', expectedGeneration: moved.generation, op: 'replacement' }
  assert.deepEqual(claim(next, leases), moved)
  assert.equal(ownsChild(child, leases), false)
  assert.equal(ownsChild(next, leases), true)
  const replacementAttempt = reserveAttempt({
    key: 'A/42/2', intentDigest: intent.intentDigest, coordinated: { ...coordinated, generation: moved.generation },
  }, reopened)
  assert.ok(typeof replacementAttempt === 'object')
  const replacement = { ...worker('A', replacementAttempt.attempt), binding: 'scope-new' }
  const held = (job: HostReservation, db: DatabaseSync) => {
    const answer = reserveHost(job, db, owner)
    assert.equal(answer.kind, 'held')
    return answer.holds.map(item => item.hold)
  }
  assert.deepEqual(held(b, other), ['full', 'unknown', 'unknown'])
  // Restore measurements so an independent unknown sample cannot mask a premature release.
  view.sample = read(view.nowMs)
  owner.observe = () => empty
  for (const liveness of [undefined, { ...exited, generation: moved.generation }]) {
    assert.equal(await reconcile(reopened, restarted, liveness, empty), false)
    assert.deepEqual(held(b, other), ['full'])
  }
  for (const observation of [
    null, helper, { ...empty, boot: 'old' }, { ...empty, sealed: false },
    { ...empty, binding: saved.job.attempt }, { ...empty, grant: 'other' },
  ]) {
    assert.equal(await reconcile(reopened, restarted, exited, observation), false)
    assert.deepEqual(held(replacement, restarted), ['full'])
    assert.deepEqual(held(b, other), ['full'])
  }
  owner.observe = () => helper
  assert.equal(await reconcile(reopened, restarted, exited, empty), false)
  assert.deepEqual(held(b, other), ['full'])
  assert.deepEqual(releases, [])

  // Lose the release reply after commit. Reopen the exact release without another process count.
  owner.observe = () => empty
  view.sample = null
  assert.equal(await reconcile(reopened, restarted, exited, empty), false)
  restarted.close()
  const recovered = open()
  owner.observe = () => null
  assert.equal(await reconcile(reopened, recovered, exited, null), true)
  assert.deepEqual(releases, [saved.tree])
  assert.deepEqual(held(b, other), ['unknown', 'unknown'])
  view.nowMs = 120
  view.sample = read(100)
  assert.deepEqual(held(b, other), ['unknown', 'unknown'])
  for (const tight of [read(120, 1), read(120, 32, 0n)]) {
    view.sample = tight
    assert.deepEqual(held(b, other), ['pressure'])
  }
  view.sample = read(120)
  const winner = reserveHost(b, other, owner)
  assert.equal(winner.kind, 'granted')
  assert.deepEqual(recoverGrant(b, recovered, owner), { kind: 'receipt', tree: winner.tree })
  assert.deepEqual(held(replacement, recovered), ['full'])
  assert.deepEqual(recoverGrant(saved.job, recovered, owner), { kind: 'ended', tree: saved.tree })
})

test('one recovered build increment wakes only an eligible waiter and preserves both sessions', t => {
  const { open, view, owner, read } = host(t, 2)
  const one = open(), two = open()
  function session(project: string, db: DatabaseSync) {
    const job = worker(project, 'session')
    const grant = reserveHost(job, db, owner)
    assert.equal(grant.kind, 'granted')
    const parent = { ...grant.tree, attempt: job.attempt, live: true, expiresAtMs: 150 }
    function build(invocation: string): HostReservation {
      return {
        ...job, kind: 'step', parent: parent.grant, invocation, binding: 'build-' + invocation,
        dispatch: job.dispatch + '/' + invocation,
      }
    }
    return { job, parent, build }
  }
  const a = session('A', one), b = session('B', two)
  const first = a.build('first'), waiting = b.build('queued'), canceled = b.build('canceled')
  const peer: HostAuthority = { ...owner, current: () => ({ ...view, parent: b.parent }) }
  const race: string[] = []
  // Interleave the dispatchers during the first writer's decision, then drop its return value.
  reserveHost(first, one, {
    ...owner,
    current() {
      race.push(reserveHost(waiting, two, peer).kind)
      return { ...view, parent: a.parent }
    },
  })
  assert.deepEqual(race, ['busy'])
  one.close()
  const restarted = open()
  const prior = recoverGrant(first, restarted, owner)
  assert.equal(prior.kind, 'receipt')
  for (const job of [waiting, canceled]) assert.equal(reserveHost(job, two, peer).kind, 'held')
  const release = { ...prior.tree, action: 'release' } as const
  owner.observe = tree => ({ ...tree, sealed: true, members: 1 })
  assert.equal(reserveHost(release, restarted, owner).kind, 'unknown')
  assert.equal(reserveHost(waiting, two, peer).kind, 'held')
  owner.observe = tree => ({ ...tree, sealed: true, members: 0 })
  assert.equal(reserveHost(release, restarted, owner).kind, 'released')
  assert.equal(reserveHost(release, two, owner).kind, 'ended')

  // Simulate the scheduler's wake with one cancellation and a changed checkout.
  peer.current = command => ({
    ...view, parent: b.parent,
    allowed: command.action === 'reserve' && command.dispatch !== canceled.dispatch && command.digest === 'build@def',
  })
  assert.equal(reserveHost({ ...canceled, digest: 'build@def' }, two, peer).kind, 'denied')
  assert.equal(reserveHost(waiting, two, peer).kind, 'denied')
  const fresh = { ...waiting, digest: 'build@def' }
  assert.deepEqual(reserveHost(fresh, two, peer), {
    kind: 'held', holds: [{ hold: 'unknown', resource: 'diskBytes', reason: 'refresh disk sample after release' }],
  })
  view.nowMs++
  view.sample = read(view.nowMs)
  assert.equal(reserveHost(fresh, two, peer).kind, 'granted')
  assert.equal(reserveHost(fresh, restarted, peer).kind, 'receipt')
  assert.equal(reserveHost({ ...b.build('extra'), digest: 'build@def' }, two, peer).kind, 'held')
  for (const job of [a.job, b.job]) assert.equal(recoverGrant(job, restarted, owner).kind, 'receipt')
  assert.equal(reserveHost(worker('C', 'one'), two, owner).kind, 'held')
})
