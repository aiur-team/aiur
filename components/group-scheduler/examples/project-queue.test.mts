// Real: the Scheduler, the desk, its lock and files. Simulated: the page, pull requests, approvals, packets, workspaces and time.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
// @ts-expect-error Plain JavaScript without types.
import { nextOffer, policy } from '../../donate/plan.mjs'
import { pickupQueue, type OrderPage } from '../../donate/queue.ts'
import { createDesk, openDesk, type Location } from '../../work-claims/examples/desk.mts'
import { prepareAvailable } from './available.mts'
import { continueWork, workDigest, type Continuation } from './continuation.mts'
import { consume, planTeam, type Batch } from './maintainers.mts'
import { prepareProject, projectHost, recheckProject, type Approved, type Kept, type ProjectHost, type Published, type RecheckHost } from './project-queue.mts'
import type { Host as Offer } from '../src/place.ts'
import { prepareTeam, type Host } from './team.mts'

const base = 'a'.repeat(40), hash = 'b'.repeat(64)
type Terms = { files: string[], needs: Record<string, number>, [more: string]: unknown }
type World = { order: number[], more: Partial<OrderPage>, terms: Record<number, Terms>, pulls: { number: number, files: string[], tickets?: number[] }[], revision: string }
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
  after.on[2] = () => { after.state.pulls = pulls.map(pr => ({ ...pr, tickets: [] })) }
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

/** What the contributor path offers next for the same page, desk and pull requests. GitHub's answers are simulated. */
async function donorNext(lead: Lead) {
  const { page, pulls } = published(lead.state), number = /^issues\/(\d+)$/
  const claims = lead.desk.snapshot().outstanding.map((row, i) => ({ issue: Number(row.workKey), op: String(i + 1).repeat(64), generation: '1', expiresAtMs: 9e12, files: row.scopes, packetDigest: hash }))
  const offer = await nextOffer({ id: 57 }, (path: string) => {
    if (path.startsWith('pulls?')) return pulls.map(pr => ({ number: pr.number, title: 'X', body: pr.tickets?.map(n => 'Refs #' + n).join('\n'), head: { ref: 'other', sha: base } }))
    if (path.startsWith('pulls/7/files')) return pulls[0].files.map(filename => ({ filename }))
    if (path === 'pulls/7') return { head: { sha: base } }
    if (path.endsWith('blocked_by?per_page=100')) return []
    if (path === 'pulls/9445') return { merged: true, base: { ref: 'v1' } }
    if (path === 'issues/9069') return { state: 'closed', state_reason: 'completed' }
    return { number: Number(number.exec(path)![1]), title: 'T', state: 'open', locked: false, comments: 0, assignees: [], labels: [{ name: 'donate:open' }, { name: 'priority:1' }] }
  }, policy, { ...page, claims })
  return offer?.task.issue
}
type Pull = World['pulls'][number]
/** Two pull requests that keep 902 from a second worker: one of its partner, and one of 902 itself that changes another file. */
const links: [string, Partial<OrderPage>, Pull][] = [
  ['the partner of 902', { conflicts: [['902', '905']] }, { number: 7, files: [file(905)], tickets: [905] }],
  ['902 itself, with another file', {}, { number: 7, files: ['elsewhere/a.ts'], tickets: [902] }],
]
/** A and B can do every ticket. `link` is what the lead's next approval knows about pull request 7. */
function pair(t: TestContext, more: Partial<OrderPage> = {}, link: () => number[] = () => []) {
  const lead = setup(t, { ...world(901, 902, 903, 904, 905), more }, () => ['A', 'B'])
  lead.edit = ({ batch }) => {
    for (const row of batch.issues) if (link().includes(row.number)) row.pull = { number: 7, head: base, action: null, writer: 'other' }
    // prepareProject leaves it to the lead to offer nobody who is at work.
    const busy = lead.desk.snapshot().outstanding.map(row => lead.desk.lookup(row.op)!.assignment.holder)
    batch.offers = batch.offers.filter(row => !busy.includes(row.optionId))
  }
  return lead
}

