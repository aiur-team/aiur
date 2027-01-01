import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createDesk, openDesk } from '../../work-claims/examples/desk.mts'
import { originals, planTeam, type Batch, type Job } from './maintainers.mts'
import type { QueuePage } from './queue.mts'

const queued = (base: string, order: number[]): QueuePage => ({
  queue: 'aiur/v1', project: 'aiur', base: base, revision: 'q1', order: order.map(String), holds: [], dependencies: {}, conflicts: [],
  priorities: Object.fromEntries(order.map(n => [n, 1])), claims: [],
})

test('keep canonical dependencies and exclusions, including unavailable prerequisites', () => {
  const rows = [
    { rank: 7, t: { id: 'A', tracker: 9061, component: 'runner', depends_on: [] } },
    { rank: 8, t: { id: 'B', tracker: 9062, component: 'runner', depends_on: ['A'] } },
    { rank: 9, t: { id: 'C', tracker: 9063, component: 'paused', depends_on: ['B'] } },
  ]
  assert.deepEqual(originals(rows, c => c === 'paused'), [
    { original: 9061, needs: [] },
    { original: 9062, needs: [9061] },
    { original: 9063, needs: [9062], excluded: true },
  ])
  assert.throws(() => originals(rows.slice(1), () => false), /Unknown prerequisite/)
  assert.throws(() => originals([...rows, rows[1]], () => false), /Duplicate/)
})

function snapshot() {
  const base = 'b'.repeat(40)
  const ready = [9920, 9349, 10101, 10102, 10103]
  const offers = ['A','B','C'].map(key => ({
    gateway: 'existing', optionId: key, budget: key, sampleId: 's', slots: 1,
    binding: { service: 'peer', tenantRef: 'team', projectRef: 'aiur', connectionRevision: base },
    observedMs: 1, validUntilMs: 12, capabilities: ['code', 'review'],
  }))
  const jobs: Job[] = ready.map((number, index) => ({
    number, original: [9087,9131,9062,9062,9172][index], scopes: ['work/' + number],
    operation: 'code', workers: ['A','B','C'], needs: [], id: String(number), updated: 'v1',
  }))
  const batch: Batch = {
    revision: base, observedMs: 1, validUntilMs: 12, newWork: 3, offers, jobs,
    issues: ready.map(number => ({ number, id: String(number), updated: 'v1', open: true, clear: true, pull: null })),
    queue: queued(base, [10101, 10102, 9920, 9349, 10103]), claimed: [], checked: [9087,9131,9061,9062,9172,9085,9086,9068,9130],
  }
  const catalog = [
    { original: 9062, needs: [9061] },
    { original: 9087, needs: [9085,9086,9068] },
    { original: 9131, needs: [9130] },
    { original: 9172, needs: [] },
  ]
  return { batch, catalog }
}

test('an existing actionable PR comes first, independent work fills two remaining slots', () => {
  const { batch, catalog } = snapshot()
  const head = 'a'.repeat(40)
  const ticket = batch.issues[1]
  ticket.pull = { number: 10106, head, action: 'review', writer: 'A' }
  Object.assign(batch.jobs[1], { operation: 'review', pull: 10106, head })
  batch.jobs[3].needs = [10101]
  const result = planTeam(batch, catalog, 2)
  assert.deepEqual(result.choices.map(x => [x.number, x.worker]), [[9349,'B'], [10101,'A'], [9920,'C']])
  assert.equal(result.choices[0].head, head)
  assert.ok(result.held.some(x => x.number === 10102 && x.reason === 'waiting for #10101'))
  const shuffled = structuredClone(batch)
  shuffled.offers.reverse()
  shuffled.jobs.reverse()
  assert.deepEqual(planTeam(shuffled, catalog, 2).choices, result.choices)
  assert.equal(batch.offers[0].slots, 1)
})

