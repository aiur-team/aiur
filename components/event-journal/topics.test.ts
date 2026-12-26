import assert from 'node:assert/strict'
import test from 'node:test'
import { publish, subscribe, type Fact, type Listener, type Stream } from './topics.ts'

const ready = { project: 'acme/game', origin: 'A', topic: 'build.ready', eventId: '7',
  digest: 'sha256:1', ref: 'build/7', retain: false }
const { retain: _, ...fact } = ready
const live = { streamGeneration: null, sequence: null, duplicate: null, failed: 0 }

function listen(stream: Stream, filter = {}) {
  const seen: Fact[] = []
  return { seen, stop: subscribe(stream, { ...ready, ...filter }, fact => { seen.push(fact) }) }
}

test('build.ready reaches the one subscriber of its origin with no sequence', () => {
  const stream: Stream = { bindings: new Set() }
  const a = listen(stream), b = listen(stream, { origin: 'B' })
  assert.deepEqual(publish(stream, ready), live)
  assert.deepEqual([a.seen, b.seen], [[fact], []])

  publish(stream, { ...ready, origin: 'B' })
  assert.deepEqual([a.seen.length, b.seen.length], [1, 1])

  a.stop()
  assert.deepEqual(publish(stream, ready), live)
  assert.equal(a.seen.length, 1)
})

test('a ticket watch ignores the same number in another project and near topics', () => {
  const stream: Stream = { bindings: new Set() }
  const ticket = listen(stream, { topic: 'ticket.7' }), comments = listen(stream, { topic: 'pr.9.comment' })
  for (const change of [{ topic: 'ticket.7', project: 'other/game' }, { topic: 'ticket.70' },
    { topic: 'ticket' }, { topic: 'ticket.7.comment' }]) publish(stream, { ...ready, ...change })
  assert.deepEqual([ticket.seen, comments.seen], [[], []])
  publish(stream, { ...ready, topic: 'ticket.7' })
  publish(stream, { ...ready, topic: 'pr.9.comment' })
  assert.deepEqual([ticket.seen.length, comments.seen.length], [1, 1])
})

test('retiring an optional watch keeps the required watch on the same topic', () => {
  const stream: Stream = { bindings: new Set() }, seen: Fact[] = []
  const listener: Listener = fact => { seen.push(fact) }
  subscribe(stream, ready, listener)
  const optional = subscribe(stream, ready, listener)
  optional()
  optional()
  publish(stream, ready)
  assert.equal(seen.length, 1)
})

test('a watch retired or added during delivery takes effect at once or next time', () => {
  const stream: Stream = { bindings: new Set() }, late: Fact[] = []
  subscribe(stream, ready, () => {
    retired.stop()
    subscribe(stream, ready, fact => { late.push(fact) })
  })
  const retired = listen(stream)
  publish(stream, ready)
  assert.deepEqual([retired.seen, late], [[], []])
  publish(stream, ready)
  assert.equal(late.length, 1)
})

test('one failing or meddling listener cannot affect the next', () => {
  const stream: Stream = { bindings: new Set() }, input = { ...ready }
  subscribe(stream, ready, () => { throw new Error('private view') })
  subscribe(stream, ready, fact => { (fact as { ref: string }).ref = 'build/8' })
  const next = listen(stream)
  assert.deepEqual(publish(stream, input), { ...live, failed: 2 })
  input.ref = 'build/9'
  assert.deepEqual(next.seen, [fact])
})

test('a retained fact is stored before delivery and a retry notifies nobody', () => {
  const steps: string[] = [], kept = new Map<string, string>()
  const stream: Stream = { bindings: new Set(), append(fact) {
    steps.push('stored')
    const key = JSON.stringify([fact.project, fact.origin, fact.topic, fact.eventId]), before = kept.get(key)
    if (before !== undefined && before !== fact.digest) return 'conflict'
    kept.set(key, fact.digest)
    return { streamGeneration: 'g-' + fact.origin, sequence: 1, duplicate: before !== undefined }
  } }
  subscribe(stream, ready, () => { steps.push('delivered') })
  const keep = { ...ready, retain: true }, stored = { streamGeneration: 'g-A', sequence: 1, failed: 0 }
  assert.deepEqual(publish(stream, keep), { ...stored, duplicate: false })
  assert.deepEqual(publish(stream, keep), { ...stored, duplicate: true })
  assert.equal(publish(stream, { ...keep, digest: 'sha256:2' }), 'conflict')
  assert.deepEqual(steps, ['stored', 'delivered', 'stored', 'stored'])

  // Event 7 from B is another fact, even with other content.
  assert.deepEqual(publish(stream, { ...keep, origin: 'B', digest: 'sha256:2' }),
    { ...stored, streamGeneration: 'g-B', duplicate: false })

  // A failing listener leaves the fact stored.
  subscribe(stream, ready, () => { throw new Error('view closed') })
  assert.deepEqual(publish(stream, { ...keep, eventId: '8' }), { ...stored, duplicate: false, failed: 1 })
  assert.deepEqual(publish(stream, { ...keep, eventId: '8' }), { ...stored, duplicate: true })
})

test('a fact that cannot be kept is never sent as live', () => {
  const lost = new Error('disk full')
  for (const append of [undefined, () => 'unavailable' as const]) {
    const stream: Stream = { bindings: new Set(), append }, a = listen(stream)
    assert.equal(publish(stream, { ...ready, retain: true }), 'unavailable')
    assert.deepEqual(a.seen, [])
  }
  const stream: Stream = { bindings: new Set(), append() { throw lost } }, a = listen(stream)
  assert.throws(() => publish(stream, { ...ready, retain: true }), error => error === lost)
  assert.deepEqual(a.seen, [])
})

test('each value is read once, so a changing input cannot drop to live', () => {
  const stream: Stream = { bindings: new Set() }, a = listen(stream), reads = new Map<PropertyKey, number>()
  const changing = new Proxy({ ...ready, retain: true }, { get(target, key) {
    const count = (reads.get(key) ?? 0) + 1
    reads.set(key, count)
    return count === 1 ? Reflect.get(target, key) : key === 'retain' ? false : 'changed'
  } })
  assert.equal(publish(stream, changing), 'unavailable')
  assert.deepEqual(a.seen, [])
  assert.deepEqual([...reads.values()], [1, 1, 1, 1, 1, 1, 1])
})

test('a fact or watch without its full identity is refused', () => {
  const stream: Stream = { bindings: new Set() }, a = listen(stream)
  for (const key of ['project', 'origin', 'topic', 'eventId', 'digest', 'ref', 'retain'] as const) {
    for (const value of [undefined, ' ', 7]) {
      assert.throws(() => publish(stream, { ...ready, [key]: value }), { message: 'missing ' + key })
    }
  }
  for (const key of ['project', 'origin', 'topic'] as const) {
    assert.throws(() => subscribe(stream, { ...ready, [key]: '' }, () => {}), { message: 'missing ' + key })
  }
  assert.deepEqual([a.seen, stream.bindings.size], [[], 1])
})