for (const [name, more, pull] of links) test('a pull request of ' + name + ' that opens or loses its tickets after the first reservation leaves 903 to the second worker, as for a contributor', async t => {
  // Without `tickets` in the list only the next approval knows the link.
  for (const told of [true, false]) for (const [entry, run] of entries) for (const start of ['open', 'new', [], pull.tickets!]) {
    const silent = { number: pull.number, files: pull.files }, listed = told ? pull : silent, label = JSON.stringify([entry, told, start]), early = start === 'open'
    const lead = pair(t, more, () => told || !lead.state.pulls.length || lead.state.pulls[0].tickets ? [] : pull.tickets!)
    const open = () => { lead.state.pulls = [listed] }
    if (early) open()
    // The third reading belongs to the second reservation. 901 is at the desk by then. A lost list is back, or approved, in the next pass.
    else lead.on = { 3: () => { assert.deepEqual(lead.taken(), ['901']); lead.state.pulls = [typeof start === 'string' ? listed : silent] }, 4: open }
    if (typeof start !== 'string') lead.state.pulls = [{ ...silent, tickets: start }]
    if (entry === 'prepareProject' && !early) {
      const { ready, why } = await lead.run()
      assert.deepEqual([ready, why[start === pull.tickets ? 903 : 902], assigned(lead)], [[901], 'refresh snapshot', ['901/A']], label)
      lead.on = {}
      open()
      // The same facts for a contributor, who sees the claim of A.
      const facts = { ...lead, state: { ...lead.state, pulls: [pull] } } as Lead
      assert.equal(await donorNext(facts), 903, label)
    }
    await run(lead)
    assert.deepEqual(assigned(lead), ['901/A', '903/B'], label)
  }
})

test('a pull request that is linked later, without a new commit, counts from that moment', async t => {
  const lead = pair(t, links[0][1])
  lead.state.pulls = [{ ...links[0][2], tickets: [] }]
  lead.on[3] = () => { lead.state.pulls[0].tickets = [905] }
  // The order changes too. 902 is first now, and it still waits.
  lead.on[2] = () => { lead.state.order = [901, 902, 904, 903, 905] }
  await entries[1][1](lead)
  assert.deepEqual(assigned(lead), ['901/A', '904/B'])
  // The list alone cannot take back what the lead approved.
  const kept = pair(t, links[0][1], () => [905])
  kept.state.pulls = [{ ...links[0][2], tickets: [] }]
  await entries[1][1](kept)
  assert.deepEqual(assigned(kept), ['901/A', '903/B'])
})

test('an unrelated pull request that opens, stays, loses its tickets or lands costs at most one pass', async t => {
  // What the list says at the plan, at the choice of 901 and at the choice of 902: no such pull request, one without a word about its tickets, or these.
  const other = (tickets?: number[], number = 8): Pull[] => [{ number, files: ['elsewhere/' + number + '.ts'], ...tickets && { tickets } }]
  const gone: Pull[] = [], none = other(), known = [[], [9069], [777], [904]].map(tickets => other(tickets))
  const show = (seen: Pull[][], beside = gone, lead = pair(t)) => (seen.forEach((pulls, at) => { lead.on[at + 1] = () => { lead.state.pulls = [...pulls, ...beside] } }), lead)
  // Only a new one without a word about its tickets, or one that loses them, stops the second reservation, and only once.
  const stops = [[gone, gone, none], ...known.flatMap(row => [[row, row, none], [gone, row, none], [none, row, none], [row, gone, none]])]
  const goes = [[none, none, none], [none, none, gone], [none, gone, none], ...known.flatMap(row => [[gone, gone, row], [row, row, row], [row, row, gone], [gone, row, row], [none, none, row]])]
  // A second one that stays as it is changes nothing. `passes` is what each pass asks of the desk.
  for (const beside of [gone, other(undefined, 9), other([], 9)]) for (const [entry, run] of entries) for (const seen of [...stops, ...goes]) {
    const label = JSON.stringify([entry, seen, beside]), stopped = stops.includes(seen), lead = show(seen, beside), { desk, edit } = lead, passes: string[][] = []
    lead.edit = value => { passes.push([]); edit(value) }
    lead.desk = { ...desk, reserve: task => { passes.at(-1)!.push(task.workKey); return desk.reserve(task) } }
    const result = entry === 'prepareProject' && await lead.run()
    if (result) assert.deepEqual([result.ready, result.why[902]], stopped ? [[901], 'refresh snapshot'] : [[901, 902], undefined], label)
    if (stopped || !result) await run(lead)
    assert.deepEqual([passes.filter(asked => asked.length), assigned(lead)], [stopped ? [['901'], ['902']] : [['901', '902']], ['901/A', '902/B']], label)
  }
  // Tickets that are back before the next choice stop nothing more. A later pass of the same host goes by its own lists, not by those before.
  assert.deepEqual((await show([other([]), none, other([])]).run()).ready, [902])
  const project = projectHost([], show([none, other([]), none])), { batch, steps } = await project.batch().then(() => project.batch())
  assert.deepEqual((await prepareTeam(batch, [], steps, project)).ready, [])
})

test('a lost reservation reply and a new pull request keep the first claim and make no second one', async t => {
  for (const [entry, run] of entries) {
    const lead = pair(t, links[0][1]), { desk } = lead
    let lost = false
    lead.desk = { ...desk, reserve(task) { const claim = desk.reserve(task); if (lost) return claim; lost = true; throw Error('no answer') } }
    lead.on[3] = () => { lead.state.pulls = [links[0][2]] }
    await run(lead)
    lead.on = {}
    for (let n = 0; n < 2; n++) await run(lead)
    assert.deepEqual([assigned(lead), lead.trace], [['901/A', '903/B'], ['workspace 903', 'publish 903']], entry)
  }
})

