// Real: the Work Claims desk in a private file, the queue page reader, the planner and prepareTeam.
// Simulated: the published page, GitHub facts, capacity, identities, packets, folders, publication, the lock, the clock, rivals and crashes.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createDesk, openDesk, type Assignment } from '../../work-claims/examples/desk.mts'
import { occupied, prepareAvailable, type AvailableHost } from './available.mts'
import type { Batch } from './maintainers.mts'
import { prepareTeam, type Step } from './team.mts'

const base = 'c'.repeat(40), digest = 'd'.repeat(64), head = 'e'.repeat(40), all = ['A', 'B', 'C']
const identity: Record<string, string> = { A: 'ann', A2: 'ann', B: 'ben', C: 'cem', D: 'dan', 'github-7': 'guest' }
type Extra = { workKey?: string, scopes?: string[], ttlMs?: number, generation?: string }

function setup(t: TestContext, { order = [11, 12, 13], offers = all }: { order?: number[], offers?: string[] } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'available-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const location = createDesk(join(home, 'desk.sqlite'), 'repo')
  let now = 10, turn: Promise<unknown> = Promise.resolve()
  const open = () => openDesk(location, () => now)
  const facts = { order, offers, places: 3, validUntilMs: 1000, until: 1000, repairs: [] as number[], stale: [] as number[], claims: [] as number[], claimed: [] as string[], again: [] as number[], pulls: new Set<number>(), scopes: {} as Record<number, string[]>,
    reviews: [] as number[], workers: {} as Record<number, string[]>, shares: {} as Record<string, object> }
  const desk = open(), effects: string[] = []
  /** By default the host counts the whole desk in the same reading. Each code ticket there uses one place. */
  const counted = () => desk.snapshot().outstanding.map(row => row.op)
  const places = (ops: string[]) => Math.max(0, facts.places - desk.snapshot().outstanding.filter(row => ops.includes(row.op) &&
    /^\d+$/.test(row.workKey) && !facts.repairs.includes(Number(row.workKey))).length)
  const batch = (): Batch => ({
    revision: base, observedMs: 1, validUntilMs: facts.until, newWork: places(counted()), checked: [], claimed: facts.claimed,
    issues: facts.order.map(number => ({ number, id: 'id-' + number, updated: facts.stale.includes(number) ? 'r2' : 'r1', open: true, clear: true,
      pull: facts.pulls.has(number) ? { number: number + 100, head, action: facts.repairs.includes(number) ? 'repair' : facts.reviews.includes(number) ? 'review' : null, writer: 'A' } : null })),
    jobs: facts.order.map(number => ({ number, id: 'id-' + number, updated: 'r1', original: null,
      ...(facts.repairs.includes(number) ? { operation: 'repair', pull: number + 100, head } : facts.reviews.includes(number) ? { operation: 'review', pull: number + 100, head } : { operation: 'code' }),
      workers: facts.workers[number] ?? [...all, 'A2', 'A0', 'D'], needs: [], scopes: facts.scopes[number] ?? ['src/' + number] })),
    offers: facts.offers.map(optionId => ({ gateway: 'local', optionId, budget: optionId, sampleId: 's', slots: 1, observedMs: 1,
      validUntilMs: facts.validUntilMs, capabilities: ['code', 'review'], binding: { service: 'peer', tenantRef: 't', projectRef: 'p', connectionRevision: base }, ...facts.shares[optionId] })),
    queue: { queue: 'aiur/v1', project: 'aiur', base, revision: 'q1', order: facts.order.map(String), holds: [], dependencies: {}, conflicts: [],
      priorities: Object.fromEntries(facts.order.map(n => [n, 1])), claims: facts.claims.map(issue => ({ issue, files: ['src/' + issue] })) },
  })
  const steps = () => new Map<number, Step>(facts.order.map(n => [n, { op: (facts.again.includes(n) ? 'new-' : 'op-') + n, expectedGeneration: desk.snapshot().generation(String(n)), ttlMs: 500,
    branch: 'aiur/' + n, scope: 'One change', stop: 'Stop on drift', check: 'Run it', languages: ['typescript'] }]))
  const host: AvailableHost = {
    desk, repoId: 'repo', now: () => now, current: () => true, worker: name => identity[name],
    batch: async () => ({ batch: batch(), steps: steps(), counted: counted() }), queue: async () => batch().queue!,
    exclusive(decide) { const mine = turn.then(decide); turn = mine.catch(() => {}); return mine },
    instructions(input) { const text = JSON.stringify(input); return text + '\n\nPacket · sha256 ' + createHash('sha256').update(text).digest('hex') },
    workspace: async (job, _, branch) => { effects.push('folder ' + job.number); return { base: job.head ?? base, path: '/fixture/' + job.number, branch, ready: true } },
    publish: async job => { effects.push('branch ' + job.number); return true }, verify: async () => true,
  }
  /** Somebody else reserves at the same desk. */
  function take(holder: string, op: string, { workKey = op, scopes = ['held/' + op], ttlMs = 500, generation = '0' }: Extra = {}) {
    const claim = desk.reserve({ action: 'acquire', repoId: 'repo', op, holder, workKey, scopes, ttlMs, base, packetDigest: digest, expectedGeneration: generation })
    assert.ok(typeof claim === 'object', String(claim))
    return claim
  }
  /** Who got what, and why the others wait. */
  async function run(change: Partial<AvailableHost> = {}, rounds?: number) {
    const { ready, held, problem } = await prepareAvailable([], { ...host, ...change }, rounds)
    return { picked: Object.fromEntries(ready.map(row => [row.input.followUp, row.assignment.holder])), problem,
      why: Object.fromEntries(held.map(row => [row.number, row.reason])) }
  }
  /** The same host without this module. Its page already has every claim, and it keeps all offers. */
  async function control() {
    const claims = occupied(host).filter(row => /^\d+$/.test(row.workKey)).map(row => ({ issue: Number(row.workKey), files: row.scopes }))
    const page = { ...batch().queue!, claims }
    const { ready } = await prepareTeam({ ...batch(), queue: page }, [], steps(), { ...host, queue: async () => page })
    return Object.fromEntries(ready.map(row => [row.input.followUp, row.assignment.holder]))
  }
  /** The open operations of each worker. */
  const load = () => Object.fromEntries([...Map.groupBy(occupied(host), row => row.worker)].map(([name, rows]) => [name, rows.map(row => row.op)]))
  return { facts, host, desk, effects, take, run, control, load, reopen: open, at: (ms: number) => { now = ms } }
}
const ticket = (n: number): Extra => ({ workKey: String(n), scopes: ['src/' + n] })
/** At most one open operation for each worker. */
const single = (load: Record<string, string[]>) => Object.values(load).every(ops => ops.length === 1)

test('a busy worker stays out and the others go on, for all offers, one offer and a second name', async t => {
  const a = setup(t)
  a.take('A', 'first', ticket(11))
  assert.deepEqual(await a.run(), { picked: { 12: 'B', 13: 'C' }, problem: undefined, why: { 11: 'already claimed' } })
  assert.deepEqual(a.load(), { ann: ['first'], ben: ['op-12'], cem: ['op-13'] })

  const c = setup(t, { order: [13, 11, 12], offers: ['C'] })
  c.take('A', 'first', ticket(11))
  assert.deepEqual((await c.run()).picked, { 13: 'C' })
  const again = setup(t, { offers: ['A2'] })
  again.take('A', 'first', ticket(11))
  assert.deepEqual((await again.run()).picked, {})
  assert.deepEqual(again.load(), { ann: ['first'] })
  // The second name takes the one slot too.
  const both = setup(t, { order: [12, 13], offers: ['A', 'A2', 'C'] })
  assert.deepEqual((await both.run()).picked, { 12: 'A', 13: 'C' })
})

test('control: with all offers the same Scheduler gives the busy worker a second job', async t => {
  for (const offers of [all, ['A2', 'B', 'C']]) {
    const w = setup(t, { offers })
    w.take('A', 'first', ticket(11))
    assert.deepEqual(await w.control(), { 12: offers[0], 13: 'B' })
    assert.deepEqual(w.load().ann, ['first', 'op-12'])
  }
})