test('unknown, moved and already occupied work never fall through to new assignments', () => {
  const { batch, catalog } = snapshot()
  batch.issues[0].id = 'moved'
  batch.issues[1].updated = 'new'
  batch.issues[2].pull = { number: 10105, head: 'a'.repeat(40), action: null, writer: 'B' }
  batch.claimed = ['work/10102']
  batch.issues[4].clear = null
  const plan = planTeam(batch, catalog, 3)
  assert.deepEqual(plan.choices, [])
  assert.equal(plan.held.length, 5)
  assert.equal(planTeam(batch, catalog, 12).choices.length, 0)
})

test('a proposed repair stays on its original writer and a different PR head stops review', () => {
  const { batch, catalog } = snapshot()
  const head = 'd'.repeat(40)
  batch.newWork = 0
  batch.issues[0].pull = { number: 123, head, action: 'repair', writer: 'C' }
  batch.issues[1].pull = { number: 321, head, action: 'review', writer: 'B' }
  Object.assign(batch.jobs[0], { operation: 'repair', pull: 123, head })
  Object.assign(batch.jobs[1], { operation: 'review', pull: 321, head: 'f'.repeat(40) })
  assert.deepEqual(planTeam(batch, catalog, 4).choices.map(x => [x.number,x.worker]), [[9920,'C']])
  batch.offers[2].validUntilMs = 4
  assert.deepEqual(planTeam(batch, catalog, 4).choices, [])
})

test('a deferred original cannot be offered directly or under a follow-up', () => {
  const { batch } = snapshot()
  const rows = [{ rank: 8, t: { id: 'B', tracker: 9062, component: 'runner', depends_on: [] } }]
  const plan = planTeam(batch, originals(rows, (_, id) => id === 'B'), 2)
  assert.deepEqual(plan.choices, [])
  assert.equal(plan.held.filter(h => h.reason === 'outside current order').length, 2)
})

test('a listed ticket cannot masquerade as a follow-up to skip its own order', () => {
  const { batch, catalog } = snapshot()
  batch.jobs[2].number = 9087
  batch.issues[2].number = 9087
  const plan = planTeam(batch, catalog, 3)
  assert.ok(plan.held.some(x => x.number === 9087 && x.reason === 'original mismatch'))
})

test('a PR with inconsistent observed heads needs a refresh before either assignment', () => {
  const { batch, catalog } = snapshot()
  for (const i of [0, 1]) {
    const head = (i ? 'a' : 'b').repeat(40)
    batch.issues[i].pull = { number: 9911, head, action: 'review', writer: 'A' }
    Object.assign(batch.jobs[i], { operation: 'review', pull: 9911, head })
  }
  const p = planTeam(batch, catalog, 2)
  assert.equal(p.held.filter(h => h.reason === 'check PR status').length, 2)
  assert.equal(p.choices.length, 3)
})

test('missing evidence and malformed claims cannot free a worker', () => {
  const { batch, catalog } = snapshot()
  for (const partial of [{ claimed: undefined }, { checked: null }, { offers: [null] }, { jobs: [undefined] },
    { claimed: ['work/../work/9920'] }, { claimed: Array<string>(1) }, { issues: [null] }]) {
    const result = planTeam({ ...batch, ...partial } as unknown as Batch, catalog, 2)
    assert.equal(result.choices.length, 0)
    assert.equal(result.problem, 'refresh snapshot')
  }
  batch.jobs[0].scopes = Array<string>(1)
  assert.equal(planTeam(batch, catalog, 3).choices.length, 0)
})

test('the reviewer has to be independent, even when the writer has spare capacity', () => {
  const { batch, catalog } = snapshot()
  const head = 'e'.repeat(40)
  batch.issues[0].pull = { number: 771, head, action: 'review', writer: 'B' }
  Object.assign(batch.jobs[0], { operation: 'review', pull: 771, head, workers: ['B'] })
  const result = planTeam(batch, catalog, 3)
  assert.ok(result.held.some(h => h.number === 9920 && h.reason === 'independent reviewer required'))
  batch.newWork = 0
  // The author sorts before the independent reviewer even when the offers arrive reversed.
  batch.jobs[0].workers = ['B', 'C']
  batch.offers[2].slots = 0
  batch.offers.reverse()
  const waiting = planTeam(batch, catalog, 3)
  assert.ok(waiting.held.some(h => h.number === 9920 && h.reason === 'full'))
})