test('a linked ticket without a record of the lead holds its partner, and a link that cannot be read stops the pass', async t => {
  const lead = pair(t, links[0][1]), { edit } = lead
  lead.state.pulls = [links[0][2]]
  lead.edit = value => { edit(value); for (const key of ['jobs', 'issues'] as const) value.batch[key].splice(3) }
  // It can name more than one of them.
  lead.state.pulls[0].tickets = [904, 905]
  assert.deepEqual(await lead.run(), { ready: [901, 903], why: { 902: 'must follow #905', 904: 'missing job' } })
  for (const tickets of [null, 905, ['905'], [0], [1.5]]) {
    const broken = pair(t)
    broken.state.pulls = [{ ...links[0][2], tickets: tickets as number[] }]
    assert.deepEqual(await broken.run(), { ready: [], why: {}, problem: 'refresh project facts: incomplete pull requests' })
    broken.state.pulls[0].tickets = []
    broken.on[2] = () => { broken.state.pulls[0].tickets = tickets as number[] }
    assert.deepEqual((await broken.run()).why[901], 'refresh queue')
  }
})

test('a review goes on when its pull request works on one more ticket, or another one works on the same ticket', async t => {
  const lead = setup(t, { ...world(11, 12, 13), pulls: [{ number: 7, files: [file(11)], tickets: [11, 12] }] }), head = 'd'.repeat(40)
  lead.edit = ({ batch }) => {
    Object.assign(batch.jobs[0], { operation: 'review', pull: 7, head })
    batch.issues[0].pull = { number: 7, head, action: 'review', writer: 'other' }
  }
  assert.deepEqual(await lead.run(), { ready: [11, 13], why: { 12: 'check existing PR' } })
  const two = setup(t, structuredClone(lead.state))
  two.edit = lead.edit
  two.state.pulls.push({ number: 8, files: ['elsewhere/b.ts'], tickets: [11] })
  assert.deepEqual((await two.run()).ready, [11, 13])
  // A new pull request without a word about its tickets ends new work only.
  const late = setup(t, structuredClone(lead.state))
  late.edit = lead.edit
  late.on[2] = () => { late.state.pulls.push({ number: 8, files: ['elsewhere/b.ts'] }) }
  assert.deepEqual(await late.run(), { ready: [11], why: { 12: 'check existing PR', 13: 'refresh snapshot' } })
})

test('a repair goes on when its pull request also works on a ticket that the approval does not link', async t => {
  for (const tickets of [undefined, [11], [11, 12]]) {
    const lead = setup(t, { ...world(11, 12, 13), pulls: [{ number: 7, files: [file(11), file(12)], ...tickets && { tickets } }] }), head = 'd'.repeat(40)
    lead.edit = ({ batch }) => {
      Object.assign(batch.jobs[0], { operation: 'repair', pull: 7, head })
      batch.issues[0].pull = { number: 7, head, action: 'repair', writer: 'w11' }
    }
    assert.deepEqual(await lead.run(), { ready: [11, 13], why: { 12: tickets?.[1] ? 'check existing PR' : 'overlapping work' } })
  }
})

test('only a receipt that the lead verified counts as delivered', async t => {
  const lead = setup(t, world(11, 12))
  lead.state.terms[11].needs = { 9069: 9445, 9070: 9446 }
  lead.edit = ({ batch }) => { batch.jobs[0].needs = [9069, 9070] }
  assert.deepEqual(await lead.run(), { ready: [12], why: { 11: 'check prerequisite receipts' } })
  lead.edit = value => { value.batch.jobs[0].needs = [9069, 9070]; value.receipts = { 9069: 9445, 9070: 9446 } }
  assert.deepEqual((await lead.run()).ready, [11])
})