test('a reservation, an expired lease, a return and work without a ticket each fill the slot until the desk releases it', async t => {
  const w = setup(t, { order: [12], offers: ['A'] })
  const empty = async (why: string) => assert.deepEqual([(await w.run()).picked, w.load()], [{}, { ann: ['review'] }], why)
  const claim = w.take('A', 'review', { workKey: 'review-90', scopes: ['review-90'] })
  await empty('reserved')
  assert.ok(w.desk.acknowledge(claim))
  await empty('acknowledged')
  assert.ok(w.desk.returnEvidence(claim, digest))
  await empty('returned')
  assert.ok(w.desk.release(claim, digest))
  w.facts.offers = []
  assert.deepEqual((await w.run()).picked, {}, 'released, and no fresh capacity yet')
  w.facts.offers = ['A']
  assert.deepEqual((await w.run()).picked, { 12: 'A' })

  const late = setup(t, { order: [12], offers: ['A'] }), old = late.take('A', 'first', { ttlMs: 5 })
  late.at(20)
  assert.equal(late.desk.lookup('first')?.live, false)
  assert.deepEqual((await late.run()).picked, {})
  assert.ok(late.desk.reconcile(old, { workerStopped: true, checkoutChecked: true, digest }))
  assert.deepEqual((await late.run()).picked, { 12: 'A' })
})

test('after its release a worker is free for other files, while its open PR still holds the old ones', async t => {
  const w = setup(t, { order: [11, 12, 13], offers: ['A'] })
  w.facts.scopes[12] = ['src/11']
  const claim = w.take('A', 'first', ticket(11))
  w.facts.pulls.add(11)
  assert.deepEqual((await w.run()).picked, {})
  assert.ok(w.desk.acknowledge(claim) && w.desk.returnEvidence(claim, digest) && w.desk.release(claim, digest))
  assert.deepEqual(await w.run(), { picked: { 13: 'A' }, problem: undefined, why: { 11: 'check existing PR', 12: 'overlapping work' } })
})

test('a rival that takes the worker of a job ends the rest of the plan, and the Scheduler chooses again in queue order', async t => {
  // The rival takes the worker of the first ticket. Only C is left, and C gets that ticket, not the later one.
  for (const moment of ['instructions', 'lock'] as const) {
    const w = setup(t, { order: [12, 13], offers: ['B', 'C'] })
    let rival: Assignment | undefined
    const arrive = () => { rival ??= w.take('B', 'rival', { workKey: 'review-90', scopes: ['review-90'] }) }
    const { picked, why } = await w.run(moment === 'lock' ? { queue: async () => { arrive(); return w.host.queue() } } :
      { instructions: input => { arrive(); return w.host.instructions!(input) } })
    assert.deepEqual([picked, why], [{ 12: 'C' }, { 13: 'no offers' }], moment)
    assert.deepEqual([w.load(), w.effects], [{ ben: ['rival'], cem: ['op-12'] }, ['folder 12', 'branch 12']])
    assert.deepEqual(w.desk.lookup('rival')?.assignment, rival)
  }
  // A plan with a single job chooses again too.
  const one = setup(t, { order: [12], offers: ['B', 'C'] })
  const next = await one.run({ instructions: input => { if (!one.desk.lookup('rival')) one.take('B', 'rival'); return one.host.instructions!(input) } })
  assert.deepEqual([next.picked, one.load()], [{ 12: 'C' }, { ben: ['rival'], cem: ['op-12'] }])
  // The rival takes a ticket of the plan with a worker of its own.
  const w = setup(t, { order: [12, 13], offers: ['B'] })
  const { picked } = await w.run({ queue: async () => { if (!w.desk.lookup('rival')) w.take('github-7', 'rival', ticket(12)); return w.host.queue() } })
  assert.deepEqual([picked, w.load()], [{ 13: 'B' }, { guest: ['rival'], ben: ['op-13'] }])
  // A rival in every round ends after the last one and never in a double assignment.
  const busy = setup(t, { order: [12], offers: all })
  let n = 0
  const last = await busy.run({ instructions: input => { busy.take(all[n++], 'rival-' + n); return busy.host.instructions!(input) } }, 2)
  assert.deepEqual([last.picked, last.why, n], [{}, { 12: 'check instructions' }, 2])
})

test('a rival that takes only files or a ticket costs one job, and its worker gets the next one', async t => {
  // The last claim has already expired. The desk then still blocks its files.
  for (const claim of [ticket(12), { scopes: ['src/12'] }, { scopes: ['src/12'], ttlMs: 5 }] as Extra[]) for (const moment of ['instructions', 'lock', 'reserve']) {
    const w = setup(t, { order: [12, 13], offers: ['B'] })
    const arrive = () => { if (w.desk.lookup('rival')) return; w.take('github-7', 'rival', claim); if (claim.ttlMs) w.at(20) }
    const { picked, why } = await w.run({
      instructions(input) { if (moment === 'instructions') arrive(); return w.host.instructions!(input) },
      queue: async () => { if (moment === 'lock') arrive(); return w.host.queue() },
      desk: { ...w.desk, reserve(input) { if (moment === 'reserve') arrive(); return w.desk.reserve(input) } },
    })
    assert.deepEqual([picked, Object.keys(why), w.load()], [{ 13: 'B' }, ['12'], { guest: ['rival'], ben: ['op-13'] }], moment)
  }
})

test('a rival that takes workers without a job in this plan, or of a later job, disturbs nobody', async t => {
  const w = setup(t, { order: [12], offers: [...all, 'D'] })
  w.facts.places = 4
  let rounds = 0
  const { picked } = await w.run({ batch: async () => { rounds++; return w.host.batch() },
    instructions(input) { for (const name of ['B', 'C', 'D']) w.take(name, 'rival-' + name); return w.host.instructions!(input) } })
  assert.deepEqual([picked, rounds], [{ 12: 'A' }, 1])
  // C loses its slot while 12 waits for the lock. Only 13 has to wait.
  const later = setup(t, { order: [12, 13], offers: ['B', 'C'] })
  const next = await later.run({ queue: async () => { if (!later.desk.lookup('rival')) later.take('C', 'rival'); return later.host.queue() } }, 1)
  assert.deepEqual(next.picked, { 12: 'B' })
  // 13 is already reserved when the worker of 12 gets a second job. Only 12 stops.
  const done = setup(t, { order: [12, 13], offers: ['B', 'C'] })
  const last = await done.run({ verify: async job => { if (job.number === 13) done.take('B', 'rival'); return true } })
  assert.deepEqual([last.picked, last.why], [{ 13: 'C' }, { 12: 'recheck worker' }])
})

test('work that is released while the batch is read still counts in that round', async t => {
  for (const rounds of [1, 2]) {
    const w = setup(t, { order: [11, 12, 13, 14], offers: ['A', 'B'] })
    w.facts.scopes[12] = ['src/11']
    const claim = w.take('A', 'first', ticket(11))
    let reads = 0
    const { picked, why } = await w.run({ async batch() {
      const old = await w.host.batch()
      if (++reads > 1) return old
      // The worker opens its PR, returns the work and is released. This batch was read just before that.
      w.facts.pulls.add(11)
      assert.ok(w.desk.acknowledge(claim) && w.desk.returnEvidence(claim, digest) && w.desk.release(claim, digest))
      return old
    } }, rounds)
    // First neither the files nor the worker are free. Then the PR holds the files, and a fresh offer shows the worker.
    assert.deepEqual([picked, why, reads], rounds === 1 ? [{ 13: 'B' }, { 11: 'already claimed', 12: 'overlapping work', 14: 'no offers' }, 1] :
      [{ 13: 'B', 14: 'A' }, { 11: 'check existing PR', 12: 'overlapping work' }, 2])
  }
})

