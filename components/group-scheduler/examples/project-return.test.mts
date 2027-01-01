// The guide's way to prepare project work for several workers, while A returns 11 and takes its next ticket in a later pass.
// Real: the published page reader, the planner, prepareAvailable and the Work Claims desk in a private SQLite file, opened again for each pass.
// Simulated: the page, pull requests, approvals, capacity, identities, packets, folders, publication, evidence, the lock and the clock.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createDesk, openDesk, type Assignment } from '../../work-claims/examples/desk.mts'
import { prepareAvailable } from './available.mts'
import { prepareProject, projectHost, type Approved, type ProjectHost } from './project-queue.mts'

const base = 'a'.repeat(40), head = 'b'.repeat(40), evidence = 'c'.repeat(64)
/** 14 changes the same file as 11. All other tickets are independent. */
const files = (n: number) => ['src/' + (n === 14 ? 11 : n) + '.ts']
/** Who is behind an offer or a holder. A2 is a second session of A. Only the host knows these names. */
const people: Record<string, string> = { A: 'private-ann', A2: 'private-ann', B: 'private-ben', C: 'private-cem' }
type Pass = 'alone' | 'guide'

function setup(t: TestContext, limit = 3) {
  const home = mkdtempSync(join(tmpdir(), 'return-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const location = createDesk(join(home, 'desk.sqlite'), 'repo'), started: string[] = []
  const facts = { now: 10, limit, offers: ['A', 'A2', 'B'], pulls: [] as number[], order: [11, 12, 13, 14], more: [] as string[] }
  let turn: Promise<unknown> = Promise.resolve()
  const open = () => openDesk(location, () => facts.now)

  /** One pass of a new lead process. Nothing but the desk and the facts goes from one pass to the next. */
  async function pass(way: Pass, change: Partial<ProjectHost> = {}, lead = 'code') {
    const desk = open(), numbers = facts.order
    let counted: string[] = []
    const host: ProjectHost = {
      desk, repoId: 'repo', now: () => facts.now, current: () => true,
      exclusive(decide) { const mine = turn.then(decide); turn = mine.catch(() => {}); return mine },
      async approved(): Promise<Approved> {
        // One reading of the desk gives the places in use and the operations that prove them.
        const { outstanding, generation } = desk.snapshot()
        counted = outstanding.map(row => row.op)
        return {
          receipts: {},
          batch: {
            revision: base, observedMs: 1, validUntilMs: 2000, newWork: Math.max(0, facts.limit - outstanding.length),
            issues: numbers.map(number => ({ number, id: 'id-' + number, updated: 'r1', open: true, clear: true,
              pull: facts.pulls.includes(number) ? { number: number + 100, head, action: null, writer: 'A' } : null })),
            jobs: numbers.map(number => ({ number, id: 'id-' + number, updated: 'r1', original: null, operation: 'code', workers: Object.keys(people), needs: [], scopes: files(number) })),
            offers: facts.offers.map(optionId => ({ gateway: 'local', optionId, budget: optionId, sampleId: 's', slots: 1, observedMs: 1, validUntilMs: 2000,
              capabilities: ['code'], binding: { service: 'peer', tenantRef: 'team', projectRef: 'aiur', connectionRevision: base } })),
          },
          // The operation stays the same until the desk has settled it.
          steps: new Map(numbers.map(n => [n, { op: lead + '-' + n + '-' + generation(String(n)), expectedGeneration: generation(String(n)), ttlMs: 500,
            branch: 'aiur/' + n, scope: 'One change', stop: 'Stop on drift', check: 'Run it', languages: ['typescript'] }])),
        }
      },
      published: async () => structuredClone({
        page: { queue: 'aiur/v1', project: 'aiur', base, revision: 'q1', order: numbers.map(String), holds: [], dependencies: {}, conflicts: [], claims: [],
          priorities: Object.fromEntries(numbers.map(n => [n, 1])), donations: Object.fromEntries(numbers.map(n => [n, { files: files(n), needs: {} }])) },
        pulls: facts.pulls.map(n => ({ number: n + 100, files: [...files(n), ...facts.more] })),
      }),
      instructions(input) { const text = JSON.stringify(input); return text + '\n\nPacket · sha256 ' + createHash('sha256').update(text).digest('hex') },
      workspace: async (job, _, branch) => { started.push(job.number + '/' + job.worker); return { base, path: '/fixture/' + job.number, branch, ready: true } },
      publish: async () => true, verify: async () => true, ...change,
    }
    if (way === 'alone') return shown(await prepareProject([], host))
    const project = projectHost([], host)
    return shown(await prepareAvailable([], { ...project, worker: name => people[name], batch: async () => ({ ...await project.batch(), counted }) }))
  }
  function shown(result: Awaited<ReturnType<typeof prepareProject>>) {
    assert.ok(!JSON.stringify(result).includes('private-'), 'a handoff names no private identity')
    return { ready: result.ready.map(row => row.input.followUp + '/' + row.assignment.holder), why: Object.fromEntries(result.held.map(row => [row.number, row.reason])),
      ...result.problem && { problem: result.problem } }
  }
  /** Every unreleased ticket with its worker, from a new connection. */
  const assigned = () => { const desk = open(); return desk.snapshot().outstanding.map(row => row.workKey + '/' + desk.lookup(row.op)!.assignment.holder).sort() }
  return { facts, started, open, pass, assigned }
}
type Job = ReturnType<typeof setup>

/** A takes 11 in an ordinary pass and opens a pull request. Then B is there too. */
async function begin(t: TestContext, limit?: number) {
  const job = setup(t, limit)
  job.facts.offers = ['A']
  assert.deepEqual((await job.pass('guide')).ready, ['11/A'])
  const desk = job.open(), claim = desk.lookup(desk.snapshot().outstanding[0].op)!.assignment
  assert.ok(desk.acknowledge(claim))
  job.facts.pulls = [11]
  job.facts.offers = ['A', 'A2', 'B']
  return { job, claim }
}
const states: [string, (job: Job, claim: Assignment) => unknown, (job: Job, claim: Assignment) => boolean][] = [
  ['active', () => {}, (job, claim) => job.open().returnEvidence(claim, evidence) && job.open().release(claim, evidence)],
  ['returned, not released', (job, claim) => assert.ok(job.open().returnEvidence(claim, evidence)), (job, claim) => job.open().release(claim, evidence)],
  ['expired, not resolved', (job, claim) => { job.facts.now = claim.expiresAtMs + 1; assert.equal(job.open().lookup(claim.op)?.live, false) },
    (job, claim) => job.open().reconcile(claim, { workerStopped: true, checkoutChecked: true, digest: evidence })],
]

for (const [state, reach, settle] of states) {
  test('control: prepareProject alone gives A a second ticket while 11 is ' + state, async t => {
    const { job, claim } = await begin(t)
    await reach(job, claim)
    assert.deepEqual((await job.pass('alone')).ready, ['12/A', '13/A2'])
    // Also with one session for each person.
    const other = await begin(t)
    other.job.facts.offers = ['A', 'B']
    await reach(other.job, other.claim)
    assert.deepEqual((await other.job.pass('alone')).ready, ['12/A', '13/B'])
    assert.deepEqual(other.job.assigned(), ['11/A', '12/A', '13/B'])
  })

  test('B gets the next ticket while 11 is ' + state + ', and A the one after it in a pass after the desk has settled 11', async t => {
    const { job, claim } = await begin(t)
    await reach(job, claim)
    assert.deepEqual(await job.pass('guide'), { ready: ['12/B'], why: { 11: 'check existing PR', 13: 'no offers', 14: 'overlapping work' } })
    assert.deepEqual(job.assigned(), ['11/A', '12/B'])
    // The desk wakes nobody and starts nothing. Only the next pass sees that A is free.
    assert.ok(settle(job, claim))
    assert.deepEqual([job.assigned(), job.started], [['12/B'], ['11/A', '12/B']])
    // The pull request of 11 is still open, so its ticket and the file that 14 needs stay taken.
    assert.deepEqual(await job.pass('guide'), { ready: ['13/A'], why: { 11: 'check existing PR', 12: 'already claimed', 14: 'overlapping work' } })
    assert.deepEqual([job.assigned(), job.started], [['12/B', '13/A'], ['11/A', '12/B', '13/A']])
  })
}

test('the files of 11 wait for its pull request and not for A', async t => {
  const { job, claim } = await begin(t), desk = job.open()
  // The pull request also changes the file of 15, which 11 never claimed at the desk.
  Object.assign(job.facts, { order: [11, 12, 13, 14, 15], more: files(15) })
  assert.deepEqual((await job.pass('guide')).ready, ['12/B'])
  assert.ok(desk.returnEvidence(claim, evidence) && desk.release(claim, evidence))
  job.facts.offers = ['A', 'B', 'C']
  assert.deepEqual(await job.pass('guide'), { ready: ['13/A'], why: { 11: 'check existing PR', 12: 'already claimed', 14: 'overlapping work', 15: 'overlapping work' } })
  // C is free the whole time. The pull request lands, and the lead takes 11 out of its records.
  Object.assign(job.facts, { pulls: [], order: [12, 13, 14, 15] })
  assert.deepEqual(await job.pass('guide'), { ready: ['14/C'], why: { 12: 'already claimed', 13: 'already claimed', 15: 'intake limit' } })
})

test('two sessions of one person get one ticket, and prepareProject alone gives them two', async t => {
  for (const [way, ready] of [['alone', ['11/A', '12/A2']], ['guide', ['11/A']]] as const) {
    const job = setup(t)
    job.facts.offers = ['A', 'A2']
    assert.deepEqual((await job.pass(way)).ready, ready)
  }
})

test('a pass keeps one ticket for each person and the limit of the project', async t => {
  for (const [limit, before, after] of [[1, [], ['12/A']], [2, ['12/B'], ['13/A']], [9, ['12/B'], ['13/A']]] as const) {
    const { job, claim } = await begin(t, limit), desk = job.open()
    // 11 takes a place until its release, also after A has returned it.
    assert.ok(desk.returnEvidence(claim, evidence))
    assert.deepEqual((await job.pass('guide')).ready, before)
    assert.ok(desk.release(claim, evidence))
    assert.deepEqual((await job.pass('guide')).ready, after)
    // A is there with two sessions and still gets one ticket.
    assert.deepEqual((await job.pass('guide')).ready, [])
    assert.ok(job.assigned().length <= limit)
  }
})

test('a replay, a second lead at the same time, and a lost reply start each ticket once', async t => {
  const { job, claim } = await begin(t)
  // Each lead has its own operations. One operation belongs to one lead, as the guide says.
  const both = await Promise.all(['code', 'other'].map(lead => job.pass('guide', {}, lead)))
  assert.deepEqual([both.flatMap(row => row.ready), job.started], [['12/B'], ['11/A', '12/B']])
  assert.ok(job.open().returnEvidence(claim, evidence) && job.open().release(claim, evidence))

  // The desk has saved the claim of A, but its reply is lost. In the second case the lead stops before the folder is there.
  const desk = job.open(), ends: [Partial<ProjectHost>, string][] = [
    [{ desk: { ...desk, reserve(task) { desk.reserve(task); throw Error('no answer') } } }, 'reconcile reservation'],
    [{ workspace: async () => { throw Error('no answer') } }, 'reconcile workspace'],
  ]
  for (const [change, why] of ends) {
    const lost = await job.pass('guide', change)
    assert.deepEqual([lost.ready, lost.why[13]], [[], why])
    // The start stays with A until the lead has settled it. Nobody else gets 13, and A gets nothing else.
    for (let n = 0; n < 2; n++) assert.deepEqual((await job.pass('guide')).ready, [])
    assert.deepEqual([job.assigned(), job.started], [['12/B', '13/A'], ['11/A', '12/B']])
    job.facts.now += 501
    const open = job.open().snapshot().outstanding.find(row => row.workKey === '13')!
    assert.ok(job.open().reconcile(job.open().lookup(open.op)!.assignment, { workerStopped: true, checkoutChecked: true, digest: evidence }))
  }
  // B still has 12, which has expired meanwhile. A starts 13 now, for the first time.
  assert.deepEqual((await job.pass('guide')).ready, ['13/A'])
  assert.deepEqual(job.started, ['11/A', '12/B', '13/A'])
})