// Real here: a prepared and confirmed item, the desk and its lock, a small Git history and the shared decision on both sides.
// Simulated: the approval, the page, the private record, the packet command and what the worker reports about its checkout.
const home = process.cwd()
async function confirmed(t: TestContext, acknowledged = true) {
  const repo = mkdtempSync(join(tmpdir(), 'project-landed-'))
  t.after(() => { process.chdir(home); rmSync(repo, { recursive: true, force: true }) })
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args],
    { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  const command = 'node --test', source = { queue: 'aiur/v1', project: 'aiur' }, op = 'w11-11-10', input = 'components/demo/src/input.ts'
  const text = { [file(11)]: "import './input.ts'\n", [file(111)]: 'export {}\n' }
  const lead = setup(t, world(11)), w = {
    lead, op, input, tip: '', first: '', returned: false, writes: [] as string[], looks: 0,
    /** Runs at the start of each look. */
    during: (_: number) => {}, edit: (_: Approved) => {}, kept: undefined as Kept | undefined,
    commit(path: string, body: string): string {
      mkdirSync(dirname(join(repo, path)), { recursive: true })
      writeFileSync(join(repo, path), body)
      git('add', '-A')
      git('commit', '-qm', path)
      return git('rev-parse', 'HEAD')
    },
    /** V1 moves, and the lead publishes a page for it. */
    land(path: string, body = '// landed\n'): string { w.show(w.commit(path, body)); return w.tip },
    show(tip: string): void { w.tip = tip; lead.state.more.base = tip },
    /** The worker's own answer, from the same desk and page. `more` is what its one complete check run or its agreement says instead. */
    async own({ landings = 'unrelated', ...more }: { checkout?: string, command?: string, landings?: 'none' | 'unrelated' } = {}): Promise<Continuation> {
      const { item, agreement } = w.kept!, checkout = item.checkout!.path
      const checks = { ran: true as const, checkout, command, ...more, work: workDigest(text), reads: Object.keys(text), gaps: [], selection: [], revision: { base: w.first } }
      const { outstanding } = lead.desk.snapshot(), page = { ...published(lead.state).page, claims: outstanding.map(row => ({ issue: Number(row.workKey), files: row.scopes })) }
      return continueWork(op, { assignment: item.assignment, queue: source, procedure: agreement?.procedure ?? [], checkout, command }, lead.desk, async () =>
        ({ tip: w.tip, page, packetDigest: item.assignment.packetDigest, landings, returned: false, local: { stage: 'verify', checkout, work: text, checks } }))
    },
    /** A new caller each time. It reopens the desk and has only the private record. Every write would be noticed. */
    host(more: Partial<RecheckHost> = {}): RecheckHost {
      const desk = openDesk(lead.location, () => lead.time), saved = structuredClone(w.kept)
      for (const name of ['reserve', 'acknowledge', 'returnEvidence', 'release', 'reconcile'] as const)
        Object.assign(desk, { [name]: () => { w.writes.push(name); return false } })
      return {
        desk, now: () => lead.now(), exclusive: decide => lead.exclusive(decide), decide: continueWork,
        approved: () => lead.approved(), published: async () => published(lead.state),
        head: async () => { w.during(++w.looks); return w.tip }, returned: async () => w.returned,
        kept: async (name, generation) => saved && name === op && generation === '1' ? structuredClone(saved) : undefined,
        // As docs/v1.mts: it makes a packet only for the commit that its checkout has. This one is the first base.
        packet(asked) { if (asked.base !== w.first) throw Error('Stale checkout'); return lead.instructions(asked) },
        ...more,
      }
    },
    async ask(more: Partial<RecheckHost> = {}, answer?: Continuation, checkout?: string): Promise<(string | undefined)[]> {
      w.looks = 0
      const local = { checkout: checkout ?? w.kept!.item.checkout!.path, answer: answer ?? await w.own() }, { decision, ...rest } = await recheckProject(op, local, w.host(more))
      return 'reason' in rest ? [decision, rest.reason] : [decision, rest.tip]
    },
  }
  git('init', '-q')
  w.commit(input, 'export {}\n')
  w.commit(file(111), text[file(111)])
  w.first = w.commit(file(11), text[file(11)])
  process.chdir(repo)
  w.show(w.first)
  lead.edit = value => { value.batch.revision = lead.state.more.base!; value.steps.get(11)!.op = op; w.edit(value) }
  const { ready: [item] } = await prepareProject([], lead)
  assert(item)
  if (acknowledged) assert(lead.desk.acknowledge(item.assignment))
  const { generation } = item.assignment
  w.kept = { item, receipts: { 9069: 9445 }, agreement: { op, generation, landings: 'unrelated', queue: source, procedure: [], command } }
  return w
}
type Worker = Awaited<ReturnType<typeof confirmed>>
const row = (w: Worker) => w.lead.desk.lookup(w.op)

test('only the current approval, compared with the current page and made into a packet at the first base, tells all four cases apart', async t => {
  const w = await confirmed(t), start = { ...w.lead.state.terms[11] }, { trace } = w.lead, before = [row(w), [...trace]]
  w.land('docs/a.md')
  const good = ['continue', w.tip], { item } = w.kept!
  const cases: [string, () => void, string[]][] = [
    ['nothing else', () => {}, good],
    ['narrower files', () => { w.lead.state.terms[11] = { ...start, files: [file(11)] } }, ['fresh', 'check published files']],
    ['another receipt', () => { w.lead.state.terms[11] = { ...start, needs: { 9069: 9999 } } }, ['fresh', 'check prerequisite receipts']],
    ['another stop line', () => { w.edit = ({ steps }) => { steps.get(11)!.stop = 'Stop now' } }, ['fresh', 'the task changed']],
  ]
  for (const [name, change, answer] of cases) {
    change()
    // Three wrong callers that never compare the page: a packet from the updated lead checkout, the saved input again, or only the approval.
    const updated = (asked: { base: string }) => { if (asked.base !== w.tip) throw Error('Stale checkout'); return item.text }
    const now = published(w.lead.state), alone = async () => ({ ...now, page: { ...now.page, donations: { 11: start } } })
    assert.equal((await w.ask({ packet: updated, published: alone }))[0], 'hold', name)
    assert.deepEqual(await w.ask({ packet: () => item.text, published: alone }), good, name)
    assert.equal((await w.ask({ published: alone }))[0], name === 'another stop line' ? 'fresh' : 'continue', name)
    assert.deepEqual(await w.ask(), answer, name)
    Object.assign(w, { edit: () => {} })
    w.lead.state.terms[11] = start
  }
  assert.deepEqual([row(w), trace, w.writes], [...before, []])
})