test('a round without a first reading prepares nobody, and the next one goes on', async t => {
  const w = setup(t)
  let reads = 0
  const once = { ...w.desk, snapshot() { if (++reads === 1) throw Error('unreadable'); return w.desk.snapshot() } }
  const held = { picked: {}, problem: 'check availability: no reading before the batch', why: { 11: 'check availability', 12: 'check availability', 13: 'check availability' } }
  assert.deepEqual(await w.run({ desk: once }, 1), held)
  reads = 0
  assert.deepEqual(await w.run({ desk: once }, 2), { picked: { 11: 'A', 12: 'B', 13: 'C' }, problem: undefined, why: {} })
})

test('a job that the host refuses twice frees its worker, also under a second name', async t => {
  const w = setup(t, { order: [12, 13, 14, 15] })
  w.facts.places = 4
  const { picked, why } = await w.run({ current: job => job.number !== 12 })
  assert.deepEqual([picked, why], [{ 13: 'B', 14: 'C', 15: 'A' }, { 12: 'no offers' }])
  // A single refusal changes nothing.
  const one = setup(t, { order: [12, 13], offers: ['A'] })
  let refusals = 0
  assert.deepEqual((await one.run({ current: job => job.number !== 12 || ++refusals > 1 })).picked, { 12: 'A' })
  // Only two refusals in a row count. Here a permit comes between them, but the first publication fails its checks.
  const mixed = setup(t, { order: [12], offers: ['A'] }), answers = [false, true, false, true]
  let asks = 0, round = 0
  const last = await mixed.run({ batch: async () => { round++; return mixed.host.batch() },
    current: () => answers[round - 1] ?? true,
    queue() { if (round === 2 && !asks++) throw Error('no answer'); return mixed.host.queue() } }, 4)
  assert.deepEqual([last.picked, round], [{ 12: 'A' }, 4])
  // One refusal for each worker leaves both in place.
  const pair = setup(t, { order: [12], offers: ['A', 'B'] }), turns: string[] = []
  const third = await pair.run({ batch: async () => { pair.facts.offers = [['A'], ['B'], ['B']][turns.length]; return pair.host.batch() },
    current(job) { turns.push(job.worker); return turns.length > 2 } })
  assert.deepEqual([third.picked, turns.slice(0, 3)], [{ 12: 'B' }, ['A', 'B', 'B']])
  const both = setup(t, { order: [12], offers: ['A', 'A2'] })
  let asked = 0
  const none = await both.run({ current() { asked++; return false } })
  assert.deepEqual([none.picked, none.why, asked], [{}, { 12: 'no approved worker' }, 2])
})

test('the report has every reservation of this call, whichever reading fails', async t => {
  const names = ['now', 'current', 'queue', 'batch', 'worker'] as const
  let failures = 0
  // Once in a single round, or from then on in all rounds.
  for (const [rounds, lasting, order] of [[1, false, [12]], [3, true, [12, 13]]] as const) for (const name of names) for (let at = 1; ; at++) {
    const w = setup(t, { order: [...order] }), real = w.host[name] as (...args: unknown[]) => unknown
    let calls = 0
    const { ready, held } = await prepareAvailable([], { ...w.host, [name](...args: unknown[]) {
      calls++
      if (calls === at || lasting && calls > at) throw Error('no answer')
      return real(...args)
    } }, rounds)
    const reported = [...ready.map(row => row.assignment.op), ...held.flatMap(row => row.op ?? [])]
    for (const { op } of w.desk.snapshot().outstanding) assert.ok(reported.includes(op), [rounds, name, lasting, at, op].join(' '))
    assert.equal(new Set(held.map(row => row.number)).size, held.length)
    assert.ok(single(w.load()))
    if (calls < at) break
    failures++
  }
  assert.ok(failures > 50)
})

test('an operation that the desk has settled leaves the report, and its ticket can go out again', async t => {
  const w = setup(t, { order: [12, 13], offers: [...all, 'D'] })
  let round = 0
  const { picked, why } = await w.run({ batch: async () => { round++; return w.host.batch() },
    publish: async job => { if (round === 1 && job.number === 12) throw Error('reply lost'); return true },
    async queue() {
      if (round === 1 && w.desk.lookup('op-12') && !w.desk.lookup('rival')) w.take('B', 'rival')
      if (round === 2 && !w.desk.lookup('later')) {
        const { assignment } = w.desk.lookup('op-12')!
        assert.ok(w.desk.acknowledge(assignment) && w.desk.returnEvidence(assignment, digest) && w.desk.release(assignment, digest))
        w.facts.again.push(12)
        w.take('C', 'later')
      }
      return w.host.queue()
    } })
  assert.deepEqual([picked, why, round], [{ 12: 'A', 13: 'D' }, {}, 3])
})

test('a ticket that is settled and goes out again is reported under its new operation', async t => {
  // First op-12 was ready, or its reply was lost. Then the reply of new-12 is lost, or the host stops answering after it.
  for (const first of [true, false]) for (const end of ['publication', 'clock']) {
    const w = setup(t, { order: [12, 13], offers: [...all, 'D'] })
    let round = 0
    const { ready, held } = await prepareAvailable([], { ...w.host, batch: async () => { round++; return w.host.batch() },
      publish: async job => { if (job.number === 12 && (round === 1 ? !first : end === 'publication')) throw Error('reply lost'); return true },
      now() { if (end === 'clock' && w.desk.lookup('new-12')) throw Error('no answer'); return w.host.now() },
      async queue() {
        if (round === 1 && w.desk.lookup('op-12') && !w.desk.lookup('rival')) w.take('B', 'rival')
        if (round === 2 && !w.desk.lookup('later')) {
          const { assignment } = w.desk.lookup('op-12')!
          assert.ok(w.desk.acknowledge(assignment) && w.desk.returnEvidence(assignment, digest) && w.desk.release(assignment, digest))
          w.facts.again.push(12)
          w.take('C', 'later')
        }
        return w.host.queue()
      } })
    assert.deepEqual(w.load().ann, ['new-12'])
    assert.equal(ready.some(row => row.input.followUp === 12), false)
    assert.deepEqual(held.filter(row => row.number === 12).map(row => row.op), ['new-12'], [first, end].join(' '))
  }
})

test('a new operation is reported when the old one ended before the round that fails', async t => {
  for (const rounds of [2, 3]) {
    const w = setup(t, { order: [12, 13], offers: [...all, 'D'] })
    const { held } = await prepareAvailable([], { ...w.host,
      async publish(job) {
        if (job.number !== 12) return true
        // The reply is lost, and the owner settles the operation at once.
        const { assignment } = w.desk.lookup('op-12')!
        assert.ok(w.desk.acknowledge(assignment) && w.desk.returnEvidence(assignment, digest) && w.desk.release(assignment, digest))
        w.facts.again.push(12)
        throw Error('reply lost')
      },
      now() { if (w.desk.lookup('new-12')) throw Error('no answer'); return w.host.now() },
      async queue() { if (w.desk.lookup('op-12') && !w.desk.lookup('rival')) w.take('B', 'rival'); return w.host.queue() },
    }, rounds)
    assert.deepEqual(w.load().ann, ['new-12'])
    assert.deepEqual(held.filter(row => row.number === 12).map(row => row.op), ['new-12'], String(rounds))
  }
})

test('a holder that nobody knows and a clock without an answer at the last check hold every handoff', async t => {
  for (const end of ['holder', 'clock']) {
    const w = setup(t, { order: [12, 13] })
    let verified = 0, checks = 0
    const { picked, why, problem } = await w.run({ verify: async () => { verified++; return true },
      current(job) {
        // Both handoffs have passed every check. This is the last question about 12.
        if (verified === 2 && ++checks === 4 && end === 'holder') w.take('stranger', 'odd')
        return true
      },
      now() { if (end === 'clock' && checks >= 4) throw Error('no answer'); return w.host.now() },
    })
    assert.deepEqual([picked, why, problem], [{}, { 12: 'recheck worker', 13: 'recheck worker' },
      end === 'holder' ? 'check availability: unknown holder of odd' : undefined], end)
  }
})

test('the facts of the host stay as they were', async t => {
  const w = setup(t), facts = await w.host.batch(), before = structuredClone(facts)
  w.take('A', 'first', ticket(11))
  await w.run({ batch: async () => facts, current: job => job.number !== 12 })
  assert.deepEqual(facts, before)
})