test('a shared PR gets a single reviewer even if its tickets name different files', () => {
  const { batch, catalog } = snapshot()
  const head = 'e'.repeat(40)
  batch.newWork = 0
  for (const i of [0, 1]) {
    batch.issues[i].pull = { number: 450, head, action: 'review', writer: 'A' }
    Object.assign(batch.jobs[i], { operation: 'review', pull: 450, head })
  }
  const p = planTeam(batch, catalog, 3)
  assert.deepEqual(p.choices.map(x => [x.number, x.worker]), [[9920, 'B']])
  assert.ok(p.held.some(x => x.number === 9349 && x.reason === 'PR already selected'))
  batch.newWork = 3
  batch.jobs[2].scopes = [...batch.jobs[1].scopes]
  const mixed = planTeam(batch, catalog, 3)
  assert.ok(mixed.held.some(h => h.number === 10101 && h.reason === 'overlapping work'))
  assert.deepEqual(mixed.choices[0].scopes, batch.jobs[0].scopes)
  assert.equal(mixed.choices.length, 3)
  batch.jobs[1].scopes = ['work/../work/9349']
  for (const claimed of [[], ['work/9349']]) {
    const unsafe = planTeam({ ...batch, claimed }, catalog, 3)
    assert.equal(unsafe.problem, 'refresh snapshot')
    assert.equal(unsafe.choices.length, 0)
  }
})

test('a job cannot borrow a prerequisite or a satisfied check from a still-open ticket', () => {
  const { batch, catalog } = snapshot()
  batch.jobs[4].needs = [9920]
  batch.jobs[3].needs = [9349]
  batch.checked.push(9920, 9349)
  batch.jobs[2].scopes = ['work/../work/9920']
  batch.jobs[1].original = 999999
  const result = planTeam(batch, catalog, 3)
  assert.deepEqual(result.choices.map(x => x.number), [9920])
  assert.deepEqual(result.held.map(x => x.number).sort(), [10101,10102,10103,9349])
})

test('an unverified sample or a missing authority is never a reason to guess', () => {
  const { batch, catalog } = snapshot()
  batch.issues[0].open = false
  batch.offers[0].slots = null
  batch.offers[1].validUntilMs = 3
  batch.offers[2].capabilities = []
  assert.equal(planTeam(batch, catalog, 3).choices.length, 0)
  assert.equal(planTeam({ ...batch, observedMs: 4 }, catalog, 3).choices.length, 0)
  assert.equal(planTeam({ ...batch, newWork: -1 }, catalog, 3).choices.length, 0)
})

test('overlap, shared capacity and unchecked prerequisites survive a multi-worker preview', () => {
  const { batch, catalog } = snapshot()
  batch.jobs[3].scopes = ['work/10101']
  batch.offers[1].budget = 'A'
  batch.checked = batch.checked.filter(n => n !== 9130)
  const result = planTeam(batch, catalog, 2)
  assert.deepEqual(result.choices.map(x => [x.number,x.worker]), [[10101,'A'], [9920,'C']])
  assert.ok(result.held.some(x => x.number === 9349 && x.reason === 'waiting for #9130'))
  assert.ok(result.held.some(x => x.number === 10102 && x.reason === 'overlapping work'))
  assert.deepEqual(planTeam(batch, catalog, 12).choices, [])
  batch.newWork = 1
  assert.equal(planTeam(batch, catalog, 2).choices.length, 1)
})