test('the tickets that a pull request names change nothing for a worker who goes on', async t => {
  const w = await confirmed(t)
  w.land('docs/a.md')
  // Its own draft, a second one for the same ticket, and a list without this word.
  for (const pulls of [[{ number: 7, files: [file(11)], tickets: [11] }], [{ number: 8, files: ['elsewhere/b.ts'], tickets: [11, 12] }], [{ number: 7, files: [file(11)] }]]) {
    w.lead.state.pulls = pulls
    assert.deepEqual(await w.ask(), ['continue', w.tip])
  }
})

test('a newer approval of other terms is no agreement to them', async t => {
  const w = await confirmed(t)
  w.land('docs/a.md')
  const changes: [string, (value: Approved) => void, (terms: Terms) => void, string][] = [
    ['receipt', value => { value.receipts = { 9069: 9999 } }, terms => { terms.needs = { 9069: 9999 } }, 'check prerequisite receipts'],
    ['files', value => { value.batch.jobs[0].scopes = [file(11)] }, terms => { terms.files = [file(11)] }, 'the task changed'],
    ['original', value => { value.batch.jobs[0].original = 9172 }, () => {}, 'the task changed'],
    ['languages', value => { value.steps.get(11)!.languages = ['rust'] }, () => {}, 'the task changed'],
    ...(['scope', 'stop', 'check', 'branch'] as const).map((name): [string, (value: Approved) => void, () => void, string] => [name, value => { value.steps.get(11)![name] = 'aiur/11-x' }, () => {}, 'the task changed']),
  ]
  for (const [name, approve, publish, reason] of changes) {
    const terms = w.lead.state.terms[11]
    w.lead.state.terms[11] = structuredClone(terms)
    w.edit = approve
    publish(w.lead.state.terms[11])
    assert.deepEqual(await w.ask(), ['fresh', reason], name)
    w.lead.state.terms[11] = terms
  }
  // The same files in another order are the same task.
  w.edit = ({ batch }) => { batch.jobs[0].scopes.reverse() }
  assert.deepEqual(await w.ask(), ['continue', w.tip])
})

test('a worker goes on over two unrelated landings, and a landing that reaches the work ends it', async t => {
  const w = await confirmed(t), { assignment } = w.kept!.item
  for (const path of ['docs/a.md', 'components/other/src/a.ts']) assert.deepEqual(await (w.land(path), w.ask()), ['continue', w.tip])
  // V1 is ahead of the page, then also of the worker's own answer.
  const old = await w.own(), next = w.commit('docs/b.md', 'b')
  w.tip = next
  assert.deepEqual(await w.ask(), ['hold', 'refresh queue'])
  w.show(next)
  assert.deepEqual(await w.ask({}, old), ['hold', 'no current local answer'])
  assert.deepEqual(await w.ask(), ['continue', next])
  const safe = row(w)
  for (const path of [w.input, file(11)]) {
    w.land(path, 'export const changed = 1\n')
    assert.deepEqual(await w.ask(), ['fresh', 'V1 changed ' + path])
    if (path === w.input) assert.equal((await w.ask({}, { ...await w.own(), decision: 'continue', inputs: [] } as Continuation))[0], 'continue')
  }
  // Ending the work leaves the way to return it.
  assert.deepEqual([row(w), w.writes], [safe, []])
  assert(w.lead.desk.returnEvidence(assignment, hash))
})