test('two leads at one desk, each with its own operations, never give one worker two jobs', async t => {
  const w = setup(t, { order: [11, 12, 13, 14] })
  const second = async () => {
    const next = await w.host.batch()
    return { ...next, steps: new Map([...next.steps].map(([n, step]) => [n, { ...step, op: 'second-' + n }])) }
  }
  const runs = await Promise.all([w.run(), w.run({ batch: second })])
  assert.ok(single(w.load()))
  assert.deepEqual(runs.flatMap(row => Object.keys(row.picked)).sort(), ['11', '12', '13'])
})

test('a rival that ignores the lock and comes after the last check stops the job before any folder or branch', async t => {
  const w = setup(t, { order: [12, 13], offers: ['B', 'C'] })
  const { picked, why } = await w.run({ desk: { ...w.desk, reserve(input) {
    if (!w.desk.lookup('rival')) w.take('B', 'rival')
    return w.desk.reserve(input)
  } } })
  // The desk has no rule for one job per worker. Both rows stay for the lead, and nothing was handed over.
  assert.deepEqual(w.load().ben.toSorted(), ['op-12', 'rival'])
  assert.deepEqual([picked, Object.keys(why)], [{ 13: 'C' }, ['12']])
  assert.deepEqual(w.effects, ['folder 13', 'branch 13'])
})

test('a rival that arrives after one reservation takes nothing back, and the intake limit counts all rounds', async t => {
  const w = setup(t, { order: [12, 13, 14], offers: all })
  w.facts.places = 2
  const { picked, why } = await w.run({ queue: async () => {
    if (w.desk.lookup('op-12') && !w.desk.lookup('rival')) w.take('B', 'rival')
    return w.host.queue()
  } })
  assert.deepEqual([picked, why], [{ 12: 'A', 13: 'C' }, { 14: 'intake limit' }])
  assert.ok(single(w.load()))
})

/** Only A can do 11 and only B can do 13. Both can do 12. The order changes as soon as the desk has `first`. */
function reordered(t: TestContext, order: number[], next: number[], first = 'op-11') {
  const w = setup(t, { order, offers: ['A', 'B'] }), tried: string[] = []
  w.facts.places = 2
  w.facts.workers = { 11: ['A'], 12: ['A', 'B'], 13: ['B'] }
  const change: Partial<AvailableHost> = { queue: async () => { if (w.desk.lookup(first)) w.facts.order = next; return w.host.queue() },
    desk: { ...w.desk, reserve(task) { tried.push(task.workKey + '/' + task.holder); return w.desk.reserve(task) } } }
  return { ...w, tried, change }
}

test('a worker that this pass has reserved takes no part in a later decision, so a changed order moves only the others', async t => {
  for (const order of [[11, 13, 12], [13, 11, 12]]) for (const offers of [['A', 'B'], ['B', 'A']]) {
    // The first reservation stays. Then 12 comes before the other ticket, and only the other worker is left for it.
    const [first, second] = order, left = first === 11 ? 'B' : 'A', mine = first === 11 ? 'A' : 'B', name = order + ' ' + offers
    const w = reordered(t, order, [12, 11, 13], 'op-' + first)
    w.facts.offers = offers
    const one = await w.run(w.change, 1)
    assert.deepEqual([one.picked, one.why[second], w.tried], [{ [first]: mine }, 'refresh queue', [first + '/' + mine]], name)
    const kept = w.desk.lookup('op-' + first)
    const two = await w.run(w.change, 1)
    assert.deepEqual([two.picked, two.why[second], w.tried], [{ 12: left }, 'intake limit', [first + '/' + mine, '12/' + left]], name)
    assert.deepEqual([w.desk.lookup('op-' + first), w.load()], [kept, { [identity[mine]]: ['op-' + first], [identity[left]]: ['op-12'] }], name)
    // One call with two rounds does the same.
    const both = reordered(t, order, [12, 11, 13], 'op-' + first)
    assert.deepEqual([(await both.run(both.change)).picked, both.tried], [{ [first]: mine, 12: left }, w.tried], name)
    // With the same priority both go on at once.
    const same = reordered(t, order, order)
    assert.deepEqual([(await same.run(same.change, 1)).picked, same.tried.sort()], [{ 11: 'A', 13: 'B' }, ['11/A', '13/B']], name)
  }
})

test('a job that would now go to another worker is not reserved for the old one', async t => {
  // First 13 goes to B and 12 to C. In the new order 12 takes B, so 13 belongs to C.
  const w = reordered(t, [11, 13, 12], [12, 11, 13])
  w.facts.offers = all
  w.facts.places = 3
  w.facts.workers = { 11: ['A'], 12: ['B', 'C'], 13: ['B', 'C'] }
  await w.run(w.change, 1)
  assert.deepEqual(w.tried, ['11/A'])
  assert.deepEqual((await w.run(w.change, 1)).picked, { 12: 'B', 13: 'C' })
})

test('a reservation with a lost reply and one whose ticket is held or gone by now still fill their worker', async t => {
  const lost = reordered(t, [11, 13, 12], [12, 11, 13]), { reserve } = lost.change.desk!
  const once = { ...lost.change, desk: { ...lost.desk, reserve(task: Parameters<typeof reserve>[0]) { const claim = reserve(task); if (task.op === 'op-11') throw Error('reply lost'); return claim } } }
  const { picked } = await lost.run(once)
  assert.deepEqual([picked, lost.tried, lost.load()], [{ 12: 'B' }, ['11/A', '12/B'], { ann: ['op-11'], ben: ['op-12'] }])
  for (const next of [{ order: ['12', '11', '13'], holds: ['11'] }, { order: ['12', '13'], priorities: { 12: 1, 13: 1 } }]) {
    const w = reordered(t, [11, 13, 12], [11, 13, 12]), queue = w.host.queue
    await w.run({ ...w.change, queue: async () => ({ ...await queue(), ...w.desk.lookup('op-11') && next }) }, 1)
    assert.deepEqual(w.tried, ['11/A'])
  }
  // Its files stay taken, so 14 does not come before 13.
  const files = reordered(t, [11, 14, 13], [11, 14, 13])
  files.facts.scopes[14] = ['src/11']
  files.facts.workers[14] = ['B']
  assert.deepEqual((await files.run(files.change, 1)).picked, { 11: 'A', 13: 'B' })
  // A job that the host refused before its reservation leaves its worker free for 12, so 13 keeps B.
  const free = reordered(t, [11, 13, 12], [11, 13, 12])
  await free.run({ ...free.change, current: job => job.number !== 11, queue: async () => { free.facts.order = [12, 11, 13]; return free.host.queue() } }, 1)
  assert.deepEqual(free.tried, ['13/B'])
})

test('each reservation of this pass uses its place, its budget and its limits once', async t => {
  const limit = (remaining: number) => ({ limits: [{ id: 'both', sampleId: 's', remaining }] }), budget = (slots: number) => ({ budget: 'both', slots })
  const shares: [string, (left: number) => Record<string, object>][] = [['limit', left => ({ A: limit(left), B: limit(left) })], ['budget', left => ({ A: budget(left), B: budget(left) })],
    ['a budget and a limit', left => ({ A: { ...budget(left) }, B: limit(left) })]]
  // Enough for both, also if the desk already shows 11. Only one: 13 was never planned.
  for (const [name, share] of shares) for (const [left, tried] of [[2, ['11/A', '13/B']], [1, ['11/A']]] as const) {
    const w = reordered(t, [11, 13, 12], [11, 13, 12])
    w.facts.shares = share(left)
    await w.run(w.change, 1)
    assert.deepEqual(w.tried, tried, name + ' ' + left)
  }
  // Two places. 11 has one of them. C could do 14, which now comes first, so 13 waits for the next decision.
  for (const places of [2, 3]) {
    const w = reordered(t, [11, 13, 14], [14, 11, 13])
    w.facts.offers = all
    w.facts.places = places
    w.facts.workers[14] = ['C']
    await w.run(w.change, 1)
    assert.deepEqual(w.tried, places === 2 ? ['11/A'] : ['11/A', '13/B', '14/C'])
    assert.deepEqual((await w.run(w.change, 1)).picked, places === 2 ? { 14: 'C' } : {})
  }
  // The same for the last start of a shared limit.
  const w = reordered(t, [11, 13, 14], [14, 11, 13])
  w.facts.offers = all
  w.facts.places = 3
  w.facts.workers[14] = ['C']
  w.facts.shares = { A: limit(2), B: limit(2), C: limit(2) }
  await w.run(w.change, 1)
  assert.deepEqual(w.tried, ['11/A'])
})

