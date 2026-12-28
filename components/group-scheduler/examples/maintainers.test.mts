import assert from 'node:assert/strict'
import test from 'node:test'
import { originals, planTeam, type Batch, type Job } from './maintainers.mts'

test('keep canonical ranks and dependencies, including unavailable prerequisites', () => {
  const rows = [
    { rank: 7, t: { id: 'A', tracker: 9061, component: 'runner', depends_on: [] } },
    { rank: 8, t: { id: 'B', tracker: 9062, component: 'runner', depends_on: ['A'] } },
    { rank: 9, t: { id: 'C', tracker: 9063, component: 'paused', depends_on: ['B'] } },
  ]
  assert.deepEqual(originals(rows, c => c === 'paused'), [
    { original: 9061, order: 7, needs: [] },
    { original: 9062, order: 8, needs: [9061] },
    { original: 9063, order: 9, needs: [9062], excluded: true },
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
    claimed: [], checked: [9087,9131,9061,9062,9172,9085,9086,9068,9130],
  }
  const catalog = [
    { original: 9062, order: 2, needs: [9061] },
    { original: 9087, order: 67, needs: [9085,9086,9068] },
    { original: 9131, order: 111, needs: [9130] },
    { original: 9172, order: 209, needs: [] },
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
