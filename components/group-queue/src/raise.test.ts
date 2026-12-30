import assert from 'node:assert/strict'
import test from 'node:test'
import type { QueueReceipt } from './commit.ts'
import { raiseRepair, type RaiseRequest, type RaiseReview, type RaiseWriter } from './raise.ts'

type Transaction = Parameters<Parameters<RaiseWriter['transact']>[1]>[0]
type Saved = Parameters<Transaction['saveRaise']>[0]

const request: RaiseRequest = { project: 'P', actor: 'one', queue: 'main', key: 'failure' }
const review: RaiseReview = {
  project: 'P', queue: 'main', revision: 'r0', work: 'D', generation: 'd',
  repair: { state: 'open', key: 'failure', confirmed: true },
  atOpen: 'initial', explicit: 'initial', policy: 'allow', maxPlaces: 1, reason: 'Restore promised result',
}
const scope = (project: string, key: string) => JSON.stringify([project, key])

// A single serialized writer. The installed case covers rollback and reopening the store.
function host() {
  const saved = new Map<string, Saved>(), edits = new Map<string, QueueReceipt>()
  const state = {
    actor: 'one', grant: 'a', open: 'initial', explicit: 'initial', turn: 0,
    head: {
      queue: 'main', revision: 'r0', order: [...'AXBYCD'], holds: [] as string[],
      projects: { A: 'P', B: 'P', C: 'P', D: 'P', X: 'Q', Y: 'Q' },
      weights: { P: 1, Q: 2 }, weeklyBps: {}, accounts: [],
    } as NonNullable<ReturnType<Transaction['read']>>,
    review: {} as Partial<RaiseReview>, key: request.key,
  }
  const priorities = new Map(state.head.order.map(key => [key, { generation: key.toLowerCase(), decision: 'd' + key, setter: 'owner' + key }]))
  const tx: Transaction = {
    get actor() { return state.actor },
    get nextRevision() { return 'r' + (state.turn + 1) },
    allowed: () => true, grant: () => state.grant,
    read: () => state.head,
    priorities: (project, keys) => keys.map(work => ({ project, work, ...priorities.get(work)! })),
    review: () => ({
      ...review, atOpen: state.open, explicit: state.explicit, revision: state.head.revision, queue: state.head.queue,
      repair: { state: 'open', key: state.key, confirmed: true }, ...state.review,
    }),
    receipt: id => edits.get(id),
    effect: (project, key) => saved.get(scope(project, key)) ?? null,
    saveRaise: (effect, change) => {
      const id = scope(effect.project, effect.key)
      assert(!saved.has(id))
      saved.set(id, effect)
      if (!change) return
      const [privateId, doc, receipt] = change
      assert(!edits.has(privateId))
      edits.set(privateId, receipt)
      state.turn++
      state.head = { ...state.head, ...doc }
      for (const { work } of receipt.priority!.changes) {
        Object.assign(priorities.get(work)!, { setter: receipt.actor, decision: doc.revision })
      }
    },
  }
  const call = (overrides: Partial<RaiseRequest> = {}) => raiseRepair({
    ...request, key: state.key, actor: state.actor, queue: state.head.queue, ...overrides,
  }, { transact: (_, decide) => decide(tx) })
  return { state, tx, saved, edits, priorities, call }
}

test('A lost reply stays private through a login and queue change. Foreign slots, groups and shares survive', () => {
  const { state, edits, saved, call } = host()
  const groups = { revision: 'm0', names: { ux: 'Design' }, byWork: { A: 'ux' } }
  Object.assign(state.head, { groups, holds: ['A'] })
  const before = structuredClone(state.head)
  state.review.maxPlaces = 2
  assert.equal(call(), 'applied')
  assert.deepEqual(state.head, { ...before, revision: 'r1', order: [...'AXDYBC'] })
  const first = [...edits.values()][0]
  assert.deepEqual(first.priority?.demotions.map(n => n.recipient), ['ownerB', 'ownerC'])
  assert.ok(first.priorityDigest)
  assert.equal(first.priority?.reason, review.reason)
  state.actor = 'two'
  state.head.queue = 'other'
  assert.equal(call(), 'applied')
  state.grant = ''
  assert.equal(call(), 'denied')
  assert.deepEqual([edits.size, saved.size, state.turn], [1, 1, 1])
})

test('Refuse missing, stale, disputed and incomplete facts without consuming a raise', () => {
  const cases: Partial<RaiseReview>[] = [
    { generation: 'old' }, { work: 'X' }, { queue: 'other' }, { project: 'Q' }, { explicit: '' }, { atOpen: '' },
    { revision: 'old' }, { maxPlaces: 0 }, { maxPlaces: 1.5 }, { maxPlaces: Infinity }, { policy: 'hold' }, { reason: '' },
    { repair: { state: 'open', confirmed: true, key: 'previous' } }, { repair: { state: 'open', confirmed: false, key: 'failure' } },
    { repair: { state: 'restored' } }, { repair: { state: 'unknown' } }, { repair: { state: 'ended' } },
    { repair: { state: 'settled' } }, { repair: { state: 'unresolved' } },
  ]
  for (const input of cases) {
    const { state, call, saved } = host()
    state.review = input
    assert.notEqual(call(), 'applied')
    assert.equal(saved.size, 0)
    assert.equal(state.turn, 0)
    state.review = {}
    assert.equal(call(), 'applied')
  }
})