test('cycles leave unrelated work ready, conflicting observations and missing routes never assign', () => {
  const { batch, catalog } = snapshot()
  batch.jobs[0].needs = [9349]
  batch.jobs[1].needs = [9920]
  batch.jobs[4].needs = [9349]
  const plan = planTeam(batch, catalog, 2)
  assert.deepEqual(plan.choices.map(x => x.number), [10101,10102])
  assert.equal(plan.held.filter(x => x.reason === 'dependency cycle').length, 2)
  assert.ok(plan.held.some(x => x.number === 10103 && x.reason === 'waiting for #9349'))
  batch.jobs[0].needs = []
  batch.issues.push(batch.issues[0])
  assert.equal(planTeam(batch, catalog, 2).choices.length, 0)
  batch.issues.pop()
  batch.offers.push(batch.offers[0])
  assert.equal(planTeam(batch, catalog, 2).choices.length, 0)
  batch.offers.pop()
  for (const job of batch.jobs) job.workers = []
  assert.equal(planTeam(batch, catalog, 2).choices.length, 0)
})

// Two linked tickets of one open PR. A is the writer and still holds the files of both.
function retained(newWork = 3) {
  const { batch, catalog } = snapshot()
  const head = 'c'.repeat(40)
  for (const i of [0, 1]) {
    batch.issues[i].pull = { number: 500, head, action: 'review', writer: 'A' }
    Object.assign(batch.jobs[i], { operation: 'review', pull: 500, head })
  }
  batch.newWork = newWork
  batch.claimed = ['work/9920', 'work/9349']
  const held = (plan: ReturnType<typeof planTeam>, number: number) => plan.held.find(h => h.number === number)?.reason
  return { batch, catalog, held }
}

test('a review goes to another worker while the writer keeps every file of the PR', () => {
  for (const intake of [0, 3]) {
    const { batch, catalog, held } = retained(intake)
    batch.jobs[2].scopes = ['work/9349']
    const plan = planTeam(batch, catalog, 2)
    assert.deepEqual(plan.choices.map(x => [x.number, x.worker]),
      intake ? [[9920, 'B'], [10102, 'A'], [10103, 'C']] : [[9920, 'B']])
    assert.deepEqual(plan.choices[0].scopes, ['work/9920'])
    assert.equal(held(plan, 9349), 'PR already selected')
    assert.equal(held(plan, 10101), 'overlapping work')
    assert.equal(held(plan, 10102), intake ? undefined : 'intake limit')
    assert.deepEqual(batch.claimed, ['work/9920', 'work/9349'])
  }
})

test('a reserved review holds every ticket of that PR and nothing else', () => {
  const { batch, catalog, held } = retained()
  batch.claimed.push('review-500')
  const plan = planTeam(batch, catalog, 2)
  assert.deepEqual(plan.choices.map(x => x.number), [10101, 10102, 10103])
  for (const number of [9920, 9349]) assert.equal(held(plan, number), 'review already reserved')
  // The head must not move under a reviewer, even if nobody holds the files.
  for (const i of [0, 1]) {
    batch.issues[i].pull!.action = 'repair'
    batch.jobs[i].operation = 'repair'
  }
  batch.claimed = ['review-500']
  batch.jobs[2].scopes = ['work/9349']
  const waiting = planTeam(batch, catalog, 2)
  assert.equal(held(waiting, 9920), 'review already reserved')
  assert.equal(held(waiting, 10101), 'overlapping work')
  batch.claimed = ['review-5001']
  assert.equal(planTeam(batch, catalog, 2).choices[0].number, 9920)
})

