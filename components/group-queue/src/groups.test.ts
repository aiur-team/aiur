import assert from 'node:assert/strict'
import test from 'node:test'
import { commitQueue, type QueueCommit, type QueueReceipt, type QueueWriter } from './commit.ts'
import * as queue from './queue.ts'
import type { QueueStore } from './queue.ts'

type Head = NonNullable<ReturnType<QueueStore['read']>>
const a = ['1','2'], b = ['3','4','5','6','7'], c = ['8','9','10','11','12']
const groups = {
  revision: 'm1', names: { a: 'Alpha', b: 'Bravo', c: 'Charlie' },
  byWork: Object.fromEntries([a,b,c].flatMap((keys,i) => keys.map(work => [work, 'abc'[i]]))),
}
const order = [...a, ...b, ...c]
const doc = {
  queue: 'main', order, holds: ['5','10'], weights: { app: 4 }, weeklyBps: { plan: { app: 7000 } },
}
const initial = {
  ...doc, revision: 'r1', groups,
  projects: Object.fromEntries(order.map(key => [key, 'app'])),
  accounts: [{ alias: 'plan', provider: 'one', accountRef: 'pool' }],
}
const scope = { queue: 'main', expected: 'r1', project: 'app' }
const request = { ...scope, key: 'k', id: 'c', membership: 'm1', before: a[0] }

function owner(head: Head = structuredClone(initial)) {
  const receipts = new Map<string, QueueReceipt>()
  const state = { head, allowed: true, reads: 0, stores: 0 }
  const store: QueueStore = {
    allowed: id => state.allowed && id === 'main',
    read() { state.reads++; return state.head },
  }
  const writer: QueueWriter = {
    transact(_, decide) {
      return decide({
        ...store, actor: 'editor', nextRevision: 'r' + (state.stores + 2),
        receipt: id => receipts.get(id),
        save(id, next, receipt) {
          state.head = { ...state.head, ...structuredClone(next) }
          receipts.set(id, receipt)
          state.stores++
        },
      })
    },
  }
  return { state, store, writer }
}

function reviewed(edit: ReturnType<typeof queue.previewGroupMove>): QueueCommit {
  assert.ok(typeof edit === 'object', String(edit))
  return { ...edit, preview: false, actor: 'editor' }
}

test('an ordinary order change cannot split a named queue group', () => {
  const { state, writer } = owner()
  const edit: QueueCommit = {
    ...doc, actor: 'editor', key: 'cut', expected: scope.expected, preview: false, change: 'order',
    order: ['1', ...b, '2', ...c],
  }
  assert.equal(commitQueue(edit, writer), 'invalid')
  assert.deepEqual(state.head, initial)
  assert.equal(state.stores, 0)
})

test('one checked move uses the same owner and repeats its receipt without another read', () => {
  const { state, store, writer } = owner()
  const edit = reviewed(queue.previewGroupMove(request, store))
  assert.deepEqual(edit.order, [...c, ...a, ...b])
  assert.deepEqual(state.head, initial)
  const reply = commitQueue(edit, writer)
  assert.ok(typeof reply === 'object')
  assert.equal(reply.revision, 'r2')
  assert.deepEqual(state.head, { ...initial, revision: 'r2', order: [...c, ...a, ...b] })
  const before = state.reads
  assert.deepEqual(commitQueue(edit, writer), reply)
  assert.equal(state.reads, before)
  assert.equal(state.stores, 1)
  assert.deepEqual(queue.readQueueGroups({ ...scope, expected: 'r2' }, store), {
    queue: 'main', project: 'app', revision: 'r2', membership: 'm1',
    order: [...c, ...a, ...b],
    groups: [
      { id: 'c', name: 'Charlie', members: c, held: ['10'] },
      { id: 'a', name: 'Alpha', members: a, held: [] },
      { id: 'b', name: 'Bravo', members: b, held: ['5'] },
    ],
  })
})