test('an operation that the desk had before the pass keeps its turn in the plan, so it does not stop another job', async t => {
  // B and C can do 11, and C has more room in its shared budget. 12 uses the same budget and comes later. Found by the second reader.
  for (const kind of ['released ticket', 'open review'] as const) {
    const w = setup(t, { order: [11, 12], offers: ['B', 'C', 'D'] }), both = { budget: 'both', slots: 2 }, ticketed = kind === 'released ticket'
    w.facts.workers = { 11: ['B', 'C'], 12: ['D'] }
    w.facts.shares = { C: both, D: both }
    if (!ticketed) { w.facts.reviews.push(11, 12); w.facts.pulls.add(11).add(12) }
    const old = w.take('D', 'op-12', ticketed ? ticket(12) : { workKey: 'review-112', scopes: ['review-112'] })
    if (ticketed) assert.ok(w.desk.acknowledge(old) && w.desk.returnEvidence(old, digest) && w.desk.release(old, digest))
    const { batch, steps } = await w.host.batch(), { ready, held } = await prepareTeam(batch, [], steps, w.host)
    assert.deepEqual([ready.map(row => row.assignment.holder), held.map(row => row.number + ' ' + row.reason)], [['C'], ['12 recover existing operation']], kind)
  }
})

test('a review or a repair of this pass fills its worker, but takes no place for a new ticket', async t => {
  for (const kind of ['reviews', 'repairs'] as const) for (const next of [[11, 13, 12], [12, 11, 13]]) {
    const w = reordered(t, [11, 13, 12], next)
    w.facts[kind].push(11)
    w.facts.pulls.add(11)
    w.facts.places = 1
    // A writer does not review its own PR.
    const mine = kind === 'reviews' ? 'B' : 'A', other = kind === 'reviews' ? 'A' : 'B', key = kind === 'reviews' ? 'review-111' : '11'
    w.facts.workers = { 11: [mine], 12: ['A', 'B'], 13: [other] }
    const { picked } = await w.run(w.change, 1)
    const same = next[0] === 11
    assert.deepEqual([picked, w.tried], same ? [{ 11: mine, 13: other }, [key + '/' + mine, '13/' + other]] : [{ 11: mine }, [key + '/' + mine]], kind + next)
    if (!same) assert.deepEqual((await w.run(w.change, 1)).picked[12], other)
  }
  // Two tickets of one pull request give one review, and the new ticket keeps its worker.
  const w = setup(t, { order: [12, 14, 13], offers: ['B', 'C'] })
  w.facts.reviews.push(12, 14)
  for (const n of [12, 14]) w.facts.pulls.add(n)
  const one = { async batch() {
    const next = await w.host.batch(), { issues, jobs } = next.batch
    for (const row of issues) if (row.pull) row.pull.number = 112
    for (const row of jobs) if (row.pull) row.pull = 112
    return next
  } }
  assert.deepEqual(await w.run(one, 1), { picked: { 12: 'B', 13: 'C' }, problem: undefined, why: { 14: 'PR already selected' } })
})

test('no round starts more tickets than there are places, whatever the next number already includes', async t => {
  // Three places. This call starts 12, and a rival takes one. Then the host reads the number again.
  for (const how of ['ready', 'lost reply', 'ended', 'ended, no answer', 'repair']) for (const [newWork, counted, more] of [
    [1, ['op-12', 'rival'], 1], [2, ['rival'], 1], [2, ['op-12'], 1], [3, [], 1],
    // The number includes both, but the host has no evidence of it. The last place then stays free.
    [1, [], 0], [1, ['rival'], 0],
  ] as [number, string[], number][]) {
    const w = setup(t, { order: [12, 13, 14, 15], offers: [...all, 'D'] }), repair = how === 'repair'
    if (repair) { w.facts.pulls.add(12); w.facts.repairs.push(12) }
    let round = 0
    const lookup: typeof w.desk.lookup = op => { if (how === 'ended, no answer' && round === 2 && op === 'op-12') throw Error('no answer'); return w.desk.lookup(op) }
    const { ready, problem } = await prepareAvailable([], { ...w.host, desk: { ...w.desk, lookup },
      async batch() {
        const next = await w.host.batch()
        round++
        return round === 1 ? next : { ...next, batch: { ...next.batch, newWork }, counted }
      },
      async publish(job) {
        if (job.number !== 12 || how === 'ready') return true
        const { assignment } = w.desk.lookup('op-12')!
        // Its PR is open then, and the desk does not show the operation in the next round.
        if (how.startsWith('ended')) {
          w.facts.pulls.add(12)
          assert.ok(w.desk.acknowledge(assignment) && w.desk.returnEvidence(assignment, digest) && w.desk.release(assignment, digest))
        }
        throw Error('reply lost')
      },
      queue: async () => { if (w.desk.lookup('op-12') && !w.desk.lookup('rival')) w.take('B', 'rival', { workKey: '90' }); return w.host.queue() },
    })
    const started = [13, 14, 15].filter(number => w.desk.lookup('op-' + number)).length
    // The repair of 12 takes no place, so one more ticket can start.
    const room = repair ? Math.max(0, newWork - (counted.includes('rival') ? 0 : 1)) : more
    assert.deepEqual([started, round, problem], [room, 2, undefined], [how, newWork, counted].join(' '))
    assert.ok(started + 1 + (repair ? 0 : 1) <= 3)
    assert.equal(ready.length, room + (how === 'ready' || repair ? 1 : 0))
    assert.ok(single(w.load()))
  }
})

test('a start that ends before the next reading still takes its place', async t => {
  // Two places. 12 starts, and a rival starts 90. One of them ends soon, and the number never includes any of them.
  for (const [ends, shown] of [['rival', 1], ['rival', 2], ['own', 0], ['own, no answer', 0]] as const) {
    const w = setup(t, { order: [12, 13, 14], offers: [...all, 'D'] })
    const finish = (op: string) => {
      const { assignment } = w.desk.lookup(op)!
      assert.ok(w.desk.acknowledge(assignment) && w.desk.returnEvidence(assignment, digest) && w.desk.release(assignment, digest))
    }
    const lookup: typeof w.desk.lookup = op => {
      const row = w.desk.lookup(op)
      if (ends === 'own, no answer' && op === 'op-12' && row?.status === 'released') throw Error('no answer')
      return row
    }
    let shows = 0
    await w.run({ batch: async () => { const next = await w.host.batch(); return { ...next, batch: { ...next.batch, newWork: 2 }, counted: [] } },
      queue: async () => { if (w.desk.lookup('op-12') && !w.desk.lookup('rival')) w.take('D', 'rival', { workKey: '90' }); return w.host.queue() },
      desk: { ...w.desk, lookup, snapshot() {
        const now = w.desk.snapshot()
        if (ends === 'rival' && now.outstanding.some(row => row.op === 'rival') && ++shows === shown) finish('rival')
        return now
      }, reserve(input) {
        const claim = w.desk.reserve(input)
        if (ends.startsWith('own') && input.op === 'op-12') { finish('op-12'); w.facts.pulls.add(12) }
        return claim
      } } })
    assert.deepEqual(['op-12', 'rival', 'op-13', 'op-14'].filter(op => w.desk.lookup(op)), ['op-12', 'rival'], [ends, shown].join(' '))
  }
})

