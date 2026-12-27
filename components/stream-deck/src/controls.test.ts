import assert from 'node:assert/strict'
import test from 'node:test'
import { commitQueue, type QueueCommit, type QueueReceipt, type QueueWriter } from '../../group-queue/src/commit.ts'
import type { Binding, Target } from './binding.ts'
import { connectControls, type Press, type Sidecar } from './controls.ts'

const queue: Binding = {
  key: 2, frame: 'draw A', generation: 7, instance: 'I', actor: 'operator', project: 'A',
  owner: 'group-queue', operation: 'queue.commit', major: 1, effect: 'change', revision: '9007199254740993',
}
const allowed = (shown: Binding): Target => ({ ...shown, installed: shown, policy: 'allow', reliable: true })
const press = (shown: Binding, id = 1): Press => ({ shown, id })
const confirmed = (press: Press) => ({ press, authorized: true, outcome: 'confirmed' } as const)

// Simulated Linux sidecar and operation owner. A send never counts as a receipt.
function panel(options: Partial<Sidecar> = {}) {
  const sent: Press[] = []
  const deck = connectControls({
    current: allowed, send(p) { sent.push(p) }, readBack: confirmed, ...options,
  })
  deck.reconnect(7)
  deck.paint(queue)
  return { ...deck, sent }
}

test('disconnect blanks the panel. A late release cannot redirect or consume a fresh press', async () => {
  for (const change of [{ instance: 'J' }, { project: 'B' }]) {
    const b = { ...queue, ...change, generation: 8, frame: 'draw B' }
    const checked: Binding[] = []
    const d = panel({ current(shown) { checked.push(shown); return { ...allowed(shown), policy: 'unavailable' } } })
    d.down(press(queue))
    d.disconnect(7)
    assert.equal(d.status(2), 'blank')
    d.paint(queue)
    assert.equal(d.status(2), 'blank')
    d.reconnect(8)
    d.paint(queue)
    assert.equal(d.status(2), 'blank')
    d.paint(b)
    d.down(press(b))
    d.disconnect(7)
    d.reconnect(7)
    d.paint(queue)
    await d.release(press(queue))
    assert.deepEqual(checked, [])
    assert.equal(d.status(2), 'ready')
    await d.release(press(b))
    assert.deepEqual(checked, [b])
    assert.equal(d.status(2), 'unavailable')
    assert.deepEqual(d.sent, [])
  }
})

test('lost reply blocks repeat on any key or newer revision until the exact owner decision', async () => {
  const calls: Press[] = []
  const original = press(queue)
  const newer = { ...queue, generation: 8, frame: 'new', key: 3, revision: '9007199254740994' }
  let read: Sidecar['readBack'] = () => { throw Error('offline') }
  const d = panel({
    send(p) { calls.push(p); throw Error('reply lost') },
    readBack(p) { assert.deepEqual(p, original); return read(p) },
  })
  d.down(original)
  await d.release(original)
  assert.equal(d.status(2), 'pending')
  d.reconnect(8)
  assert.equal(d.status(2), 'blank')
  d.paint(newer)
  for (const attempt of [
    read, () => null, () => ({ ...confirmed(original), authorized: false }),
    () => ({ ...confirmed(original), outcome: 'pending' } as const),
    () => confirmed(press(newer)), () => confirmed(press(queue, 2)),
    () => confirmed(press({ ...queue, revision: '9007199254740992' })),
  ]) {
    read = attempt
    await d.refresh(3)
    d.down(press(newer))
    await d.release(press(newer))
    assert.equal(d.status(3), 'pending')
  }
  assert.deepEqual(calls, [original])
  read = confirmed
  await d.refresh(3)
  assert.equal(d.status(3), 'ready')
  d.down(press(newer))
  await d.release(press(newer))
  assert.deepEqual(calls, [original])
  d.down(press(newer, 2))
  await d.release(press(newer, 2))
  assert.deepEqual(calls, [original, press(newer, 2)])
})