test('membership edits stamp a fresh revision and leave order alone, including flat compatibility', () => {
  const { state, writer, store } = owner({ ...initial, groups: undefined })
  const set: QueueCommit = {
    ...doc, change: 'groups', groups: { ...groups, revision: 'r1' }, key: 'add', expected: 'r1',
    actor: 'editor', preview: false,
  }
  assert.equal(queue.previewGroupMove(request, store), 'conflict')
  const empty = queue.readQueueGroups(scope, store)
  assert.ok(typeof empty === 'object')
  assert.deepEqual([empty.membership, empty.groups], [null, []])
  assert.ok(typeof commitQueue(set, writer) === 'object')
  assert.deepEqual(state.head, { ...initial, groups: { ...groups, revision: 'r2' }, revision: 'r2' })

  const old = reviewed(queue.previewGroupMove({ ...request, membership: 'r2', expected: 'r2' }, store))
  const remove = {
    ...set, expected: 'r2', key: 'remove',
    groups: { revision: 'r2', names: { a: 'Alpha' }, byWork: { '1': 'a', '2': 'a' } },
  }
  assert.ok(typeof commitQueue(remove, writer) === 'object')
  assert.deepEqual(state.head.order, order)
  assert.equal(state.head.groups?.revision, 'r3')
  assert.equal(commitQueue(old, writer), 'conflict')
  assert.equal(commitQueue({ ...old, expected: 'r3' }, writer), 'conflict')
  assert.equal(queue.previewGroupMove({ ...request, expected: 'r3', id: 'a', membership: 'r2', before: null }, store), 'conflict')
  assert.equal(commitQueue({ ...remove, key: 'stale', expected: 'r3' }, writer), 'conflict')
  const clear = { ...set, expected: 'r3', key: 'clear', groups: { revision: 'r3', names: {}, byWork: {} } }
  assert.ok(typeof commitQueue(clear, writer) === 'object')
  assert.deepEqual(state.head.groups, { revision: 'r4', names: {}, byWork: {} })
  assert.ok(typeof commitQueue({ ...set, groups: undefined, key: 'sort', expected: 'r4', change: 'order', order: order.toReversed() }, writer) === 'object')
  assert.deepEqual(state.head.order, order.toReversed())
})

test('membership edits cannot change rank, import interleaved, empty or missing groups or move across projects', () => {
  const { writer, state } = owner()
  const update: QueueCommit = {
    ...doc, change: 'groups', key: 'new', expected: 'r1', actor: 'editor', preview: false,
  }
  for (const next of [
    { ...groups, names: { ...groups.names, d: 'Empty' } },
    { ...groups, names: { ...groups.names, c: '  ' } },
    { ...groups, byWork: { ...groups.byWork, '4': 'a' } },
    { ...groups, byWork: { ...groups.byWork, 'none': 'c' } },
    { ...groups, byWork: { ...groups.byWork, '2': 'undefined' } },
    { ...groups, byWork: { ...groups.byWork, '2': '' } },
    { ...groups, byWork: null }, { ...groups, hidden: 'extra state' }, null,
  ]) assert.equal(commitQueue({ ...update, groups: next } as QueueCommit, writer), 'invalid')
  const rename = { ...groups, names: { ...groups.names, c: 'New' } }
  assert.equal(commitQueue({ ...update, groups: rename, order: [...c,...b,...a] }, writer), 'invalid')
  assert.equal(commitQueue({ ...update, groups: rename, holds: [] }, writer), 'invalid')
  state.head = {
    ...initial, groups: undefined, weights: { ...doc.weights, other: 3 },
    projects: { ...initial.projects, '2': 'other' },
  }
  assert.equal(commitQueue({ ...update, groups: { ...groups, revision: 'r1' }, weights: state.head.weights }, writer), 'invalid')
  assert.equal(state.stores, 0)
})

