// Real: the Scheduler, the desk, its lock and files. Simulated: the page, pull requests, approvals, packets, workspaces and time.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { pickupQueue, type OrderPage } from '../../donate/queue.ts'
import { createDesk, openDesk, type Location } from '../../work-claims/examples/desk.mts'
import { prepareAvailable } from './available.mts'
import { consume, planTeam, type Batch } from './maintainers.mts'
import { prepareProject, projectHost, type Approved, type ProjectHost, type Published } from './project-queue.mts'
import type { Host as Offer } from '../src/place.ts'
import { prepareTeam, type Host } from './team.mts'

const base = 'a'.repeat(40), hash = 'b'.repeat(64)
type Terms = { files: string[], needs: Record<string, number>, [more: string]: unknown }
type World = { order: number[], more: Partial<OrderPage>, terms: Record<number, Terms>, pulls: { number: number, files: string[] }[], revision: string }
const file = (n: number) => 'components/demo/src/' + n + '.ts'
const world = (...order: number[]): World => ({
  order, more: {}, pulls: [], revision: 'q1', terms: Object.fromEntries(order.map(n => [n, { files: [file(n), file(n + 100)], needs: { 9069: 9445 } }])),
})
const published = ({ order, more, terms, pulls, revision }: World): Published & { page: OrderPage } => structuredClone({ pulls, page: {
  queue: 'aiur/v1', project: 'aiur', mode: 'pickup', base, revision, order: order.map(String), holds: [], dependencies: {}, conflicts: [], claims: [],
  priorities: Object.fromEntries(order.map(n => [n, 1])),
  donations: Object.fromEntries(Object.entries(terms).map(([n, row]) => [n, { title: 'T', outcome: 'O', holds: [], offered: true, ...row }])), ...more,
} })

/** Each member reads `this`, so a copy of the host without its methods cannot work. */
class Lead implements ProjectHost {
  repoId = 'repo'; time = 10; reads = 0; trace: string[] = []; desk: Host['desk']
  state: World; location: Location; worker: (n: number) => string[]
  /** Runs before the numbered reading of the published state. The first reading makes the plan. */
  on: Record<number, () => unknown> = {}
  edit = (_: Approved) => {}
  constructor(location: Location, state: World, worker = (n: number) => ['w' + n]) {
    this.location = location; this.state = state; this.worker = worker
    this.desk = openDesk(location, () => this.time)
  }
  now() { return this.time }
  current(_: Parameters<Host['current']>[0]) { return this.time < 1000 }
  async published() {
    await this.on[++this.reads]?.()
    return published(this.state)
  }
  async approved() {
    const { order } = this.state, numbers = [...order].sort(), { generation } = this.desk.snapshot(), workers = [...new Set(numbers.flatMap(this.worker))]
    const value: Approved = {
      receipts: { 9069: 9445 },
      batch: {
        revision: base, observedMs: 1, validUntilMs: 1000, newWork: workers.length,
        issues: numbers.map(number => ({ number, id: 'id-' + number, updated: 'r1', open: true, clear: true, pull: null })),
        jobs: numbers.map(number => ({ number, id: 'id-' + number, updated: 'r1', original: null, operation: 'code', workers: this.worker(number),
          needs: [9069], scopes: [file(number), file(number + 100)] })),
        offers: workers.map(optionId => ({ gateway: 'local', optionId, budget: optionId, sampleId: 's', slots: 1, observedMs: 1, validUntilMs: 1000,
          capabilities: ['code', 'review'], binding: { service: 'peer', tenantRef: 'team', projectRef: 'aiur', connectionRevision: base } })),
      },
      steps: new Map(numbers.map(n => [n, { op: this.worker(n)[0] + '-' + n + '-' + this.time, expectedGeneration: generation(String(n)), ttlMs: 500,
        branch: 'aiur/' + n, scope: 'One change', stop: 'Stop on drift', check: 'Run it', languages: ['typescript'] }])),
    }
    this.edit(value)
    return value
  }
  async exclusive<T>(decide: () => Promise<T>) {
    const db = new DatabaseSync(this.location.file + '.lock', { timeout: 0 })
    try {
      for (;;) {
        try { db.exec('BEGIN EXCLUSIVE'); break } catch (error) {
          if ((error as { errcode?: number }).errcode !== 5) throw error
          await new Promise(wait => setTimeout(wait, 2))
        }
      }
      return await decide()
    } finally { db.close() }
  }
  instructions(input: unknown) {
    const text = JSON.stringify(input)
    return text + '\n\nPacket · sha256 ' + createHash('sha256').update(text).digest('hex')
  }
  async workspace(job: Parameters<Host['workspace']>[0], _: unknown, branch: string) {
    this.trace.push('workspace ' + job.number)
    return { base: job.head ?? job.base, path: '/fixture/' + job.number, branch, ready: true }
  }
  async publish(job: Parameters<Host['publish']>[0]) { return !!this.trace.push('publish ' + job.number) }
  async verify() { return this.repoId === 'repo' }
  /** Work of somebody else on the same desk. */
  take(workKey: string, scopes: string[], ttlMs = 500) {
    const claim = this.desk.reserve({ repoId: 'repo', workKey, holder: 'other', op: 'other-' + workKey, expectedGeneration: '0', action: 'acquire',
      scopes, ttlMs, base, packetDigest: hash })
    assert(typeof claim === 'object', String(claim))
    return claim
  }
  taken() { return this.desk.snapshot().outstanding.map(row => row.workKey).sort() }
  async run() {
    this.reads = 0
    const { ready, held, problem } = await prepareProject([], this)
    return { ready: ready.map(row => row.input.followUp), why: Object.fromEntries(held.map(row => [row.number, row.reason])), ...(problem && { problem }) }
  }
}