test('the repair of a ticket does not give back the place of its start', async t => {
  const w = setup(t, { order: [12, 13] })
  // Each round ends one review while it reads, so the next round follows. The saved step keeps its old operation.
  const reviews = ['review-1', 'review-2'].map(workKey => w.take('D', workKey, { workKey, scopes: [workKey] }))
  let round = 0
  const { why } = await w.run({ async batch() {
    const next = await w.host.batch(), claim = reviews[round++]
    if (claim) assert.ok(w.desk.acknowledge(claim) && w.desk.returnEvidence(claim, digest) && w.desk.release(claim, digest))
    return { ...next, batch: { ...next.batch, newWork: 1 }, counted: [] }
  }, desk: { ...w.desk, reserve(input) {
    const claim = w.desk.reserve(input)
    assert.ok(typeof claim === 'object' && w.desk.acknowledge(claim) && w.desk.returnEvidence(claim, digest) && w.desk.release(claim, digest))
    w.facts.pulls.add(12)
    w.facts.repairs.push(12)
    return claim
  } } })
  assert.deepEqual([w.desk.lookup('op-13'), why, round], [undefined, { 12: 'recover existing operation', 13: 'intake limit' }, 3])
})

test('an operation that was planned for a repair takes a place when it starts the ticket', async t => {
  for (const answer of [true, false]) {
    const w = setup(t, { order: [12, 13] }), reviews = ['review-1', 'review-2'].map(workKey => w.take('D', workKey, { workKey, scopes: [workKey] }))
    w.facts.pulls.add(12)
    w.facts.repairs.push(12)
    let round = 0
    const lookup: typeof w.desk.lookup = op => { if (!answer && round === 1 && op === 'op-12') throw Error('no answer'); return w.desk.lookup(op) }
    await w.run({ async batch() {
      // The host refuses the repair, and its PR is gone after the first round. Each round ends one review while it reads, so the next round follows.
      if (++round === 2) { w.facts.pulls.clear(); w.facts.repairs.length = 0 }
      const next = await w.host.batch(), review = reviews[round - 1]
      if (review) assert.ok(w.desk.acknowledge(review) && w.desk.returnEvidence(review, digest) && w.desk.release(review, digest))
      return { ...next, batch: { ...next.batch, newWork: round === 1 ? 0 : 1 }, counted: [] }
    }, current: () => round > 1, desk: { ...w.desk, lookup } })
    assert.deepEqual([['op-12', 'op-13'].filter(op => w.desk.lookup(op)), round], [['op-12'], 3], String(answer))
  }
})

test('a refused repair that starts the ticket later leaves the last place to a rival', async t => {
  // Two places in the second round. 12 starts, and then a rival may take the other one. The desk may not say if the repair reached it.
  for (const answer of [true, false]) for (const rival of [true, false]) {
    const w = setup(t, { order: [12, 13, 14], offers: all }), review = w.take('github-7', 'review-1', { workKey: 'review-1' })
    w.facts.pulls.add(12)
    w.facts.repairs.push(12)
    let round = 0
    const lookup: typeof w.desk.lookup = op => { if (!answer && round === 1 && op === 'op-12') throw Error('no answer'); return w.desk.lookup(op) }
    await w.run({ async batch() {
      if (++round === 2) { w.facts.pulls.clear(); w.facts.repairs.length = 0 }
      const next = await w.host.batch()
      if (round === 1) assert.ok(w.desk.acknowledge(review) && w.desk.returnEvidence(review, digest) && w.desk.release(review, digest))
      return { ...next, batch: { ...next.batch, newWork: round === 1 ? 0 : 2 }, counted: [] }
    }, current: () => round > 1, desk: { ...w.desk, lookup },
    queue: async () => { if (rival && w.desk.lookup('op-12') && !w.desk.lookup('rival')) w.take('D', 'rival', { workKey: '90' }); return w.host.queue() } })
    const started = ['op-12', 'rival', 'op-13', 'op-14'].filter(op => w.desk.lookup(op))
    assert.deepEqual(started, ['op-12', rival ? 'rival' : 'op-13'], [answer, rival].join(' '))
  }
})

test('a refused repair that another lead turns into a start takes one place, with one or two places left', async t => {
  for (const places of [1, 2]) for (const missing of [[], [1], [2], [1, 2]]) {
    const w = setup(t, { order: [12, 13, 14] }), review = w.take('github-7', 'review-1', { workKey: 'review-1' })
    w.facts.pulls.add(12)
    w.facts.repairs.push(12)
    let round = 0
    const lookup: typeof w.desk.lookup = op => { if (op === 'op-12' && missing.includes(round)) throw Error('no answer'); return w.desk.lookup(op) }
    await w.run({ async batch() {
      if (++round === 2) {
        w.facts.pulls.clear()
        w.facts.repairs.length = 0
        // The other lead has the same saved steps.
        w.take('D', 'op-12', ticket(12))
      }
      const next = await w.host.batch()
      // The first round ends a review while it reads, so a second one follows.
      if (round === 1) assert.ok(w.desk.acknowledge(review) && w.desk.returnEvidence(review, digest) && w.desk.release(review, digest))
      return { ...next, batch: { ...next.batch, newWork: round === 1 ? 0 : places }, counted: [] }
    }, current: () => round > 1, desk: { ...w.desk, lookup } })
    // The desk must name the holder of op-12 before anything else starts.
    const others = places === 2 && !missing.includes(2) ? ['op-13'] : []
    assert.deepEqual(['op-12', 'op-13', 'op-14'].filter(op => w.desk.lookup(op)), ['op-12', ...others], [places, ...missing].join())
  }
})

test('a repair that the desk refuses, because the same operation just started the ticket, takes the place', async t => {
  const w = setup(t, { order: [12, 13] }), review = w.take('github-7', 'review-1', { workKey: 'review-1' })
  w.facts.pulls.add(12)
  w.facts.repairs.push(12)
  let round = 0
  await w.run({ async batch() {
    const next = await w.host.batch()
    if (++round === 1) assert.ok(w.desk.acknowledge(review) && w.desk.returnEvidence(review, digest) && w.desk.release(review, digest))
    return { ...next, batch: { ...next.batch, newWork: round === 1 ? 0 : 1 }, counted: [] }
  }, desk: { ...w.desk, reserve(input) {
    // This lead ignores the lock.
    if (input.op === 'op-12') w.take('D', 'op-12', ticket(12))
    return w.desk.reserve(input)
  } } })
  assert.deepEqual([w.desk.lookup('op-12')?.assignment.holder, w.desk.lookup('op-13'), round >= 2], ['D', undefined, true])
})

test('a repair of this call takes no place, and a refused one only as long as the desk gives no answer about it', async t => {
  for (const missing of [0, 1, 2]) {
    const w = setup(t, { order: [12, 13] }), reviews = ['review-1', 'review-2'].map(workKey => w.take('D', workKey, { workKey, scopes: [workKey] }))
    w.facts.pulls.add(12)
    w.facts.repairs.push(12)
    let round = 0
    const lookup: typeof w.desk.lookup = op => { if (op === 'op-12' && round > 0 && round <= missing) throw Error('no answer'); return w.desk.lookup(op) }
    await w.run({ async batch() {
      // The repair is not in the later plans. Each round ends one review while it reads, so the next round follows.
      if (++round === 2) w.facts.order = [13]
      const next = await w.host.batch(), review = reviews[round - 1]
      if (review) assert.ok(w.desk.acknowledge(review) && w.desk.returnEvidence(review, digest) && w.desk.release(review, digest))
      return { ...next, batch: { ...next.batch, newWork: round > missing && round > 1 ? 1 : 0 }, counted: [] }
    }, current: job => job.number === 13 || !missing, desk: { ...w.desk, lookup } })
    assert.deepEqual(['op-12', 'op-13'].filter(op => w.desk.lookup(op)), missing ? ['op-13'] : ['op-12', 'op-13'], String(missing))
  }
})