test('a fact that is missing or moves during the question holds', async t => {
  const w = await confirmed(t), lost = () => { throw Error('no answer') }, { kept } = w
  w.land('docs/a.md')
  const good = ['continue', w.tip], own = await w.own(), landed = structuredClone(w.lead.state)
  for (const name of ['exclusive', 'approved', 'published', 'head', 'returned', 'kept', 'packet', 'decide'] as const) assert.equal((await w.ask({ [name]: lost }, own))[0], 'hold', name)
  assert.deepEqual(await w.ask({ packet: () => 'no digest' }), ['hold', 'check instructions'])
  assert.deepEqual(await w.ask({ published: async () => ({ ...published(w.lead.state), pulls: [{ number: 7, files: [] }] }) }), ['hold', 'cannot read page'])
  // Each look reads once, and both looks belong to one lock.
  let locks = 0, packets = 0
  assert.deepEqual([await w.ask({ exclusive: decide => { locks++; return w.lead.exclusive(decide) }, packet: asked => { packets++; return w.lead.instructions(asked) } }), w.looks, locks, packets], [good, 2, 1, 1])
  const moves: [string, () => void][] = [
    ['files', () => { w.lead.state.terms[11].files = [file(11)] }], ['receipt', () => { w.lead.state.terms[11].needs = { 9069: 9999 } }],
    ['stop line', () => { w.edit = ({ steps }) => { steps.get(11)!.stop = 'Stop now' } }], ['page revision', () => { w.lead.state.revision = 'q2' }],
    ['V1', () => { w.tip = w.first }],
  ]
  for (const [name, move] of moves) {
    const { tip } = w
    w.during = look => { if (look === 2) move() }
    assert.equal((await w.ask({}, own))[0], 'hold', name)
    // The change went away again before the second look.
    Object.assign(w, { tip, edit: () => {} })
    w.lead.state = structuredClone(landed)
    w.during = look => { if (look === 1) move(); else { Object.assign(w, { tip, edit: () => {} }); w.lead.state = structuredClone(landed) } }
    assert.equal((await w.ask({}, own))[0], 'hold', name + ' and back')
    Object.assign(w, { tip, edit: () => {}, during: () => {} })
    w.lead.state = structuredClone(landed)
  }
  // Somebody hands the other half of a pair back while the first page is read. The desk comes first, so its claim still shows.
  w.lead.state = { ...world(11, 12), more: { base: w.tip, conflicts: [['11', '12']] } }
  const claim = w.lead.take('12', [file(12)])
  let pages = 0
  assert.equal((await w.ask({ published: async () => {
    const page = published(w.lead.state)
    if (!pages++) assert(w.lead.desk.acknowledge(claim) && w.lead.desk.returnEvidence(claim, hash) && w.lead.desk.release(claim, hash))
    return page
  } }, own))[0], 'hold')
  w.lead.state = structuredClone(landed)
  // The approval is from before the landing, out of date, for another operation, absent or on hold.
  const stale: [(value: Approved) => void, string][] = [
    [({ batch }) => { batch.revision = w.first }, 'refresh the approval'], [({ batch }) => { batch.validUntilMs = 10 }, 'refresh the approval'], [({ batch }) => { batch.observedMs = 11 }, 'refresh the approval'],
    [({ steps }) => { (steps as Map<number, unknown>).clear() }, 'no current approval of this operation'], [({ steps }) => { steps.get(11)!.op = 'next' }, 'no current approval of this operation'], [({ batch }) => { batch.jobs = [] }, 'no current approval of this operation'],
    [({ batch }) => { batch.issues[0].clear = null }, 'unresolved hold'], [({ batch }) => { batch.issues[0].clear = false }, 'unresolved hold'], [({ batch }) => { batch.issues[0].open = false }, 'unresolved hold'],
  ]
  for (const [edit, reason] of stale) { w.edit = edit; assert.deepEqual(await w.ask(), ['hold', reason]) }
  w.edit = () => {}
  assert.deepEqual([await w.ask(), w.writes, w.kept], [good, [], kept])
})

test('only terms that are there on both sides and differ prove a change, and a missing one holds', async t => {
  const w = await confirmed(t), { terms } = w.lead.state, start = terms[11], kept = w.kept!
  w.land('docs/a.md')
  const files = 'check published files', receipts = 'check prerequisite receipts', good = ['continue', w.tip]
  const published: [string, unknown, string[]][] = [
    ['no entry', undefined, ['hold', files]], ['no files', { needs: start.needs }, ['hold', files]], ['empty files', { ...start, files: [] }, ['hold', files]],
    ['no needs', { files: start.files }, ['hold', receipts]], ['no number', { ...start, needs: { 9069: null } }, ['hold', receipts]], ['no prerequisite', { ...start, needs: {} }, ['hold', receipts]],
    ['other files', { ...start, files: [file(50)] }, ['fresh', files]], ['another receipt', { ...start, needs: { 9069: 9999 } }, ['fresh', receipts]], ['the same', start, good],
  ]
  for (const [name, entry, answer] of published) {
    terms[11] = entry as Terms
    assert.deepEqual(await w.ask(), answer, name)
  }
  const approvals: [string, (value: Approved) => void, string[]][] = [
    ['no receipt', value => { value.receipts = {} }, ['hold', receipts]], ['another receipt', value => { value.receipts = { 9069: 9999 } }, ['fresh', receipts]],
    ['nobody', ({ batch }) => { batch.jobs[0].workers = [] }, ['hold', 'check worker']], ['somebody else', ({ batch }) => { batch.jobs[0].workers = ['other'] }, ['hold', 'check worker']],
    ['no approved files', ({ batch }) => { batch.jobs[0].scopes = [] }, ['hold', 'incomplete approval']], ['no original', ({ batch }) => { Reflect.deleteProperty(batch.jobs[0], 'original') }, ['hold', 'incomplete approval']],
    ...(['scope', 'branch', 'stop', 'check'] as const).map((name): [string, (value: Approved) => void, string[]] => ['no ' + name, ({ steps }) => { Reflect.deleteProperty(steps.get(11)!, name) }, ['hold', 'incomplete approval']]),
  ]
  for (const [name, edit, answer] of approvals) {
    w.edit = edit
    assert.deepEqual(await w.ask(), answer, name)
  }
  // What the page lacks counts first, also next to a change in the approval.
  w.edit = value => { value.receipts = { 9069: 9999 } }
  terms[11] = { ...start, needs: undefined! }
  assert.deepEqual(await w.ask(), ['hold', receipts])
  terms[11] = start
  w.edit = () => {}
  // One more or one less than the job needs now: a dropped prerequisite, a new one or a wrong record. Nobody can tell.
  for (const [saved, answer] of [[{ 9069: 9445, 9070: 9446 }, 'hold'], [{}, 'hold'], [{ 9069: 9999, 9070: 9446 }, 'fresh']] as const) {
    w.kept = { ...kept, receipts: saved }
    assert.deepEqual(await w.ask(), [answer, receipts])
  }
})