test('the scoped view omits other projects. A move across them cannot change any slot.', () => {
  const split = { ...initial, weights: { ...doc.weights, other: 1 }, order: [...a, 'x', ...b, ...c],
    projects: { ...initial.projects, x: 'other' },
    groups: { ...groups, names: { ...groups.names, x: 'Hidden' }, byWork: { ...groups.byWork, x: 'x' } } }
  const { writer, state, store } = owner(split)
  const visible = queue.readQueueGroups(scope, store)
  assert.ok(typeof visible === 'object')
  assert.deepEqual(visible.order, order)
  assert.deepEqual(visible.groups.map(group => group.name), ['Alpha', 'Bravo', 'Charlie'])
  for (const change of [{}, { id: 'x' }, { project: 'other' }, { before: 'x' }, { before: b[2] }]) {
    assert.equal(queue.previewGroupMove({ ...request, ...change }, store), 'invalid')
  }
  const within = reviewed(queue.previewGroupMove({ ...request, before: b[0] }, store))
  assert.ok(typeof commitQueue(within, writer) === 'object')
  assert.deepEqual(state.head.order, [...a, 'x', ...c, ...b])
})

test('a caller cannot reorder the members, omit tickets, split another group, release holds or alter funding in a move', () => {
  const { writer, store, state } = owner()
  const edit = reviewed(queue.previewGroupMove(request, store))
  const alternate = { ...request, id: 'a', before: null }
  const moved = reviewed(queue.previewGroupMove(alternate, store))
  assert.deepEqual(moved.order, [...b, ...c, ...a])
  for (const change of [
    { order: [...c.toReversed(), ...a, ...b] }, { order: [...c, ...b] }, { order: [...c, ...a, ...b,'1'] },
    { order: [...c, ...b, ...a] }, { holds: [] }, { weights: { app: 9 } }, { weeklyBps: {} },
    { move: { ...edit.move!, before: '8' } }, { move: { ...edit.move!, before: '7' } },
    { move: { ...edit.move!, id: 'missing' } }, { move: undefined }, { change: 'order' },
    { change: 'order', move: undefined }, { move: { ...edit.move!, before: '3' } },
    { move: { ...edit.move!, other: true } }, { move: null },
  ]) assert.equal(commitQueue({ ...edit, ...change } as QueueCommit, writer), 'invalid')
  assert.equal(commitQueue({ ...edit, move: { ...edit.move!, membership: 'old' } }, writer), 'conflict')
  assert.deepEqual(state.head, initial)
  assert.equal(state.stores, 0)

  const primary = reviewed(queue.previewGroupMove({ ...request, id: 'b' }, store))
  assert.ok(typeof commitQueue(primary, writer) === 'object')
  const alias = { ...primary, move: { ...primary.move!, id: 'a', before: '8' } }
  assert.equal(commitQueue(alias, writer), 'conflict', 'a different intent can produce the same permutation')
  state.allowed = false
  const before = state.reads
  assert.equal(commitQueue(primary, writer), 'denied')
  assert.equal(queue.readQueueGroups(scope, store), 'denied')
  assert.equal(queue.previewGroupMove(request, store), 'denied')
  assert.equal(state.reads, before)
  assert.equal(state.stores, 1)
})

test('legacy editors preserve metadata and can still move singletons in a grouped queue', () => {
  const extra = { ...initial, projects: { ...initial.projects, x: 'app' }, order: [...order,'x'] }
  const { state, writer, store } = owner(extra)
  const move: QueueCommit = { ...doc, key: 'solo', expected: 'r1', actor: 'editor', preview: false,
    change: 'order', order: ['x', ...order] }
  assert.ok(typeof commitQueue(move, writer) === 'object')
  assert.deepEqual(state.head.groups, groups)
  const prior = { ...request, key: 'group', before: 'x', expected: 'r2' }
  assert.ok(typeof commitQueue(reviewed(queue.previewGroupMove(prior, store)), writer) === 'object')
  assert.deepEqual(state.head.order, [...c,'x', ...a, ...b])
  const hold: QueueCommit = {
    ...move, key: 'hold', expected: 'r3', order: state.head.order, change: 'hold', holds: [...doc.holds,'1'],
  }
  assert.ok(typeof commitQueue(hold, writer) === 'object')
  assert.deepEqual(state.head.groups, groups)
  assert.deepEqual(state.head.holds, [...doc.holds,'1'])
})