test('a rival that a failed reading showed keeps its place', async t => {
  const w = setup(t, { order: [12], offers: ['A'] }), rival = w.take('D', 'rival', { workKey: '90' })
  let round = 0
  const lookup: typeof w.desk.lookup = op => { if (round < 2 && op === 'rival') throw Error('no answer'); return w.desk.lookup(op) }
  const { picked, why } = await w.run({ desk: { ...w.desk, lookup, snapshot() {
    const now = w.desk.snapshot()
    // It ends right after the second reading of the first round, which cannot name its holder.
    if (round === 1 && now.outstanding.length) assert.ok(w.desk.acknowledge(rival) && w.desk.returnEvidence(rival, digest) && w.desk.release(rival, digest))
    return now
  } }, async batch() { round++; const next = await w.host.batch(); return { ...next, batch: { ...next.batch, newWork: 1 }, counted: [] } } })
  assert.deepEqual([picked, why, round], [{}, { 12: 'intake limit' }, 2])
})

test('a place that somebody takes after the batch is gone, but a review takes none', async t => {
  for (const [workKey, picked] of [['90', {}], ['chore', {}], ['review-90', { 12: 'A' }]] as const) for (const rounds of [1, 2]) {
    const w = setup(t, { order: [12], offers: ['A'] })
    w.facts.places = 1
    const result = await w.run({ async batch() {
      const next = await w.host.batch()
      return { ...next, batch: { ...next.batch, newWork: w.desk.lookup('rival') && workKey !== 'review-90' ? 0 : 1 } }
    }, queue: async () => { if (!w.desk.lookup('rival')) w.take('D', 'rival', { workKey }); return w.host.queue() } }, rounds)
    assert.deepEqual(result.picked, picked, workKey)
    assert.deepEqual(Object.keys(w.load()).sort(), 12 in picked ? ['ann', 'dan'] : ['dan'])
  }
  // So does a review that the number leaves out.
  const review = setup(t, { order: [12], offers: ['A'] })
  review.facts.places = 1
  review.take('D', 'review', { workKey: 'review-90' })
  assert.deepEqual((await review.run({ batch: async () => ({ ...await review.host.batch(), counted: [] }) }, 1)).picked, { 12: 'A' })
  // A repair and one ticket fit in one place.
  const fix = setup(t, { order: [12, 13, 14] })
  fix.facts.places = 1
  fix.facts.pulls.add(12)
  fix.facts.repairs.push(12)
  assert.deepEqual(await fix.run({}, 1), { picked: { 12: 'A', 13: 'B' }, problem: undefined, why: { 14: 'intake limit' } })
  // Without any place the repair still goes on, also when a rival comes in between.
  const none = setup(t, { order: [12, 13] })
  none.facts.places = 0
  none.facts.pulls.add(12)
  none.facts.repairs.push(12)
  const { picked, why } = await none.run({ queue: async () => { if (!none.desk.lookup('rival')) none.take('D', 'rival', { workKey: '90' }); return none.host.queue() } }, 1)
  assert.deepEqual([picked, why], [{ 12: 'A' }, { 13: 'intake limit' }])
})

test('a host without own instructions stays without them', async t => {
  const w = setup(t, { order: [12] }), { instructions: _, ...host } = w.host
  const { ready, held } = await prepareAvailable([], host)
  assert.deepEqual([ready, held.map(row => row.reason), w.load()], [[], ['supply instructions'], {}])
})