test('A group or hold in the affected span cannot be carried along or split', () => {
  for (const held of ['D', 'C']) {
    const { state, call, saved } = host()
    state.head.holds = [held]
    assert.equal(call(), 'held')
    state.head.holds = []
    state.head.groups = { revision: 'g1', names: { one: 'first' }, byWork: { [held]: 'one' } }
    assert.equal(call(), 'conflict')
    assert.equal(saved.size, 0)
    delete state.head.groups
    assert.equal(call(), 'applied')
  }
})

test('Recheck grants throughout and never turn another edit receipt into an effect', () => {
  for (const when of ['before', 'effect', 'review', 'head', 'first', 'last', 'receipt']) {
    const { state, call, tx, saved } = host()
    const withdraw = () => { state.grant = 'replacement' }
    if (when === 'before') tx.allowed = () => false
    if (when === 'effect') tx.effect = (project, key) => { withdraw(); return { project, key, outcome: 'applied' } }
    if (when === 'review') tx.review = () => { withdraw(); return review }
    if (when === 'head') tx.read = () => { withdraw(); return state.head }
    if (when === 'receipt') tx.receipt = () => { withdraw(); return undefined }
    const rows = tx.priorities!
    let calls = 0
    tx.priorities = (...args) => {
      calls++
      if (when === 'first' && calls === 1 || when === 'last' && calls === 2) withdraw()
      return rows(...args)
    }
    assert.equal(call(), 'denied', when)
    assert.deepEqual([saved.size, state.turn], [0, 0])
  }
})

test('An ambiguous receipt, unknown history or changed decision cannot become an increase', () => {
  const failed: Partial<Transaction>[] = [
    { review: () => undefined }, { priorities: () => [] }, { priorities: undefined },
    { effect: () => undefined }, { effect: () => ({ project: 'Q', key: request.key, outcome: 'applied' }) },
    { receipt: () => ({ ...request, revision: 'r4', digest: 'other' }) },
  ]
  for (const patch of failed) {
    const { call, tx, saved } = host()
    Object.assign(tx, patch)
    assert.notEqual(call(), 'applied')
    assert.equal(saved.size, 0)
  }
  const { tx, call, saved } = host(), rows = tx.priorities!
  let queried = false
  tx.priorities = (...args) => {
    const values = rows(...args)!
    if (queried) return values.map(row => ({ ...row, decision: 'changed' }))
    queried = true
    return values
  }
  assert.equal(call(), 'conflict')
  assert.equal(saved.size, 0)
})

test('An existing instruction wins. Rank zero consumes the increase even if other work passes later', () => {
  const { state, call, edits } = host()
  state.review.policy = 'ordered'
  assert.equal(call(), 'superseded')
  state.review = {}
  assert.equal(call(), 'superseded')
  state.key = 'later failure'
  state.head.order = [...'DXAYBC']
  assert.equal(call(), 'applied')
  state.head.order = [...'AXDYBC']
  state.actor = 'two'
  assert.equal(call(), 'applied')
  assert.equal(edits.size, 0)
  state.key = 'third failure'
  assert.equal(call(), 'applied')
  assert.deepEqual(state.head.order, [...'DXAYBC'])
})

// A scalar rank and one opportunity per occurrence. No keys, private receipts or decision stamps.
function replay(events: string[]) {
  const { state, call, priorities, saved } = host()
  let rank = 3, held = false, ordered = false, consumed = false, effects = 0
  for (const [i, event] of events.entries()) {
    const label = events.slice(0, i + 1).join(' ')
    if (event === 'hold' || event === 'release') {
      held = event === 'hold'
      state.head.holds = held ? ['D'] : []
    } else if (event === 'new') {
      state.key = 'new' + i
      state.open = state.explicit
      ordered = consumed = false
    } else if (event === 'first' || event === 'last' || event === 'neighbour') {
      const order = [...'ABC']
      if (event === 'neighbour') {
        rank = Math.min(3, rank + 1)
      } else {
        ordered = true
        state.explicit = 'directive' + i
        rank = event === 'first' ? 0 : 3
      }
      priorities.get('D')!.decision = 'edit' + i
      order.splice(rank, 0, 'D')
      state.head.order = [order[0], 'X', order[1], 'Y', order[2], order[3]]
    } else {
      state.actor = event
      if (!consumed && !held) {
        if (!ordered) rank = Math.max(0, rank - 1)
        consumed = true
        effects++
      }
      call()
      assert.equal(saved.size, effects, label)
    }
    const actual = state.head.order.filter(k => state.head.projects[k] === 'P').indexOf('D')
    assert.equal(actual, rank, label)
  }
}

test('Both logins agree with the rank rule after each prefix of all four-event histories', () => {
  const events = ['one', 'two', 'new', 'first', 'last', 'hold', 'release', 'neighbour']
  for (const a of events) for (const b of events) for (const c of events) for (const d of events) replay([a, b, c, d])
})

test('A matching occurrence key in another project cannot spend this increase', () => {
  const { call, saved, state } = host()
  saved.set(scope('Q', request.key), { key: request.key, project: 'Q', outcome: 'superseded' })
  assert.equal(call(), 'applied')
  assert.deepEqual(state.head.order, [...'AXBYDC'])
  assert.equal(saved.size, 2)
  assert.equal(saved.get(scope('Q', request.key))?.outcome, 'superseded')
})