test('the authorized project alone supplies group data, including names that match object properties', () => {
  const names = { constructor: 'Special', toString: 'Second' }
  const source: Head = {
    ...initial, groups: { revision: 'm2', names, byWork: { '1': 'constructor', '2': 'toString' } },
  }
  const { store, state, writer } = owner(source)
  const got = queue.readQueueGroups(scope, store)
  assert.ok(typeof got === 'object')
  assert.deepEqual(got.groups.map(g => g.id), ['constructor', 'toString'])
  got.order.pop()
  got.groups[0].members.pop()
  assert.deepEqual(state.head.order, order)
  const direct = reviewed(queue.previewGroupMove({ ...request, id: 'toString', membership: 'm2' }, store))
  assert.ok(typeof commitQueue(direct, writer) === 'object')
  assert.deepEqual(state.head.order.slice(0, 2), ['2', '1'])

  state.head = { ...initial, groups: { ...groups, byWork: { ...groups.byWork, x: 'c' } } }
  assert.equal(queue.readQueueGroups(scope, store), 'conflict')
  assert.equal(queue.previewGroupMove(request, store), 'conflict')
  state.head = initial
  const cut = { ...store, read() { state.allowed = false; return initial } }
  assert.equal(queue.readQueueGroups(scope, cut), 'denied')
  state.allowed = true
  assert.equal(queue.previewGroupMove(request, cut), 'denied')
})

function permutations(text: string): string[] {
  if (text.length === 1) return [text]
  return [...text].flatMap(char => permutations(text.replace(char, '')).map(rest => rest + char))
}

test('the writer accepts exactly the 24 ordered moves from the five-key model, including no stale membership', () => {
  const candidates = permutations('abcdx')
  const small: Head = {
    ...initial, holds: ['b'], projects: { a: 'app', b: 'app', c: 'app', d: 'app', x: 'app' },
    groups: { revision: 'm1', names: { A: 'First', B: 'Last' }, byWork: { a: 'A', b: 'A', c: 'B', d: 'B' } },
  }
  let tested = 0, accepted = 0
  for (const original of ['abcdx', 'abxcd', 'cdabx', 'cdxab', 'xabcd', 'xcdab']) {
    const head = { ...small, order: [...original] }
    for (const [id, block, other] of [['A', 'ab', 'c'], ['B', 'cd', 'a']]) {
      for (const before of [other, 'x', null]) {
        const otherKeys = original.replace(block, '')
        const expected = before ? otherKeys.replace(before, block + before) : otherKeys + block
        for (const membership of ['m1', 'stale']) for (const keys of candidates) {
          const { state, writer } = owner(head)
          const outcome = commitQueue({
            ...doc, order: [...keys], holds: ['b'], actor: 'editor', preview: false, key: 'shift', expected: scope.expected,
            change: 'move', move: { id, project: 'app', membership, before },
          }, writer)
          const allowed = keys === expected && original !== keys && membership === 'm1'
          assert.equal(typeof outcome === 'object', allowed)
          if (allowed) {
            accepted++
            assert.deepEqual(state.head, { ...head, revision: 'r2', order: [...keys] })
          } else assert.equal(state.head, head)
          tested++
        }
      }
    }
  }
  assert.deepEqual([tested, accepted], [8640, 24])
})

test('preview refuses a move with an allocation change and accepts equivalent plain dictionaries', () => {
  const names = Object.assign(Object.create(null), groups.names)
  const { store, writer } = owner({ ...initial, groups: { ...groups, names } })
  const preview = queue.previewGroupMove(request, store)
  assert.ok(typeof preview === 'object')
  assert.equal(queue.editQueue({ ...preview, weights: { app: 6 } }, store), 'invalid')
  assert.ok(typeof commitQueue(reviewed(preview), writer) === 'object')
})