test('the current approval still has to be the same code job, whatever its files, step and worker say', async t => {
  const w = await confirmed(t), head = 'd'.repeat(40), { state } = w.lead
  w.land('docs/a.md')
  type Job = Approved['batch']['jobs'][number]
  type Pull = NonNullable<Approved['batch']['issues'][number]['pull']>
  const own: Pull = { number: 7, head, action: null, writer: 'w11' }, good = ['continue', w.tip]
  const status = ['hold', 'check PR status'], ended = ['fresh', 'check operation'], stale = ['hold', 'refresh ticket']
  const jobs: [string, Partial<Record<keyof Job, unknown>>, Partial<Record<keyof Pull, unknown>> | null | undefined, string[]][] = [
    ['the same job', {}, null, good], ['the same job with its own draft', {}, own, good],
    // Each of these is a complete approval of other work.
    ['a review', { operation: 'review', pull: 7, head }, { ...own, action: 'review', writer: 'other' }, ended], ['a repair', { operation: 'repair', pull: 7, head }, { ...own, action: 'repair' }, ended],
    // And these are not complete, or contradict the pull request.
    ['no operation', { operation: undefined }, null, status], ['no operation with a pull request', { operation: undefined, pull: 7, head }, { ...own, action: undefined, writer: 'other' }, status], ['an unknown operation', { operation: 'merge', pull: 7, head }, { ...own, action: 'merge', writer: 'other' }, status],
    ...(['review', 'repair'] as const).flatMap((operation): typeof jobs => [
      [operation + ' without a linked PR', { operation, pull: 7, head }, null, status], [operation + ' without its PR', { operation }, { ...own, action: operation }, status],
      [operation + ' without any PR', { operation }, null, status], [operation + ' without numbers', { operation }, { action: operation, writer: 'w11' }, ['hold', 'cannot read page']], [operation + ' of another PR', { operation, pull: 8, head }, { ...own, action: operation }, status],
      [operation + ' at another head', { operation, pull: 7, head: hash.slice(0, 40) }, { ...own, action: operation }, status], [operation + ' at no commit', { operation, pull: 7, head: 'x' }, { ...own, head: 'x', action: operation }, status],
      [operation + ' that the PR does not wait for', { operation, pull: 7, head }, own, status], [operation + ' without a writer', { operation, pull: 7, head }, { ...own, action: operation, writer: undefined }, status],
    ]),
    // The Scheduler itself would give neither to this worker.
    ['a review by the writer alone', { operation: 'review', pull: 7, head }, { ...own, action: 'review' }, status], ['a repair without its writer', { operation: 'repair', pull: 7, head }, { ...own, action: 'repair', writer: 'other' }, status],
    ['code in a pull request', { pull: 7 }, own, status], ['code at a head', { head }, own, status], ['code beside the PR of another writer', {}, { ...own, writer: 'other' }, status],
    ['code beside its PR in review', {}, { ...own, action: 'review' }, status], ['an unknown pull request', {}, undefined, status],
    ['another ticket', { id: 'id-12' }, null, stale], ['another version of the ticket', { updated: 'r2' }, null, stale], ['no ID', { id: undefined }, null, stale], ['no version', { updated: undefined }, null, stale],
  ]
  for (const [name, job, pull, answer] of jobs) {
    w.edit = ({ batch: { jobs: [current], issues: [ticket] } }) => {
      Object.assign(current, job)
      Object.assign(ticket, { pull }, 'id' in job && !job.id ? { id: undefined } : {}, 'updated' in job && !job.updated ? { updated: undefined } : {})
    }
    state.pulls = pull ? [{ number: 7, files: [file(11)] }, { number: 8, files: [file(11)] }] : []
    assert.deepEqual(await w.ask(), answer, name)
  }
  state.pulls = []
  // Two records of one ticket can contradict each other.
  w.edit = ({ batch }) => { batch.issues.push({ ...batch.issues[0], clear: null }) }
  assert.deepEqual(await w.ask(), ['hold', 'unresolved hold'])
  assert.deepEqual(w.writes, [])
})