test('two held keys for one decision send once in all eight press, release and receipt orders', async () => {
  const first = press(queue)
  const second = press({ ...queue, key: 3, revision: '9007199254740994' })
  const read = press({ ...queue, key: 4, operation: 'queue.preview', effect: 'read' })
  const other = (p: Press) => p === first ? second : first
  for (const start of [first, second]) for (const winner of [first, second]) for (const early of [true, false]) {
    const d = panel()
    d.paint(second.shown)
    d.paint(read.shown)
    d.down(start)
    d.down(other(start))
    d.down(read)
    await d.release(winner)
    assert.equal(d.status(other(winner).shown.key), 'pending')
    if (early) await d.refresh(winner.shown.key)
    await d.release(other(winner))
    await d.release(read)
    if (!early) await d.refresh(winner.shown.key)
    assert.deepEqual(d.sent, [winner, read])
    assert.equal(d.status(winner.shown.key), 'confirmed')
    const next = press(other(winner).shown, 2)
    d.down(next)
    await d.release(next)
    assert.deepEqual(d.sent, [winner, read, next])
  }
})

test('late owner lookups cannot overwrite a newer refusal, a new press or a different display', async () => {
  const first = press(queue)
  const late = Promise.withResolvers<ReturnType<typeof confirmed>>()
  let read: Sidecar['readBack'] = () => late.promise
  const d = panel({ readBack: p => read(p) })
  d.down(first)
  await d.release(first)
  const pending = d.refresh(2)
  read = p => ({ press: p, outcome: 'refused', authorized: true })
  await d.refresh(2)
  assert.equal(d.status(2), 'unavailable')
  const again = press(queue, 2)
  d.down(again)
  await d.release(again)
  late.resolve(confirmed(first))
  await pending
  assert.equal(d.status(2), 'pending')
  const next = Promise.withResolvers<ReturnType<typeof confirmed>>()
  read = () => next.promise
  const lookup = d.refresh(2)
  const b = { ...queue, project: 'B' }
  d.paint(b)
  d.down(press(b, 3))
  await d.release(press(b, 3))
  next.resolve(confirmed(again))
  await lookup
  assert.equal(d.status(2), 'pending')
  read = confirmed
  await d.refresh(2)
  assert.equal(d.status(2), 'confirmed')
  assert.deepEqual(d.sent, [first, again, press(b, 3)])
})

