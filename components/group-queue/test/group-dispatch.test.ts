// V0 equal-priority 2/5/5 fixture at be8676b3. The owner stores, gateway observations and clock are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { place, type Task } from '../../group-scheduler/src/place.ts'
import { rankWork } from '../../group-scheduler/src/service.ts'
import { rankHosts } from '../../group-scheduler/src/targets.ts'
import { decide, type Snapshot } from '../../group-tickets/src/decide.ts'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import { commitQueue, type QueueWriter } from '../src/commit.ts'
import { previewGroupMove, readQueueGroups, type QueueStore } from '../src/queue.ts'

type Head = NonNullable<ReturnType<QueueStore['read']>>
const batch = [['1', '2'], ['3', '4', '5', '6', '7'], ['8', '9', '10', '11', '12']]
const order = batch.flat()
const initial: Head = {
  queue: 'repo', revision: 'r1', order, holds: [], accounts: [], weeklyBps: {}, weights: { game: 1 },
  projects: Object.fromEntries(order.map(key => [key, 'game'])),
  groups: {
    revision: 'm1', names: { a: 'Art', b: 'Build', c: 'Controls' },
    byWork: Object.fromEntries(batch.flatMap((keys, index) => keys.map(key => [key, 'abc'[index]]))),
  },
}

function ticket(work: string, owned: boolean, review: boolean) {
  const evidence: Snapshot['evidence'] = {
    complete: true, closed: false, confirmedLaunch: review, attempt: review ? 'waiting' : 'none',
    owner: owned ? 'other' : review ? 'self' : 'free', ready: true, automatic: true, granted: true,
    competingOffer: false, labels: [], children: [], proof: null,
    steps: [{ id: 'write', prerequisiteCoverage: 'complete', prerequisites: [] }],
    prs: review ? [{ id: 'pr-' + work, head: 'change', base: 'main', state: 'review' }] : [],
  }
  return decide({ scope: 'repo', ref: work, generation: '1', revision: 'ticket', atMs: 1, evidence })
}

function fill(head: Head, review: string[] = []) {
  const { queue, revision, holds } = head
  const read = readQueueGroups({ queue, expected: revision, project: 'game' }, { allowed: () => true, read: () => head })
  assert.ok(typeof read === 'object')
  const pool: RepositoryState = { leases: new Map(), receipts: new Map() }
  const target = { gateway: 'desk', optionId: 'local', binding: { host: 'lab', instance: 'one', boot: 'today' } }
  for (let slots = 6; slots > 0; slots--) {
    const tasks: Task[] = read.order.map((work, index) => ({
      work, initiative: 'game', urgency: 1, order: index, requires: ['build'],
      eligible: !holds.includes(work) && ticket(work, pool.leases.has(work), review.includes(work)).action === 'start',
      routes: [{ ...target, funded: true, fit: 'yes' }],
    }))
    const result = place({
      revision, atMs: 1, tasks, rankHosts,
      offers: [{ ...target, slots, observedMs: 1, validUntilMs: 50, capabilities: ['build'], budget: 'desk', sampleId: 'one' }],
      rankWork: eligible => rankWork(eligible, {
        initiatives: { game: { weight: head.weights.game, slotMs: '0', occupied: pool.leases.size } },
      }),
    })
    assert.ok(result.work)
    const take = (holder: string) => claim({
      repoId: 'repo', workKey: result.work!, holder, action: 'acquire', ttlMs: 20,
      scopes: ['ticket/' + result.work], expectedGeneration: '0', op: holder + '-' + slots,
    }, { transact: (_, decide) => decide(pool, 1) })
    assert.equal(typeof take('first'), 'object')
    assert.equal(typeof take('second'), 'string')
  }
  return [...pool.leases.keys()]
}

test('six equal-priority places across groups of two, five and five. Paused or reviewing heads leave no empty place', () => {
  assert.deepEqual(fill(initial), ['1', '2', '3', '4', '5', '6'])
  assert.deepEqual(fill({ ...initial, holds: batch[0] }), ['3', '4', '5', '6', '7', '8'])
  assert.deepEqual(fill(initial, batch[0]), ['3', '4', '5', '6', '7', '8'])
})

test('rank changes only after an accepted move. The group never bypasses individual eligibility', () => {
  let head = initial
  const store = { allowed: () => true, read: () => head }
  const writer: QueueWriter = {
    transact: (_, decide) => decide({
      ...store, actor: 'editor', nextRevision: 'r2', receipt: () => undefined,
      save: (_, document) => { head = { ...head, ...document } },
    }),
  }
  const move = previewGroupMove({
    queue: 'repo', expected: 'r1', project: 'game', key: 'first', membership: 'm1', id: 'c', before: '1',
  }, store)
  assert.ok(typeof move === 'object')
  assert.deepEqual(fill(head), ['1', '2', '3', '4', '5', '6'])
  assert.equal(typeof commitQueue({ ...move, actor: 'editor', preview: false }, writer), 'object')
  assert.deepEqual(fill(head), ['8', '9', '10', '11', '12', '1'])
  assert.deepEqual(fill({ ...head, holds: ['9'] }, ['11']), ['8', '10', '12', '1', '2', '3'])
})