test('retained files still stop a repair, a moved head, an own review and conflicting observations', () => {
  const { batch, catalog, held } = retained(0)
  const changed = (edit: (b: Batch) => void) => {
    const copy = structuredClone(batch)
    edit(copy)
    const plan = planTeam(copy, catalog, 2)
    assert.deepEqual(plan.choices, [])
    return held(plan, 9920)
  }
  // The claim is on the linked ticket's file only.
  assert.equal(changed(b => { b.claimed = ['work/9349']; for (const i of [0, 1]) {
    b.issues[i].pull!.action = 'repair'
    b.jobs[i].operation = 'repair'
  } }), 'overlapping work')
  assert.equal(changed(b => { for (const i of [0, 1]) b.issues[i].pull!.head = 'd'.repeat(40) }), 'check PR status')
  assert.equal(changed(b => { b.issues[1].pull!.writer = 'B' }), 'check PR status')
  assert.equal(changed(b => { for (const i of [0, 1]) b.jobs[i].workers = ['A'] }), 'independent reviewer required')
  assert.equal(changed(b => { for (const i of [0, 1]) b.issues[i].clear = null }), 'unresolved hold')
})

test('two PRs that share a file can both get a reviewer, but a repair waits in either order', () => {
  const { batch, catalog, held } = retained(0)
  const pull = { number: 501, head: 'e'.repeat(40), action: 'review' as const, writer: 'A' }
  batch.issues[1].pull = pull
  Object.assign(batch.jobs[1], { pull: 501, head: pull.head, scopes: ['work/9920'] })
  assert.deepEqual(planTeam(batch, catalog, 2).choices.map(x => [x.number, x.worker]), [[9920, 'B'], [9349, 'C']])
  // #9920 ranks before #9349, so each case puts the repair on the other side of the review.
  for (const [repair, review] of [[1, 0], [0, 1]]) {
    const b = structuredClone(batch)
    b.issues[repair].pull!.action = 'repair'
    b.jobs[repair].operation = 'repair'
    const [write, read] = [b.jobs[repair], b.jobs[review]]
    for (const claimed of [[], ['review-' + read.pull]]) {
      const plan = planTeam({ ...b, claimed }, catalog, 2)
      assert.deepEqual(plan.choices.map(x => x.number), claimed.length ? [] : [read.number])
      assert.equal(held(plan, write.number), 'overlapping work')
    }
    // A held or unknown PR keeps its files too.
    b.issues[review].clear = null
    assert.equal(held(planTeam({ ...b, claimed: [] }, catalog, 2), write.number), 'overlapping work')
    write.scopes = ['work/other']
    assert.deepEqual(planTeam({ ...b, claimed: [] }, catalog, 2).choices.map(x => [x.number, x.worker]), [[write.number, 'A']])
  }
})

test('a file that looks like a reservation cannot stall work without a PR', () => {
  const { batch, catalog } = snapshot()
  batch.claimed = ['review-undefined', 'review-null']
  assert.equal(planTeam(batch, catalog, 2).choices.length, 3)
})

test('the real desk keeps the writer and one review of the same PR', t => {
  const dir = mkdtempSync(join(tmpdir(), 'maintainers-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { batch, catalog, held } = retained(0)
  const desk = openDesk(createDesk(join(dir, 'desk.sqlite'), 'R'), () => 2)
  const reserve = (op: string, holder: string, workKey: string, scopes: readonly string[]) => desk.reserve({
    action: 'acquire', repoId: 'R', op, holder, workKey, scopes, expectedGeneration: '0', ttlMs: 100,
    base: batch.revision, packetDigest: 'f'.repeat(64),
  })
  const writer = reserve('write', 'A', '9920', batch.claimed)
  assert.ok(typeof writer === 'object')
  const [choice] = planTeam({ ...batch, claimed: [...writer.scopes] }, catalog, 2).choices
  const key = 'review-' + choice.pull
  const review = reserve('review', choice.worker, key, [key])
  assert.ok(typeof review === 'object')
  assert.equal(desk.lookup('write')?.live, true)
  assert.equal(reserve('again', 'C', key, [key]), 'lost')
  const next = planTeam({ ...batch, claimed: [...writer.scopes, ...review.scopes] }, catalog, 2)
  assert.deepEqual(next.choices, [])
  assert.equal(held(next, 9920), 'review already reserved')
})
