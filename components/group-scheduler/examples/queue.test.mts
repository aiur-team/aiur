import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import nodeTest, { type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { createDesk, openDesk, type Location } from '../../work-claims/examples/desk.mts'
import { originals, type Batch, type Job } from './maintainers.mts'
import { type QueuePage, readQueue } from './queue.mts'
import { prepareTeam, reserveSelected, type Host, type Step } from './team.mts'

const base = 'a'.repeat(40)
// The race below starts this file again as one lead. That process registers no tests.
const lone = process.argv[2] === 'lead'
const test: typeof nodeTest = lone ? Object.assign(async () => {}, nodeTest) : nodeTest

function page(order: number[], more: Partial<QueuePage> = {}): QueuePage {
  return {
    queue: 'aiur/v1', project: 'aiur', base, revision: 'q1', order: order.map(String), holds: [], dependencies: {}, conflicts: [],
    priorities: Object.fromEntries(order.map(n => [n, 1])), claims: [], ...more,
  }
}

type Setup = { order: number[], more?: Partial<QueuePage>, workers?: string[], edit?: (batch: Batch) => void, catalog?: Parameters<typeof prepareTeam>[1] }

// The desk and the lock are real. The queue page, GitHub facts, packets and workers are fixtures.
function lead(location: Location, { order, more, workers = ['one'], edit, catalog = [] }: Setup) {
  const batch: Batch = {
    revision: base, observedMs: 1, validUntilMs: 1000, newWork: workers.length, checked: [], claimed: [], queue: page(order, more),
    issues: order.map(number => ({ number, id: 'id-' + number, updated: 'r1', open: true, clear: true, pull: null })),
    jobs: order.map(number => ({
      number, id: 'id-' + number, updated: 'r1', original: null, operation: 'code', workers, needs: [], scopes: ['src/' + number],
    })),
    offers: workers.map(optionId => ({
      gateway: 'local', optionId, budget: optionId, sampleId: 's', slots: 1, observedMs: 1, validUntilMs: 1000, capabilities: ['code', 'review'],
      binding: { service: 'peer', tenantRef: 'team', projectRef: 'aiur', connectionRevision: base },
    })),
  }
  edit?.(batch)
  const steps = new Map<number, Step>(order.map(n => [n, {
    op: workers[0] + '-' + n, expectedGeneration: '0', ttlMs: 500, branch: 'aiur/' + n, scope: 'One change', stop: 'Stop on drift',
    check: 'Run it', languages: ['typescript'],
  }]))
  const desk = openDesk(location, () => 10)
  const host: Host = {
    desk, repoId: 'repo', now: () => 10, current: () => true,
    queue: async () => structuredClone({ ...batch.queue!, claims: [...batch.queue!.claims, ...reserved(location)] }),
    exclusive: decide => exclusive(location, decide),
    instructions(input) {
      const text = JSON.stringify(input)
      return text + '\n\nPacket · sha256 ' + createHash('sha256').update(text).digest('hex')
    },
    workspace: async (job, _, branch) => ({ base: job.head ?? job.base, path: '/fixture/' + job.number, branch, ready: true }),
    publish: async () => true, verify: async () => true,
  }
  const run = async () => {
    const { ready, held } = await prepareTeam(batch, catalog, steps, host)
    return { picked: ready.map(row => row.input.followUp), why: Object.fromEntries(held.map(row => [row.number, row.reason])) }
  }
  return { batch, steps, host, desk, run }
}

// Every test operation is one of these, so a lookup finds all claims.
function reserved(location: Location) {
  const desk = openDesk(location, () => 10)
  return ['one', 'two', 'other'].flatMap(worker => [11, 12, 13, 14, 15].flatMap(n => {
    const row = desk.lookup(worker + '-' + n)
    return row && row.status !== 'released' ? [{ issue: n, files: row.assignment.scopes }] : []
  }))
}

async function exclusive<T>({ file }: Location, decide: () => Promise<T>) {
  const db = new DatabaseSync(file + '.lock', { timeout: 20 })
  try {
    for (;;) {
      try { db.exec('BEGIN EXCLUSIVE'); break } catch (error) {
        if ((error as { errcode?: number }).errcode !== 5) throw error
        await new Promise(wait => setTimeout(wait, 5))
      }
    }
    return await decide()
  } finally { db.close() }
}

function setup(t: TestContext, options: Setup) {
  const home = mkdtempSync(join(tmpdir(), 'queue-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const location = createDesk(join(home, 'desk.sqlite'), 'repo')
  return { ...lead(location, options), location }
}

test('a ticket without an original needs the lead’s own instructions and reserves nothing before', async t => {
  const { run, host, desk } = setup(t, { order: [11] })
  const { instructions } = host
  delete host.instructions
  assert.deepEqual(await run(), { picked: [], why: { 11: 'supply instructions' } })
  assert.equal(desk.lookup('one-11'), undefined)
  host.instructions = instructions
  assert.deepEqual((await run()).picked, [11])
})

test('the queue ranks two follow-ups of one original, whatever the rollout order or arrival says', async t => {
  const rows = [9001, 9002].map(tracker => ({ rank: tracker, t: { id: 'T' + tracker, tracker, component: 'x', depends_on: [] } }))
  for (const rollout of [rows, rows.toReversed().map((row, i) => ({ ...row, rank: i }))]) {
    for (const reversed of [false, true]) {
      const { run } = setup(t, {
        order: [14, 12, 11, 13], catalog: originals(rollout, () => false),
        edit(batch) {
          // 11 and 14 share an original. 14 is first in the queue and has the higher number.
          for (const job of batch.jobs) job.original = job.number === 12 ? 9001 : 9002
          if (reversed) for (const list of [batch.jobs, batch.issues]) list.reverse()
        },
      })
      assert.deepEqual((await run()).picked, [14])
    }
  }
})

test('the same ticket goes to any worker with the same permission', async t => {
  for (const worker of ['one', 'two']) assert.deepEqual((await setup(t, { order: [12, 11], workers: [worker] }).run()).picked, [12])
})

test('a hold, an open prerequisite, a claim, a shared file and a pair each stop only their own ticket', async t => {
  const cases: [Partial<QueuePage>, string, ((batch: Batch) => void)?][] = [
    [{ holds: ['11'] }, 'held in the queue'],
    [{ dependencies: { 11: [13] } }, 'waiting for #13'],
    [{ claims: [{ issue: 11, files: ['src/old'] }] }, 'already claimed'],
    [{ claims: [{ issue: 99, files: ['src/11'] }] }, 'overlapping work'],
    [{ conflicts: [['13', '11']], claims: [{ issue: 13, files: ['src/13'] }] }, 'must follow #13'],
    // The claim is gone but its PR is still open.
    [{ conflicts: [['11', '13']] }, 'must follow #13', batch => {
      batch.issues[2].pull = { number: 50, head: base, action: null, writer: 'two' }
    }],
  ]
  for (const [more, reason, edit] of cases) {
    const { picked, why } = await setup(t, { order: [11, 12, 13], more, edit }).run()
    assert.deepEqual(picked, [12], reason)
    assert.equal(why[11], reason)
  }
})

test('a checked prerequisite that the queue still lists stays open', async t => {
  const { run } = setup(t, { order: [11, 12], more: { dependencies: { 12: [11] } }, edit: batch => {
    batch.checked = [11]
    batch.jobs[0].workers = []
    batch.issues.shift()
  } })
  assert.deepEqual((await run()).picked, [])
})

test('an original is provenance and no prerequisite, but its exclusion still counts', async t => {
  const edit = (batch: Batch) => { batch.jobs[0].original = 9001 }
  assert.deepEqual((await setup(t, { order: [11, 12], edit, catalog: [{ original: 9001, needs: [] }] }).run()).picked, [11])
  const excluded = await setup(t, { order: [11, 12], edit, catalog: [{ original: 9001, needs: [], excluded: true }] }).run()
  assert.deepEqual([excluded.picked, excluded.why[11]], [[12], 'outside current order'])
  const unproven = await setup(t, { order: [11, 12], edit, catalog: [{ original: 9001, needs: [9000] }] }).run()
  assert.deepEqual([unproven.picked, unproven.why[11]], [[12], 'waiting for #9000'])
})

test('a pair never starts together in one pass', async t => {
  const { run } = setup(t, { order: [11, 12, 13], workers: ['one', 'two'], more: { conflicts: [['11', '12']] } })
  const { picked, why } = await run()
  assert.deepEqual(picked, [11, 13])
  assert.equal(why[12], 'must follow #11')
})

test('a queue hold and the own claim do not stop a review or a repair of the open PR', async t => {
  for (const operation of ['review', 'repair'] as const) {
    const { run } = setup(t, {
      order: [11, 12], more: { holds: ['11'], conflicts: [['11', '12']], claims: [{ issue: 11, files: ['src/11'] },
        // Someone else holds a file of this PR. Only a write has to wait for that.
        ...operation === 'review' ? [{ issue: 99, files: ['src/11'] }] : []] },
      edit(batch) {
        const head = 'd'.repeat(40)
        batch.issues[0].pull = { number: 50, head, action: operation, writer: operation === 'repair' ? 'one' : 'two' }
        Object.assign(batch.jobs[0], { operation, pull: 50, head })
      },
    })
    assert.deepEqual((await run()).picked, [11], operation)
  }
})

test('a ticket without a job stops later new work, and an explicit empty job does not', async t => {
  const drop = setup(t, { order: [11, 12, 13], edit: batch => { batch.jobs.splice(1, 1); batch.jobs[0].workers = [] } })
  const { picked, why } = await drop.run()
  assert.deepEqual(picked, [])
  assert.deepEqual([why[12], why[13]], ['missing job', 'missing job for #12'])
  assert.deepEqual((await setup(t, { order: [11, 12], edit: batch => { batch.jobs[0].workers = [] } }).run()).picked, [12])
  assert.deepEqual((await setup(t, { order: [11, 12], edit: batch => { batch.jobs.splice(0, 1) }, more: { holds: ['11'] } }).run()).picked, [12])
})

test('an incomplete page or one for another commit starts nothing', async t => {
  const good = page([11, 12])
  assert.ok(readQueue(good, base))
  const broken: Partial<Record<keyof QueuePage, unknown>>[] = [
    { base: 'b'.repeat(40) }, { revision: '' }, { order: ['11', '11'] }, { order: ['011', '12'] }, { holds: ['13'] }, { holds: undefined },
    { priorities: { 11: 2, 12: 1 } }, { priorities: { 11: 1 } }, { dependencies: { 11: [13] } }, { dependencies: { 11: [12], 12: [11] } },
    { conflicts: [['11', '13']] }, { conflicts: [['11', '11']] }, { claims: undefined }, { claims: [{ issue: 11, files: [] }] }, { claims: [null] },
  ]
  for (const change of broken) {
    const bad = { ...good, ...change } as unknown as QueuePage
    assert.equal(readQueue(bad, base), undefined, JSON.stringify(change))
    const { batch, run } = setup(t, { order: [11, 12] })
    batch.queue = bad
    assert.deepEqual(await run(), { picked: [], why: { 11: 'refresh queue', 12: 'refresh queue' } })
  }
  const { host, run, desk } = setup(t, { order: [11, 12] })
  host.queue = async () => { throw Error('offline') }
  assert.equal((await run()).why[11], 'refresh queue')
  assert.equal(desk.lookup('one-11'), undefined)
})

const link = (issue: number) => 'https://github.com/aiur-team/aiur/issues/' + issue + '#issuecomment-1'
const entry = (issue: number, more: object = {}) => ({
  title: 'Title ' + issue, outcome: 'Outcome ' + issue, question: 'Question ' + issue + '?', offered: true, holds: [], needs: {},
  files: ['components/x/' + issue + '.ts'], ...more,
})
const shown = (issue: number) => ({ title: 'Title ' + issue, outcome: 'Outcome ' + issue, question: 'Question ' + issue + '?' })

test('every worker reads what the page says about a ticket, also one that it cannot start', () => {
  const queue = readQueue(page([10431, 11, 12, 13], { holds: ['10431', '11'], donations: {
    10431: entry(10431, { files: [], holds: ['Awaiting exact return files'], reports: [link(10431)] }),
    11: entry(11, { files: ['scripts/ci/run.mts'] }), 12: entry(12), 99: entry(99),
  } }), base)!
  assert.deepEqual(queue.description(10431), { ...shown(10431), reports: [link(10431)] })
  assert.equal(queue.stops(10431, [], 'code'), 'held in the queue')
  // Only the project may write the file of 11. Its text is there for both kinds of worker.
  assert.deepEqual([11, 12].map(queue.description), [shown(11), shown(12)])
  // 13 has no entry. 99 has one but no place in this order.
  assert.deepEqual([13, 99].map(queue.description), [undefined, undefined])
})

test('an unreadable field is left out and hides no other field or ticket', () => {
  const cases: [unknown, unknown][] = [
    [{ title: 'Title 11' }, { title: 'Title 11' }],
    [entry(11, { title: ' ', outcome: 7 }), { question: 'Question 11?' }],
    [entry(11, { question: 'One\nTwo' }), { title: 'Title 11', outcome: 'Outcome 11' }],
    [entry(11, { question: 'x'.repeat(601) }), { title: 'Title 11', outcome: 'Outcome 11' }],
    [entry(11, { reports: link(11) }), shown(11)],
    [entry(11, { reports: [] }), shown(11)],
    [entry(11, { reports: [null, 'https://example.com/1', 'https://github.com/a b', link(11)] }), { ...shown(11), reports: [link(11)] }],
    [{ reports: [link(11)] }, { reports: [link(11)] }],
    [{ offered: true }, undefined], [null, undefined], ['Title 11', undefined], [[entry(11)], undefined],
  ]
  for (const [given, expected] of cases) {
    const queue = readQueue(page([11, 12], { donations: { 11: given, 12: entry(12) } }), base)!
    assert.deepEqual([11, 12].map(queue.description), [expected, shown(12)], JSON.stringify(given))
  }
})

test('a description stays that of the revision that was read, and a stale page gives none', () => {
  const reports = [link(11)], row = entry(11, { reports }), donations: Record<string, unknown> = { 11: row }
  const source = page([11, 12], { donations })
  const queue = readQueue(source, base)!
  Object.assign(row, { title: 'Changed' })
  reports.push(link(12))
  donations[12] = entry(12)
  assert.deepEqual([11, 12].map(queue.description), [{ ...shown(11), reports: [link(11)] }, undefined])
  // One reader cannot change it for the next.
  assert.throws(() => Object.assign(queue.description(11)!, { title: 'Changed' }), TypeError)
  assert.throws(() => (queue.description(11)!.reports as string[]).push(link(12)), TypeError)
  const next = readQueue({ ...source, revision: 'q2' }, base)!
  assert.deepEqual([next.revision, next.description(11)?.title, queue.revision, queue.description(11)?.title], ['q2', 'Changed', 'q1', 'Title 11'])
  assert.equal(readQueue(source, 'b'.repeat(40)), undefined)
})

test('a description changes no order, position, stop, pair, claim or start', async t => {
  const order = [11, 12, 13, 14, 15], files = ['src/11', 'src/12', 'src/13', 'src/14', 'src/15']
  const more: Partial<QueuePage> = {
    holds: ['11'], dependencies: { 12: [15] }, conflicts: [['13', '14']], claims: [{ issue: 13, files: ['src/13'] }, { issue: 99, files: ['src/9'] }],
  }
  const facts = (donations?: unknown) => {
    const queue = readQueue(page(order, { ...more, donations } as Partial<QueuePage>), base)!
    return [queue.revision, queue.order, [...order, 99].map(n => [queue.position(n), queue.needs(n), queue.partners(n),
      (['code', 'repair', 'review'] as const).flatMap(operation => files.map(file => [queue.stops(n, [file], operation), queue.busy(n, [file], operation)]))])]
  }
  const all = (change: object) => Object.fromEntries([...order, 99].map(n => [n, entry(n, change)]))
  const plain = await setup(t, { order, more }).run()
  assert.deepEqual(plain.picked, [15])
  // The entries claim the opposite of the page, lack everything or are no entries at all.
  for (const donations of [all({ offered: true, holds: [], needs: {} }), all({ offered: false, holds: ['Stop'], priority: 1 }), {}, null, [], 'none', { 11: null, 15: 7 }]) {
    assert.deepEqual(facts(donations), facts(), JSON.stringify(donations))
    assert.deepEqual(await setup(t, { order, more: { ...more, donations } as Partial<QueuePage> }).run(), plain)
  }
})

test('a page that changes before the reservation asks for a new plan only if another job comes first', async t => {
  const { batch, host, run, desk } = setup(t, { order: [11, 12] })
  let next = page([12, 11], { revision: 'q2' })
  host.queue = async () => next
  assert.deepEqual(await run(), { picked: [], why: { 11: 'refresh queue', 12: 'intake limit' } })
  for (const n of [11, 12]) assert.equal(desk.lookup('one-' + n), undefined)
  batch.queue = next
  next = page([12, 11], { revision: 'q3' })
  assert.deepEqual((await run()).picked, [12])
  // A later priority change cannot move a confirmed writer.
  next = page([11, 12], { revision: 'q4' })
  assert.equal(desk.lookup('one-12')?.live, true)
})

test('a pair that appears between two reservations of one pass starts only the first', async t => {
  const conflicts: QueuePage['conflicts'] = [['11', '12']]
  const cases: [QueuePage, number[]][] = [
    [page([11, 12], { revision: 'q2' }), [11, 12]],
    [page([12, 11], { revision: 'q2', conflicts }), [11]],
    // The new plan no longer contains 11, but its writer is real.
    [page([11, 12], { revision: 'q2', conflicts, holds: ['11'] }), [11]],
  ]
  for (const [next, expected] of cases) {
    const { batch, host, run, desk, location } = setup(t, { order: [11, 12], workers: ['one', 'two'], edit: batch => {
      for (const [i, job] of batch.jobs.entries()) job.workers = [batch.offers[i].optionId]
    } })
    host.queue = async () => ({ ...desk.lookup('one-11') ? next : batch.queue!, claims: reserved(location) })
    const { picked, why } = await run()
    assert.deepEqual(picked, expected)
    assert.deepEqual(reserved(location).map(claim => claim.issue), expected)
    if (expected.length === 1) assert.equal(why[12], 'refresh queue')
  }
})

test('a replay returns the confirmed reservation after the order changed', async t => {
  const { host, desk } = setup(t, { order: [11, 12] })
  const task = {
    action: 'acquire' as const, repoId: 'repo', op: 'one-11', holder: 'one', workKey: '11', scopes: ['src/11'], base,
    expectedGeneration: '0', ttlMs: 100, packetDigest: 'f'.repeat(64),
  }
  const first = await reserveSelected(task, host, () => undefined)
  assert.equal(typeof first, 'object')
  assert.deepEqual(await reserveSelected(task, host, () => 'refresh queue'), first)
  assert.equal(await reserveSelected({ ...task, scopes: ['src/12'] }, host, () => undefined), 'conflict')
  assert.equal(await reserveSelected({ ...task, op: 'two-11' }, host, () => 'refresh queue'), 'refresh queue')
  assert.equal(desk.lookup('two-11'), undefined)
})

test('two lead processes never confirm one ticket twice or both tickets of a pair', { timeout: 60_000 }, async t => {
  for (const pair of [false, true]) for (let round = 0; round < 4; round++) {
    const { location } = setup(t, { order: [11, 12] })
    const start = Date.now() + 700
    const results = await Promise.all(['one', 'two'].map(worker => promisify(execFile)(process.execPath,
      [import.meta.filename, 'lead', JSON.stringify([location, worker, pair, start])], { timeout: 20_000 })))
    const picked = results.flatMap(({ stdout }) => JSON.parse(stdout).picked)
    assert.equal(picked.length, 1, results.map(r => r.stdout).join(' '))
    if (!pair) assert.equal(picked[0], 11)
    assert.deepEqual(reserved(location).map(claim => claim.issue), picked)
  }
})

/** One lead in its own process. Both plan before either reserves. */
async function race(location: Location, worker: string, pair: boolean, start: number) {
  const { host, run } = lead(location, {
    order: [11, 12], workers: [worker], more: pair ? { conflicts: [['11', '12']] } : {},
    // In the pair case each process may take only its own ticket, so the desk alone would let both in.
    edit: batch => { if (pair) batch.jobs[worker === 'one' ? 1 : 0].workers = [] },
  })
  // Keep the time between reading and reserving open, so that only the lock can close it.
  const { exclusive, queue } = host
  host.queue = async () => {
    const read = await queue()
    await new Promise(wait => setTimeout(wait, 100))
    return read
  }
  host.exclusive = async decide => {
    await new Promise(wait => setTimeout(wait, Math.max(0, start - Date.now())))
    return exclusive(decide)
  }
  return run()
}

if (lone) {
  const [location, worker, pair, start] = JSON.parse(process.argv[3])
  process.stdout.write(JSON.stringify(await race(location, worker, pair, start)))
}