test('without the private record of this operation and generation, or its agreement, nobody goes on', async t => {
  const w = await confirmed(t), kept = w.kept!, { agreement, item } = kept
  w.land('docs/a.md')
  const own = await w.own(), no = ['hold', 'no agreement for this operation'], none = ['hold', 'no private record of this operation']
  const records: [Kept | undefined, string[]][] = [
    [kept, ['continue', w.tip]], [undefined, none], [{ ...kept, receipts: undefined! }, none], [{ ...kept, item: { ...item, assignment: { ...item.assignment, op: 'w12' } } }, none],
    [{ ...kept, agreement: undefined }, no], [{ ...kept, agreement: { ...agreement!, generation: '2' } }, no], [{ ...kept, agreement: { ...agreement!, op: 'w12' } }, no],
    [{ ...kept, agreement: { ...agreement!, landings: undefined } }, ['hold', 'cannot read landings']], [{ ...kept, agreement: { ...agreement!, landings: 'none' } }, ['fresh', 'the agreement covers only the first base']],
    [{ ...kept, item: { ...item, text: item.text.replace('One change', 'Two changes') } }, ['hold', 'not the confirmed assignment']],
    [{ ...kept, item: { ...item, checkout: { ...item.checkout!, base: w.tip } } }, ['hold', 'a repair stays on its pull request']],
  ]
  for (const [record, answer] of records) {
    w.kept = record
    assert.deepEqual(await w.ask({}, own, item.checkout!.path), answer)
  }
  w.kept = kept
  // The record changes while the question runs.
  for (const change of [{ agreement: undefined }, { receipts: { 9069: 9999 } }]) {
    let reads = 0
    assert.equal((await w.ask({ kept: async () => structuredClone(++reads > 2 ? { ...kept, ...change } : kept) }))[0], 'hold')
  }
  assert.deepEqual(await recheckProject('w12', undefined, w.host()), { op: 'w12', decision: 'hold', reason: 'the desk does not know this operation' })
})

test('a missing, stale or foreign answer of the worker is no permission', async t => {
  const w = await confirmed(t), old = await w.own(), path = w.kept!.item.checkout!.path
  w.land('docs/a.md')
  const yes = await w.own(), answers: [Continuation | undefined, string, string][] = [
    [yes, path, 'continue'], [undefined, path, 'hold'], [old, path, 'hold'], [{ ...yes, op: 'w12' }, path, 'hold'], [yes, '/other', 'hold'],
    [await w.own({ command: 'node --test --other' }), path, 'hold'], [await w.own({ checkout: '/other' }), path, 'hold'], [await w.own({ landings: 'none' }), path, 'fresh'],
  ]
  for (const [answer, checkout, decision] of answers)
    assert.equal((await recheckProject(w.op, answer && { checkout, answer }, w.host())).decision, decision)
})

test('a claim that is unconfirmed, expired, returned or released gives no permission, and the question changes none of them', async t => {
  const proof = 'e'.repeat(64)
  const ends: [string, (w: Worker) => unknown, string][] = [
    ['unconfirmed', () => true, 'delivery is not confirmed'], ['expired', ({ lead }) => { lead.time = 510; return true }, 'lease ended'],
    ['said only', w => { w.returned = true; return true }, 'a return waits for the desk'],
    ['returned', ({ lead, kept }) => lead.desk.returnEvidence(kept!.item.assignment, proof), 'already returned'],
    ['released', ({ lead, kept }) => lead.desk.returnEvidence(kept!.item.assignment, proof) && lead.desk.release(kept!.item.assignment, proof), 'already returned'],
  ]
  for (const [name, end, reason] of ends) {
    const w = await confirmed(t, name !== 'unconfirmed')
    w.land('docs/a.md')
    const own = await w.own()
    assert(end(w), name)
    const before = row(w)
    // Changed terms do not turn an ended claim into another answer.
    for (const files of [[file(11), file(111)], [file(11)]]) {
      w.lead.state.terms[11].files = files
      assert.deepEqual(await w.ask({}, own), ['hold', reason], name)
    }
    assert.deepEqual([row(w), w.writes], [before, []], name)
  }
})

test('this caller never imports the decision, so work on its users goes on after a landing', () => {
  assert.doesNotMatch(readFileSync(join(import.meta.dirname, 'project-queue.mts'), 'utf8'), /['"]\.\/continuation\.mts['"]/)
})