function setup(t: TestContext, state: World, worker?: (n: number) => string[]) {
  const home = mkdtempSync(join(tmpdir(), 'project-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return new Lead(createDesk(join(home, 'desk.sqlite'), 'repo'), state, worker)
}

test('unchanged terms go on, whatever the order of files or the page revision', async t => {
  const lead = setup(t, world(12, 11))
  lead.on[2] = () => {
    lead.state.revision = 'q2'
    for (const row of Object.values(lead.state.terms)) row.files.reverse()
  }
  lead.edit = ({ batch }) => { batch.jobs.reverse(); batch.issues.reverse(); batch.offers.reverse() }
  assert.deepEqual(await lead.run(), { ready: [12, 11], why: {} })
  assert.deepEqual(lead.desk.snapshot().outstanding.map(row => row.scopes), [12, 11].map(n => [file(n), file(n + 100)].sort()))
  assert.equal(lead.reads, 3)
})

const changes: [string, (row: Terms) => void, string][] = [
  ['another file', row => { row.files[0] = file(50) }, 'check published files'],
  ['one file more', row => { row.files.push(file(50)) }, 'check published files'],
  ['one file less', row => { row.files.pop() }, 'check published files'],
  ['no files', row => { Reflect.deleteProperty(row, 'files') }, 'check published files'],
  ['another proof of the same prerequisite', row => { row.needs = { 9069: 9999 } }, 'check prerequisite receipts'],
  ['another prerequisite', row => { row.needs = { 9070: 9445 } }, 'check prerequisite receipts'],
  ['one prerequisite more', row => { row.needs[9070] = 9446 }, 'check prerequisite receipts'],
  ['no prerequisites', row => { Reflect.deleteProperty(row, 'needs') }, 'check prerequisite receipts'],
]
for (const [name, change, reason] of changes) test(name + ' between the plan and the reservation stops only that ticket', async t => {
  const lead = setup(t, world(11, 12))
  lead.on[2] = () => change(lead.state.terms[11])
  assert.deepEqual(await lead.run(), { ready: [12], why: { 11: 'refresh snapshot' } })
  assert.deepEqual([lead.taken(), lead.trace], [['12'], ['workspace 12', 'publish 12']])
  // The next pass names the difference. Only the lead can approve the new terms.
  lead.on = {}
  assert.equal((await lead.run()).why[11], reason)
  assert.deepEqual(lead.taken(), ['12'])
})

test('a ticket that disappears, or a page that cannot be read, reserves nothing for that decision', async t => {
  const gone = setup(t, world(11, 12))
  gone.on[2] = () => { gone.state.order = [12]; delete gone.state.terms[11] }
  assert.deepEqual(await gone.run(), { ready: [12], why: { 11: 'refresh queue' } })
  const lost = setup(t, world(11, 12))
  lost.on[2] = () => { throw Error('no answer') }
  assert.deepEqual(await lost.run(), { ready: [12], why: { 11: 'refresh queue' } })
  lost.on = { 1: lost.on[2] }
  assert.deepEqual(await lost.run(), { ready: [], why: {}, problem: 'refresh project facts: no answer' })
  assert.deepEqual([gone.taken(), lost.taken()], [['12'], ['12']])
})

test('control: prepareTeam alone reserves the old files when the host supplies only the new page', async t => {
  const lead = setup(t, world(11)), { batch, steps } = await projectHost([], lead).batch()
  lead.state.terms[11].files = [file(50)]
  const host: Host = Object.assign(Object.create(lead), { queue: async () => published(lead.state).page })
  assert.deepEqual((await prepareTeam(batch, [], steps, host)).ready.map(row => row.assignment.scopes), [[file(11), file(111)]])
})

test('work that nobody announced holds its pair, its files or both, also after it expired', async t => {
  for (const late of [false, true]) {
    const lead = setup(t, world(11, 12, 13, 14))
    lead.state.more.conflicts = [['11', '12']]
    lead.take('11', ['elsewhere/a.ts'], late ? 5 : 500)
    lead.take('cleanup', [file(113)], late ? 5 : 500)
    if (late) lead.time = 20
    assert.deepEqual(await lead.run(), { ready: [14], why: { 11: 'already claimed', 12: 'must follow #11', 13: 'overlapping work' } })
  }
  // A key that only looks like a ticket holds its files and does not spoil the page.
  const lead = setup(t, world(11, 12))
  lead.take('9'.repeat(20), [file(11)])
  assert.deepEqual(await lead.run(), { ready: [12], why: { 11: 'overlapping work' } })
})

test('the same work that starts after the plan stops only what it touches', async t => {
  const lead = setup(t, world(11, 12, 13, 14), n => n === 11 ? [] : ['w' + n])
  lead.state.more.conflicts = [['11', '12']]
  // The plan already has its look at the desk when this starts.
  lead.on[1] = () => { lead.take('11', ['elsewhere/a.ts']); lead.take('cleanup', [file(113)]) }
  const { ready, why } = await lead.run()
  assert.deepEqual(ready, [14])
  assert.deepEqual(why, { 11: 'must follow #12', 12: 'refresh queue', 13: 'refresh snapshot' })
})

test('the files of an open pull request hold other work, with or without a ticket', async t => {
  const pulls = [{ number: 7, files: [file(11), 'README.md', 'odd\\name'] }]
  const before = setup(t, { ...world(11, 12), pulls })
  assert.deepEqual(await before.run(), { ready: [12], why: { 11: 'overlapping work' } })
  const after = setup(t, world(11, 12))
  after.on[2] = () => { after.state.pulls = pulls }
  assert.deepEqual(await after.run(), { ready: [12], why: { 11: 'refresh snapshot' } })
  for (const wrong of [undefined, [{ number: 7 }], [{ number: 7, files: [] }], [{ number: 7, files: [file(12), null] }], [{ number: 7, files: [''] }]]) {
    const broken = setup(t, { ...world(11), pulls: wrong as World['pulls'] })
    assert.equal((await broken.run()).problem, 'refresh project facts: incomplete pull requests')
  }
})

test('a repair goes on in its own pull request, and the files beyond its ticket hold others', async t => {
  const lead = setup(t, { ...world(11, 12, 13), pulls: [{ number: 7, files: [file(11), file(111), file(12)] }] }), head = 'd'.repeat(40)
  lead.take('11', [file(11), file(111)])
  lead.edit = ({ batch }) => {
    Object.assign(batch.jobs[0], { operation: 'repair', pull: 7, head })
    batch.issues[0].pull = { number: 7, head, action: 'repair', writer: 'w11' }
  }
  const { batch } = await projectHost([], lead).batch()
  assert.deepEqual(batch.claimed, [file(12)])
  const { ready, why } = await lead.run()
  // The desk still has the first claim of this writer, so the repair reaches the desk and stops only there.
  assert.deepEqual([ready, why], [[13], { 11: 'lost', 12: 'overlapping work' }])
})

test('an open pull request that the lead knows but the list lacks stops the pass, because its files are unknown', async t => {
  const pulls = [{ number: 7, files: [file(11), file(12)] }], head = 'd'.repeat(40), lead = setup(t, world(11, 12, 13))
  lead.edit = ({ batch }) => { batch.issues[0].pull = { number: 7, head, action: null, writer: 'w11' } }
  assert.deepEqual(await lead.run(), { ready: [], why: {}, problem: 'refresh project facts: incomplete pull requests' })
  lead.state.pulls = pulls
  lead.on[2] = () => { lead.state.pulls = [] }
  assert.deepEqual((await lead.run()).ready, [])
  lead.on = {}
  lead.state.pulls = pulls
  assert.deepEqual(await lead.run(), { ready: [13], why: { 11: 'check existing PR', 12: 'overlapping work' } })
})

test('work handed back during the reading still counts as a claim in it', async t => {
  const lead = setup(t, world(11, 12)), claim = lead.take('11', [file(11)])
  // This reading took the pull requests just before the other writer opened one and handed back.
  lead.published = async () => {
    const before = published(lead.state)
    assert(lead.desk.acknowledge(claim) && lead.desk.returnEvidence(claim, hash) && lead.desk.release(claim, hash))
    return before
  }
  const { batch } = await projectHost([], lead).batch()
  assert.deepEqual(batch.queue!.claims, [{ issue: 11, files: [file(11)] }])
})

test('an earlier ticket that became free comes first, also when this job did not change', async t => {
  const lead = setup(t, { ...world(11, 12), pulls: [{ number: 7, files: [file(11)] }] }, () => ['one'])
  lead.on[2] = () => { lead.state.pulls = [] }
  assert.deepEqual(await lead.run(), { ready: [], why: { 11: 'overlapping work', 12: 'refresh snapshot' } })
  lead.on = {}
  assert.deepEqual((await lead.run()).ready, [11])
  // It needs another worker here, so this job does not wait for it.
  const other = setup(t, { ...world(11, 12), pulls: [{ number: 7, files: [file(11)] }] })
  other.on[2] = () => { other.state.pulls = [] }
  assert.deepEqual(await other.run(), { ready: [12], why: { 11: 'overlapping work' } })
})

/** Both ways to use this host. The second one keeps busy workers out and chooses again after a change. */
const entries: [string, (lead: Lead) => Promise<unknown>][] = [
  ['prepareProject', lead => prepareProject([], lead)],
  ['prepareAvailable', lead => {
    const project = projectHost([], lead)
    return prepareAvailable([], { ...project, worker: name => name,
      batch: async () => ({ ...await project.batch(), counted: lead.desk.snapshot().outstanding.map(row => row.op) }) })
  }],
]
/** The whole desk, opened again: each ticket with its worker. */
function assigned({ location, time }: Lead) {
  const desk = openDesk(location, () => time)
  return desk.snapshot().outstanding.map(row => row.workKey + '/' + desk.lookup(row.op)!.assignment.holder).sort()
}
const busy = { pulls: [{ number: 7, files: [file(11)] }] }
/** Only A can do 11. Both can do the others. An unrelated pull request holds a file of 11. */
const shared = (t: TestContext, state: World = { ...world(11, 12, 13), ...busy }) => setup(t, state, n => n === 11 ? ['A'] : ['A', 'B'])

test('a worker that moves to an earlier ticket leaves its own ticket to the next worker', async t => {
  const wrong = world(11, 12, 13)
  wrong.terms[11].files = [file(50)]
  const changes: [string, World, (state: World) => void][] = [
    ['the pull request is gone', { ...world(11, 12, 13), ...busy }, state => { state.pulls = [] }],
    ['the published files are right again', wrong, state => { state.terms[11].files = [file(11), file(111)] }],
    ['the ticket ranks first now', world(12, 13, 11), state => { state.order = [11, 12, 13] }],
  ]
  for (const [entry, run] of entries) for (const [name, state, change] of changes) {
    const control = shared(t, structuredClone(state)), lead = shared(t, structuredClone(state))
    await run(control)
    assert.deepEqual(assigned(control), ['12/A', '13/B'], name)
    lead.on[2] = () => change(lead.state)
    await run(lead)
    // One pass alone reserves nothing here. The next one starts from an empty desk.
    if (entry === 'prepareProject') {
      assert.deepEqual(assigned(lead), [], name)
      lead.on = {}
      await run(lead)
    }
    const clean = planTeam((await projectHost([], shared(t, lead.state)).batch()).batch, [], 10).choices.map(job => job.number + '/' + job.worker)
    assert.deepEqual([assigned(lead), clean], [['11/A', '12/B'], ['11/A', '12/B']], entry + ', ' + name)
  }
})

test('an earlier ticket moves nobody if its worker is taken, if it is still not ready or if the caller passes over it', async t => {
  for (const [entry, run] of entries) {
    // A has 12 already when 11 becomes free.
    const late = shared(t)
    late.on[3] = () => { late.state.pulls = [] }
    await run(late)
    assert.deepEqual(assigned(late), ['12/A', '13/B'], entry)
    const stale = shared(t)
    stale.on[2] = () => { stale.state.pulls = []; stale.state.terms[11].needs = { 9069: 9999 } }
    await run(stale)
    assert.deepEqual(assigned(stale), ['12/A', '13/B'], entry)
    const alone = setup(t, { ...world(11, 12, 13), ...busy }, () => ['A'])
    alone.on[2] = () => { alone.state.pulls = [] }
    await run(alone)
    assert.deepEqual(assigned(alone), entry === 'prepareProject' ? [] : ['11/A'])
    // The lead refuses A for 11. Then A gets another ticket, and B keeps its own.
    const refused = shared(t, world(11, 12, 13))
    refused.current = job => job.number !== 11
    await run(refused)
    assert.deepEqual(assigned(refused), entry === 'prepareProject' ? ['12/B'] : ['12/B', '13/A'])
  }
  const lead = shared(t, world(11, 12, 13)), project = projectHost([], lead), { batch, steps } = await project.batch()
  await prepareTeam({ ...batch, jobs: batch.jobs.map(job => job.number === 11 ? { ...job, workers: [] } : job) }, [], steps, project)
  assert.deepEqual(assigned(lead), ['12/A', '13/B'])
})

test('the recheck repeats the caller’s own plan: its workers, its latest choice and its latest pass', async t => {
  const lead = shared(t, world(12)), project = projectHost([], lead), first = await project.batch()
  const only = (batch: Batch, ...names: string[]) => ({ ...batch, offers: batch.offers.filter(row => names.includes(row.optionId)) })
  lead.current = () => false
  await prepareTeam(first.batch, [], first.steps, project)
  // The same pass again. Now the caller gives 12 to B alone.
  lead.current = () => true
  const jobs = first.batch.jobs.map(job => ({ ...job, workers: ['B'] }))
  await prepareTeam({ ...first.batch, jobs }, [], first.steps, project)
  assert.deepEqual(assigned(lead), ['12/B'])

  const both = shared(t, world(12, 13)), host = projectHost([], both), plan = await host.batch()
  await prepareTeam({ ...plan.batch, jobs: plan.batch.jobs.map(job => job.number === 12 ? { ...job, workers: ['B'] } : job) }, [], plan.steps, host)
  assert.deepEqual(assigned(both), ['12/B', '13/A'])

  const later = shared(t, world(11, 12)), again = projectHost([], later), before = await again.batch()
  later.current = () => false
  await prepareTeam(before.batch, [], before.steps, again)
  // A has no part in the next pass, so its refused choice no longer counts.
  later.current = () => true
  later.state.pulls = busy.pulls
  const { batch, steps } = await again.batch()
  await prepareTeam(only(batch, 'B'), [], steps, again)
  assert.deepEqual(assigned(later), ['12/B'])
})

test('a job that takes the last new work stops a later one, also after an earlier reservation', async t => {
  const head = 'd'.repeat(40), workers: Record<number, string[]> = { 10: ['C'], 11: ['A'], 12: ['A'], 13: ['B'] }
  const lead = setup(t, { ...world(10, 11, 12, 13), pulls: [{ number: 7, files: [file(11), file(111)] }] }, n => workers[n])
  lead.edit = ({ batch }) => {
    batch.newWork = 2
    Object.assign(batch.jobs[1], { operation: 'repair', pull: 7, head })
    batch.issues[1].pull = { number: 7, head, action: 'repair', writer: 'A' }
  }
  // The repair comes first and stops. Its worker is free for 12, so after 10 there is no new work left for 13.
  lead.on[2] = () => { lead.state.terms[11].files = [file(50)] }
  await lead.run()
  assert.deepEqual(assigned(lead), ['10/C'])
})

test('workers that share a budget or a limit get the whole plan, and never more than is left', async t => {
  const workers: Record<number, string[]> = { 11: ['C'], 12: ['A', 'B'], 13: ['B'] }
  const budget = (slots: number) => ({ budget: 'both', slots }), limit = (remaining: number) => ({ limits: [{ id: 'both', sampleId: 's', remaining }] })
  // The budget of one worker can be a limit of another one. In the last row all three use it.
  const shares: [number, (left: number) => Record<string, object>][] = [
    [2, left => ({ B: budget(left), C: budget(left) })], [2, left => ({ B: budget(left), C: limit(left) })],
    [3, left => ({ A: { slots: 9, ...limit(left) }, B: budget(left), C: limit(left) })],
  ]
  for (const [entry, run] of entries) for (const [enough, share] of shares) for (const [left, expected] of [[enough, ['11/C', '12/A', '13/B']], [enough - 1, ['11/C', '12/A']]] as const) {
    const lead = setup(t, world(11, 12, 13), n => workers[n])
    lead.edit = ({ batch }) => { for (const row of batch.offers) Object.assign(row, share(left)[row.optionId]) }
    await run(lead)
    assert.deepEqual(assigned(lead), expected, entry + JSON.stringify(share(left)))
  }
})

test('one use lowers each shared budget and limit once, and unknown stays apart from zero', () => {
  const offer = (optionId: string, budget: string, slots: number | null, limits?: Record<string, number | null>): Offer => ({ gateway: 'local', optionId, budget, sampleId: 's', slots,
    observedMs: 1, validUntilMs: 1000, capabilities: ['code'], binding: { service: 'peer', tenantRef: 'team', projectRef: 'aiur', connectionRevision: base },
    ...(limits && { limits: Object.entries(limits).map(([id, remaining]) => ({ id, sampleId: 's', remaining })) }) })
  const left = (offers: Offer[]) => offers.map(({ optionId, slots, limits }) => [optionId, slots, limits && Object.fromEntries(limits.map(({ id, remaining }) => [id, remaining]))])
  for (const [before, after] of [[2, 1], [1, 0], [0, 0], [null, null]] as const) {
    // The budget of C is also its limit. B has it as budget and limit, A only as limit, and D does not have it.
    const offers = [offer('A', 'a', 3, { both: before, own: 5 }), offer('B', 'both', before, { both: before }), offer('C', 'both', before, { both: before, c: null }), offer('D', 'd', 4)]
    const expected = [['A', 3, { both: after, own: 5 }], ['B', after, { both: after }], ['D', 4, undefined]], saved = structuredClone(offers)
    // The recheck names only the worker. The plan names the debits that `place` returned.
    assert.deepEqual(left(consume(offers, 'C')), expected)
    assert.deepEqual(consume(offers, 'C', ['both', 'c']), consume(offers, 'C'))
    assert.deepEqual(offers, saved)
  }
})

test('the recheck uses up places as the plan does: aliases once, unknown never, and not for a skipped or failed job', async t => {
  const workers: Record<number, string[]> = { 11: ['C'], 12: ['A', 'B'], 13: ['B'] }
  const places = (left: number | null, limited = left) => ({ budget: 'both', slots: left, limits: [{ id: 'both', sampleId: 's', remaining: limited }] })
  const start = (share: Record<string, object>) => {
    const lead = setup(t, world(11, 12, 13), n => workers[n])
    lead.edit = ({ batch }) => { for (const row of batch.offers) Object.assign(row, share[row.optionId]) }
    return lead
  }
  const all = ['11/C', '12/A', '13/B'], without = (batch: Batch) => ({ ...batch, jobs: batch.jobs.map(job => job.number === 11 ? { ...job, workers: [] } : job) })
  for (const [entry, run] of entries) {
    // The budget of B and C is their limit too, so each of them uses one place and not two.
    for (const [share, expected] of [[places(2), all], [places(1), all.slice(0, 2)], [places(null), ['12/A']]] as const) {
      const lead = start({ B: share, C: share })
      await run(lead)
      assert.deepEqual(assigned(lead), expected, entry + JSON.stringify(share))
    }
    // The desk refuses 11, so its place stays with C for this pass.
    const failed = start({ B: places(2), C: places(2) }), { desk } = failed
    failed.desk = { ...desk, reserve: task => task.workKey === '11' ? 'stale' : desk.reserve(task) } as typeof desk
    await run(failed)
    assert.deepEqual(assigned(failed), all.slice(1), entry)
  }
  // The caller passes over 11, so the one place is there for B.
  const skipped = start({ B: places(1), C: places(1) }), project = projectHost([], skipped), { batch, steps } = await project.batch()
  await prepareTeam(without(batch), [], steps, project)
  assert.deepEqual(assigned(skipped), all.slice(1))
  // One place first. A later offer has the next one, and the use of the first pass does not count again.
  const later = start({ B: places(1), C: places(1) }), again = projectHost([], later), first = await again.batch()
  await prepareTeam(first.batch, [], first.steps, again)
  assert.deepEqual(assigned(later), all.slice(0, 2))
  const next = await again.batch(), offers = next.batch.offers.filter(row => row.optionId === 'B')
  await prepareTeam({ ...next.batch, offers }, [], next.steps, again)
  assert.deepEqual(assigned(later), all)
})

test('the lead’s own live check still counts, and an approved ticket outside the page waits', async t => {
  const lead = setup(t, world(11, 12))
  lead.current = job => job.number !== 11
  lead.edit = ({ batch }) => {
    batch.jobs.push({ ...batch.jobs[0], number: 13, id: 'id-13' })
    batch.issues.push({ ...batch.issues[0], number: 13, id: 'id-13' })
  }
  assert.deepEqual(await lead.run(), { ready: [12], why: { 11: 'refresh snapshot', 13: 'not in the queue' } })
})

test('an approval that changes together with the page needs a new pass', async t => {
  for (const change of [
    ({ batch }: Approved, terms: Terms) => { batch.jobs[0].scopes = terms.files = [file(50)] },
    (approval: Approved, terms: Terms) => { approval.receipts = terms.needs = { 9069: 9999 } },
  ]) {
    const lead = setup(t, world(11)), approval = await lead.approved()
    lead.approved = async () => approval
    // The packet is written after the plan and before the decision starts.
    const { instructions } = lead
    lead.instructions = input => { change(approval, lead.state.terms[11]); return instructions(input) }
    assert.deepEqual(await lead.run(), { ready: [], why: { 11: 'refresh snapshot' } })
    lead.instructions = instructions
    assert.deepEqual((await lead.run()).ready, [11])
    assert.deepEqual(lead.desk.snapshot().outstanding[0].scopes, approval.batch.jobs[0].scopes.toSorted())
  }
})

test('an older pass cannot reserve the files of its old approval after a newer one', async t => {
  const lead = setup(t, world(11, 12)), project = projectHost([], lead), older = await project.batch()
  lead.state.terms[11].files = [file(50)]
  lead.edit = ({ batch }) => { batch.jobs[0].scopes = [file(50)] }
  const newer = await project.batch(), { ready, held } = await prepareTeam(older.batch, [], older.steps, project)
  assert.deepEqual([ready.map(row => row.input.followUp), held.map(row => [row.number, row.reason])], [[12], [[11, 'refresh snapshot']]])
  assert.deepEqual((await prepareTeam(newer.batch, [], newer.steps, project)).ready.map(row => row.assignment.scopes), [[file(50)]])
})

test('a caller around this host can pass over a worker and a ticket, and both stay usable', async t => {
  const lead = setup(t, world(11, 12), () => ['one', 'two']), project = projectHost([], lead), { batch, steps } = await project.batch()
  const offers = batch.offers.filter(row => row.optionId === 'two')
  const jobs = batch.jobs.map(job => ({ ...job, workers: job.number === 11 ? [] : ['two'] }))
  const result = await prepareTeam({ ...batch, offers, jobs }, [], steps, { ...project, queue: async () => await project.queue() })
  assert.deepEqual(result.ready.map(row => [row.input.followUp, row.assignment.holder]), [[12, 'two']])
})

test('a change after the reservation does not undo it', async t => {
  const lead = setup(t, world(11, 12)), { publish } = lead
  lead.publish = job => { lead.state.terms[job.number].files = [file(50)]; return publish.call(lead, job) }
  assert.deepEqual((await lead.run()).ready, [11, 12])
})

test('of two leads at the same time one gets the ticket, and one side of a pair starts', async t => {
  for (const pair of [false, true]) {
    const state = world(...pair ? [11, 12] : [11]), one = setup(t, state, n => n === 11 ? ['one'] : []), two = new Lead(one.location, state, n => n === (pair ? 12 : 11) ? ['two'] : [])
    if (pair) state.more.conflicts = [['11', '12']]
    for (const lead of [one, two]) lead.on[2] = () => new Promise(wait => setTimeout(wait, 30))
    const [a, b] = await Promise.all([one.run(), two.run()])
    assert.equal(a.ready.length + b.ready.length, 1, JSON.stringify([pair, a, b]))
    assert.equal(one.taken().length, 1)
  }
})

test('equal eligibility gives the same ticket as the contributor reader, and a project file needs only its approval', async t => {
  const lead = setup(t, world(11)), donor = () => pickupQueue(published(lead.state).page).find(11)!
  const { batch } = await projectHost([], lead).batch()
  assert.deepEqual([donor().waits, donor().task?.files, donor().task?.proofs], [[], batch.jobs[0].scopes, lead.state.terms[11].needs])
  // Like #10567: a maintainer's file. The contributor rule refuses it. Words such as ownerAction approve nothing here.
  const files = ['scripts/packages/cases/setup.test.mjs']
  lead.state.terms[11] = { files, needs: { 9069: 9445 }, ownerAction: 'Maintainer test file only.' }
  assert.deepEqual(donor().waits, ['A file needs the owner'])
  assert.deepEqual(await lead.run(), { ready: [], why: { 11: 'check published files' } })
  lead.edit = ({ batch }) => { batch.jobs[0].scopes = files }
  assert.deepEqual((await lead.run()).ready, [11])
})

test('only a receipt that the lead verified counts as delivered', async t => {
  const lead = setup(t, world(11, 12))
  lead.state.terms[11].needs = { 9069: 9445, 9070: 9446 }
  lead.edit = ({ batch }) => { batch.jobs[0].needs = [9069, 9070] }
  assert.deepEqual(await lead.run(), { ready: [12], why: { 11: 'check prerequisite receipts' } })
  lead.edit = value => { value.batch.jobs[0].needs = [9069, 9070]; value.receipts = { 9069: 9445, 9070: 9446 } }
  assert.deepEqual((await lead.run()).ready, [11])
})