test('a repeated press, a removal and a redraw back to the original key cannot rearm it', async () => {
  const d = panel()
  const active = { ...queue }
  d.paint(active)
  const p = press(active)
  d.down(p)
  active.project = 'B'
  await d.release(p)
  assert.deepEqual(d.sent, [])
  d.down(press(queue, 2))
  await d.release(press(queue))
  await d.refresh(2)
  for (const id of [1, 2, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    d.down(press(queue, id))
    await d.release(press(queue, id))
  }
  const fresh = press(queue, 3)
  d.down(fresh)
  d.remove(queue)
  d.paint(queue)
  d.down(fresh)
  await d.release(fresh)
  d.down(press(queue, 4))
  d.paint(active)
  d.paint(queue)
  await d.release(press(queue, 4))
  assert.deepEqual(d.sent, [press(queue)])
})

test('current permission and reliability replace a prior success, review returns only the link', async () => {
  const ok = allowed(queue)
  let target: Target | null = ok
  const d = panel({ current: () => target })
  let id = 0
  async function action() {
    const p = press(queue, ++id)
    d.down(p)
    return d.release(p)
  }
  await action()
  await d.refresh(2)
  assert.equal(d.status(2), 'confirmed')
  for (const changed of [
    null, { ...ok, reliable: false }, { ...ok, installed: null }, { ...ok, actor: 'other' },
    { ...ok, revision: '9007199254740992' }, { ...ok, installed: { ...queue, owner: 'other' } },
  ]) {
    target = changed
    await action()
    assert.equal(d.status(2), 'unavailable')
  }
  target = { ...ok, policy: 'review', review: { revision: queue.revision, href: '/request/123' } }
  assert.deepEqual(await action(), { reviewRequired: '/request/123' })
  assert.equal(d.status(2), 'review')
  assert.deepEqual(d.sent, [press(queue)])
})

test('compare a real queue commit and receipt with the direct path after switching projects', async () => {
  const b = { ...queue, project: 'B', generation: 8, frame: 'draw B' }
  const work = { order: ['B/1'], holds: [] as string[], weights: { B: 1 }, weeklyBps: {} }
  const edit: QueueCommit = {
    ...work, actor: 'operator', queue: 'B', expected: b.revision, key: '8/2/1',
    preview: false, holds: ['B/1'], change: 'hold',
  }
  // Simulate the queue store and a grant or revision changing between release and commit.
  function fixture(change: string) {
    const saved = new Map<string, QueueReceipt>()
    const writer: QueueWriter = {
      transact(name, decide) {
        return decide({
          actor: 'operator', allowed: q => change !== 'deny' && name === 'B' && q === 'B',
          read: () => ({
            ...work, queue: 'B', revision: change === 'stale' ? 'later' : b.revision,
            projects: { 'B/1': 'B' }, accounts: [],
          }),
          nextRevision: 'next', receipt: id => saved.get(id),
          save(id, _next, receipt) { saved.set(id, receipt) },
        })
      },
    }
    return { saved, writer }
  }

  for (const change of ['allow', 'deny', 'stale']) {
    const direct = fixture(change)
    const expected = commitQueue(edit, direct.writer)
    const via = fixture(change)
    const replies: ReturnType<typeof commitQueue>[] = []
    let submitted: Press | undefined
    const d = panel({
      send(sent, intent) {
        submitted = sent
        const { id, shown } = sent
        replies.push(commitQueue({
          ...edit, actor: intent.actor, queue: intent.target, expected: intent.expectedRevision,
          key: [shown.generation, shown.key, id].join('/'),
        }, via.writer))
        throw Error('reply lost')
      },
      readBack() {
        const result = replies[0]
        if (!submitted || !result || result === 'unavailable') return null
        return { press: submitted, authorized: true, outcome: typeof result === 'object' ? 'confirmed' : 'refused' }
      },
    })
    d.down(press(queue))
    d.reconnect(8)
    d.paint(b)
    await d.release(press(queue))
    assert.equal(replies.length, 0)
    d.down(press(b))
    await d.release(press(b))
    assert.equal(d.status(2), 'pending')
    await d.refresh(2)
    assert.deepEqual(replies, [expected])
    assert.deepEqual(via.saved, direct.saved)
    assert.equal(via.saved.size, change === 'allow' ? 1 : 0)
    assert.equal(d.status(2), change === 'allow' ? 'confirmed' : 'unavailable')
  }
})

test('the panel keeps the exact pending press even if the receiver tries to mutate it', async () => {
  const original = press(queue)
  const changed: Binding = {
    key: 3, frame: 'later', generation: 8, instance: 'II', actor: 'peer', project: 'B',
    owner: 'board', operation: 'queue.read', major: 2, effect: 'read', revision: '9007199254740992',
  }
  let receipt = original
  const d = panel({
    send(p) { Reflect.set(p, 'id', 2); Reflect.set(p.shown, 'project', 'B') },
    readBack: () => confirmed(receipt),
  })
  d.down(original)
  await d.release(original)
  for (const field of Object.keys(changed) as (keyof Binding)[]) {
    receipt = press({ ...queue, [field]: changed[field] })
    await d.refresh(2)
    assert.equal(d.status(2), 'pending', field)
  }
  receipt = original
  await d.refresh(2)
  assert.equal(d.status(2), 'confirmed')
})

test('a delayed send cannot show pending over a completed read-back or a new frame', async () => {
  for (const redraw of [true, false]) {
    const delivery = Promise.withResolvers<void>()
    const d = panel({ send: () => delivery.promise })
    const first = press(queue)
    d.down(first)
    const reply = d.release(first)
    assert.equal(d.status(2), 'pending')
    if (redraw) d.paint({ ...queue, frame: 'B', instance: 'J' })
    else await d.refresh(2)
    delivery.resolve()
    assert.equal(await reply, 'stale')
    assert.equal(d.status(2), redraw ? 'ready' : 'confirmed')
  }
})