test('a host can be a class with its own state and methods', async t => {
  const w = setup(t, { order: [12, 13, 14], offers: ['A', 'B', 'C'] }), { host } = w
  w.take('A', 'first', ticket(11))
  class Desks implements AvailableHost {
    #host = host
    #names = new Map(Object.entries(identity))
    calls = new Set<string>()
    get desk() { return this.#host.desk }
    get repoId() { return this.#host.repoId }
    get preflight() { return { pass: 1, history: new Map(), inspect: ({ number }: { number: number }) => number === 12 ? 'declined' as const : 'eligible' as const } }
    now() { this.calls.add('now'); return this.#host.now() }
    worker(name: string) { this.calls.add('worker'); return this.#names.get(name) }
    batch() { this.calls.add('batch'); return this.#host.batch() }
    queue() { this.calls.add('queue'); return this.#host.queue() }
    exclusive<T>(decide: () => Promise<T>) { this.calls.add('exclusive'); return this.#host.exclusive(decide) }
    current(job: Parameters<AvailableHost['current']>[0]) { this.calls.add('current'); return this.#host.current(job) }
    instructions(input: Parameters<NonNullable<AvailableHost['instructions']>>[0]) { this.calls.add('instructions'); return this.#host.instructions!(input) }
    workspace(...job: Parameters<AvailableHost['workspace']>) { this.calls.add('workspace'); return this.#host.workspace(...job) }
    publish(...job: Parameters<AvailableHost['publish']>) { this.calls.add('publish'); return this.#host.publish(...job) }
    verify(...job: Parameters<AvailableHost['verify']>) { this.calls.add('verify'); return this.#host.verify(...job) }
  }
  const desks = new Desks(), { ready, held, problem } = await prepareAvailable([], desks)
  assert.deepEqual([ready.map(row => [row.input.followUp, row.assignment.holder]), problem], [[[13, 'B'], [14, 'C']], undefined])
  assert.deepEqual(held.map(row => row.number), [12])
  assert.deepEqual(w.load(), { ann: ['first'], ben: ['op-13'], cem: ['op-14'] })
  assert.equal(desks.calls.size, 10)
})

test('a broken later reading keeps the report of earlier reservations', async t => {
  const broken = (w: ReturnType<typeof setup>): [string, () => ReturnType<AvailableHost['batch']>][] => [
    ['throws', () => { throw Error('down') }], ['rejects', async () => { throw Error('down') }],
    ['offers', async () => { const next = await w.host.batch(); return { ...next, batch: { ...next.batch, offers: null as never } } }],
    ['jobs', async () => { const next = await w.host.batch(); return { ...next, batch: { ...next.batch, offers: null as never, jobs: null as never } } }],
  ]
  for (const i of [0, 1, 2, 3]) {
    const w = setup(t, { order: [12, 13, 14] }), [name, bad] = broken(w)[i]
    w.take('github-7', 'chore', { scopes: ['src/14'] })
    let rounds = 0
    const { picked, why, problem } = await w.run({ batch: () => ++rounds >= 2 ? bad() : w.host.batch(),
      queue: async () => { if (w.desk.lookup('op-12') && !w.desk.lookup('rival')) w.take('B', 'rival'); return w.host.queue() } })
    assert.deepEqual([picked, why, rounds], [{ 12: 'A' }, { 13: 'refresh snapshot', 14: 'overlapping work' }, 3], name)
    assert.match(problem!, /^check availability: /)
  }
})

test('an old ticket reading alone starts no second round, and the claims that the host already knows stay', async t => {
  const w = setup(t, { order: [11, 12, 13, 14, 15] })
  // The page has 11 and 15. The desk has 11 too.
  w.facts.stale.push(12)
  w.facts.claimed.push('src/14')
  w.facts.claims.push(11, 15)
  w.take('github-7', 'first', ticket(11))
  let rounds = 0
  const { picked, why } = await w.run({ batch: async () => { rounds++; return w.host.batch() } })
  assert.deepEqual([picked, why, rounds], [{ 13: 'A' }, { 11: 'already claimed', 12: 'refresh ticket', 14: 'overlapping work', 15: 'already claimed' }, 1])
})

test('a lost reply of an earlier round keeps its reason, its worker and its place in the intake limit', async t => {
  for (const lost of ['publication', 'reservation']) {
    const w = setup(t, { order: [12, 13, 14] })
    w.facts.places = 2
    // After a lost reservation the desk cannot be read either, until the next round.
    let dark = false, rounds = 0
    const lookup: typeof w.desk.lookup = op => { if (dark) throw Error('unreadable'); return w.desk.lookup(op) }
    const { picked, why } = await w.run({
      batch: async () => { dark = false; rounds++; return w.host.batch() },
      publish: async job => { if (lost === 'publication' && job.number === 12) throw Error('reply lost'); return true },
      queue: async () => { if (lost === 'publication' && w.desk.lookup('op-12') && !w.desk.lookup('rival')) w.take('B', 'rival'); return w.host.queue() },
      desk: { ...w.desk, lookup, reserve(input) {
        const claim = w.desk.reserve(input)
        if (lost === 'reservation' && input.op === 'op-12') { dark = true; throw Error('reply lost') }
        return claim
      } },
    })
    assert.deepEqual([picked, why, rounds], [{ 13: lost === 'publication' ? 'C' : 'B' }, { 12: 'reconcile ' + lost, 14: 'intake limit' }, lost === 'publication' ? 2 : 3])
    assert.ok(single(w.load()))
  }
})

test('if the desk stays unreadable after a lost reservation, its operation stays in the report', async t => {
  const w = setup(t, { order: [12, 13] })
  let dark = false
  const { picked, why, problem } = await w.run({ desk: { ...w.desk,
    snapshot() { if (dark) throw Error('unreadable'); return w.desk.snapshot() },
    reserve(input) { w.desk.reserve(input); dark = true; throw Error('reply lost') } } })
  assert.deepEqual([picked, why[12], problem, w.load()], [{}, 'reconcile reservation', 'check availability: unreadable', { ann: ['op-12'] }])
})

test('the own checks of the host stay, one round is enough without a rival, and files of other work stay held', async t => {
  const w = setup(t, { order: [12, 13, 14] })
  w.take('github-7', 'chore', { scopes: ['src/14'] })
  const { picked, why } = await w.run({ current: job => job.number !== 12 }, 1)
  assert.deepEqual([picked, why], [{ 13: 'B' }, { 12: 'refresh snapshot', 14: 'overlapping work' }])
  const free = setup(t)
  assert.deepEqual((await free.run({}, 1)).picked, { 11: 'A', 12: 'B', 13: 'C' })
})

test('unknown availability prepares nobody', async t => {
  const w = setup(t), unknown = (why: string) => ({ picked: {}, problem: 'check availability: ' + why, why: { 11: 'check availability', 12: 'check availability', 13: 'check availability' } })
  const broken = () => { throw Error('unreadable') }
  assert.deepEqual(await w.run({ desk: { ...w.desk, snapshot: broken } }), unknown('unreadable'))
  assert.deepEqual(await w.run({ worker() { throw Error('unreadable') } }).then(row => row.picked), {})
  // A holder that nobody knows could be any of them. An unknown offer concerns only itself.
  w.take('stranger', 'odd')
  assert.deepEqual(await w.run(), unknown('unknown holder of odd'))
  assert.deepEqual([w.desk.snapshot().outstanding.length, w.effects], [1, []])
  // The way out is a name, or a release at the desk.
  assert.deepEqual((await w.run({ worker: name => name === 'stranger' ? 'left' : identity[name] })).picked, { 11: 'A', 12: 'B', 13: 'C' })
  const other = setup(t, { order: [12], offers: ['A0', 'B'] })
  assert.deepEqual((await other.run()).picked, { 12: 'B' })
  assert.deepEqual((await other.run({ worker(name) { if (name === 'A0') throw Error('no answer'); return identity[name] } })).picked, {})
  const broke = setup(t, { order: [12], offers: ['A0', 'B'] })
  assert.deepEqual((await broke.run({ worker(name) { if (name === 'A0') throw Error('no answer'); return identity[name] } })).picked, { 12: 'B' })
  // The host forgets a worker while its job is prepared.
  const gone = setup(t, { order: [12], offers: ['B'] })
  let known = true
  assert.deepEqual((await gone.run({ worker: name => known ? identity[name] : undefined, instructions(input) { known = false; return gone.host.instructions!(input) } })).picked, {})
  assert.deepEqual(gone.load(), {})
  // It becomes unknown while the plan is prepared.
  for (const once of [false, true]) for (let good = 0; good <= 5; good++) {
    const later = setup(t, { order: [12] })
    let reads = 0
    const { picked } = await later.run({ desk: { ...later.desk, snapshot: () => (once ? ++reads === good + 1 : ++reads > good) ? broken() : later.desk.snapshot() } }, 1)
    assert.deepEqual([picked, later.load()], [{}, {}], String(good))
  }
})

test('an earlier handoff that is no longer live after a later round is held', async t => {
  for (const end of ['lease', 'offer', 'batch', 'permission', 'error', 'delivery', 'release', 'second job', 'desk']) {
    const w = setup(t, { order: [12, 13], offers: ['A', 'A2', 'C'] })
    let round = 0, ended = false
    if (end === 'offer') w.facts.validUntilMs = 400
    if (end === 'batch') w.facts.until = 400
    const { picked, why, problem } = await w.run({ current(job) {
      if (ended && job.number === 12 && end === 'error') throw Error('no answer')
      return !(ended && job.number === 12 && end === 'permission')
    }, batch: async () => {
      if (++round === 2) {
        ended = true
        w.at(end === 'lease' ? 515 : end === 'offer' || end === 'batch' ? 405 : 10)
        w.facts.validUntilMs = w.facts.until = 1000
        if (end === 'delivery') assert.ok(w.desk.acknowledge(w.desk.lookup('op-12')!.assignment))
        if (end === 'second job') w.take('A2', 'rival')
      }
      return w.host.batch()
    }, async verify(job) {
      const claim = w.desk.lookup('op-12')!.assignment
      if (job.number === 13 && end === 'desk') w.take('stranger', 'odd')
      if (job.number === 13 && end === 'release') assert.ok(w.desk.acknowledge(claim) && w.desk.returnEvidence(claim, digest) && w.desk.release(claim, digest))
      return true
    } })
    // If nobody can read who holds what, no handoff of this call goes out, and the host learns why.
    if (end === 'desk') assert.equal(problem, 'check availability: unknown holder of odd')
    assert.deepEqual([picked, why[12], ended], [end === 'desk' ? {} : { 13: 'C' }, 'recheck worker', true], end)
  }
})

test('the last check uses one time and one reading of the desk for all handoffs', async t => {
  for (const slow of ['clock', 'rival']) {
    const go = async (at: number) => {
      const w = setup(t, { order: [12, 13], offers: ['B', 'C'] })
      let calls = 0
      const result = await w.run({ current(job) {
        if (job.number === 13 && ++calls === at) { if (slow === 'clock') w.at(511); else w.take('B', 'rival') }
        return true
      } })
      return { calls, ...result }
    }
    const normal = await go(0)
    assert.deepEqual(normal.picked, { 12: 'B', 13: 'C' })
    // The very last question about 13 takes long. The lease of 12 ends, or its worker gets a second job.
    const { picked, why } = await go(normal.calls)
    assert.deepEqual([picked, why[12]], [slow === 'clock' ? {} : { 13: 'C' }, 'recheck worker'])
  }
})

test('a crash or a lost reply after each effect leaves one job for each worker, also after a restart', async t => {
  let stops = 0
  for (const lost of [false, true]) for (let at = 1; ; at++) {
    const w = setup(t, { order: [12, 13], offers: ['B', 'C'] })
    let calls = 0
    // `lost` drops one reply. A crash ends every later call too.
    const effect = <A extends unknown[], R>(run: (...args: A) => R) => (...args: A): R => {
      if (!lost && calls >= at) throw Error('host is gone')
      const done = run(...args)
      if (++calls === at) throw Error('reply lost')
      return done
    }
    const { reserve } = w.desk
    await w.run({ desk: { ...w.desk, reserve: effect(reserve) }, workspace: effect(w.host.workspace), publish: effect(w.host.publish), verify: effect(w.host.verify) })
    if (calls < at) break
    stops++
    const first = w.load()
    assert.ok(single(first) && Object.keys(first).length, String(at))
    const next = await w.run({ desk: w.reopen() })
    assert.ok(single(w.load()), String(at))
    for (const [worker, ops] of Object.entries(first)) assert.deepEqual(w.load()[worker], ops)
    assert.deepEqual(Object.values(w.load()).flat().sort(), ['op-12', 'op-13'])
    assert.equal(Object.keys(next.picked).length, 2 - Object.keys(first).length)
  }
  assert.equal(stops, 16)
})
