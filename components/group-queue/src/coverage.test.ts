import assert from 'node:assert/strict'
import test from 'node:test'
import { coverageCheck, readWorkCoverage, type CoverageReader, type TrackedWork } from './coverage.ts'

const hour = 3_600_000
const scope = { queue: 'main', project: 'P' }
const pin = { ...scope, revision: 'q1', workRevision: 'w1', grant: 'g1' }
const identity = (work: string) => ({ work, generation: 'first', membership: 'original' })
const active = (work: string) => ({ ...identity(work), state: 'eligible' as const, eligibleSinceMs: 0, progressMs: null })

function fixture() {
  const nowMs = 48 * hour
  const stamp = { ...pin, nowMs, expiresAtMs: 200 * hour }
  const order = { ...pin, readMs: nowMs, complete: true, order: ['A'], holds: [] as string[],
    bindings: [{ work: 'A', generation: 'first' }] }
  const tracked = { ...pin, readMs: nowMs, complete: true, items: [active('A'), active('B')] as TrackedWork[] }
  const reader: CoverageReader = { current: () => stamp, order: () => order, tracked: () => tracked }
  const read = (idleMs?: number) => readWorkCoverage({ ...scope, fromMs: stamp.nowMs, idleMs }, reader)
  const at = (ms: number) => { stamp.nowMs = order.readMs = tracked.readMs = ms }
  const complete = (idleMs?: number) => {
    const report = read(idleMs)
    assert.equal(report.kind, 'complete')
    return report
  }
  return { stamp, order, tracked, reader, read, at, complete }
}

test('the check name and the reader stay bound to one registered promise', () => {
  const identity = { ...scope, idleMs: 48 * hour }
  const registered = coverageCheck(identity, 'daily')!
  const { reader, stamp } = fixture()
  identity.queue = 'elsewhere'
  identity.idleMs++
  assert.equal(registered.check, coverageCheck(scope, 'daily')!.check)
  assert.equal(registered.read(stamp.nowMs, reader).kind, 'complete')
  assert.equal(coverageCheck(identity, 'daily')!.read(stamp.nowMs, reader).kind, 'denied')
  const slower = coverageCheck({ ...scope, idleMs: 48 * hour + 1 }, 'daily')!
  const later = slower.read(stamp.nowMs, reader)
  assert.equal(later.kind, 'complete')
  assert.deepEqual(later.findings.map(x => x.kind), ['omitted'])
  assert.notEqual(slower.check, registered.check)
  assert.doesNotMatch(registered.check, /daily|main|orchard/)
  for (const idleMs of [0, -1, 0.3, NaN, Infinity, 2 ** 53]) assert.equal(coverageCheck({ ...scope, idleMs }, 'a'), undefined)
  for (const invalid of [' ', '\ud800']) {
    assert.equal(coverageCheck(scope, invalid), undefined)
    assert.equal(coverageCheck({ ...scope, queue: invalid }, 's'), undefined)
    assert.equal(coverageCheck({ ...scope, project: invalid }, 's'), undefined)
  }
})

test('retries share one name only for equal promises, even with delimiters in the names', () => {
  const cases = ['a', 'a:b'].flatMap(project =>
    ['b:c', 'c'].flatMap(queue =>
      ['daily', 'weekly'].flatMap(name =>
        [undefined, 48 * hour, 72 * hour].map(idleMs => ({
          project, queue, name, limit: idleMs ?? 48 * hour, key: coverageCheck({ project, queue, idleMs }, name)!.check,
        })))))
  let crossed = 0
  for (const a of cases) for (const b of cases) {
    const same = a.project === b.project && a.queue === b.queue && a.limit === b.limit && a.name === b.name
    if (!same && a.project === b.project && a.name === b.name) crossed++
    assert.equal(a.key === b.key, same)
  }
  assert.equal(crossed, 104)
})

test('compare the full project before filtering, and never read a lost order page as empty', () => {
  const { read, order, tracked } = fixture()
  tracked.items[1] = { ...identity('B'), state: 'blocked', reason: 'art', reviewAtMs: 60 * hour }
  const report = read()
  assert.equal(report.kind, 'complete')
  assert.deepEqual(report.findings.map(f => [f.kind, f.work]), [['idle', 'A'], ['omitted', 'B']])
  assert.deepEqual(report.waits, [{ work: 'B', generation: 'first', state: 'blocked', reason: 'art', reviewAtMs: 60 * hour }])
  order.complete = false
  order.order = []
  order.bindings = []
  assert.deepEqual(read(), { kind: 'incomplete', reading: { project: 'P', name: 'queue coverage', readMs: 48 * hour, items: null } })
})

test('no grant means no read. Losing or changing it before disclosure withholds every reference', () => {
  for (const when of ['before', 'order', 'tracked']) {
    const { reader, stamp, order, tracked, read } = fixture()
    const calls: string[] = []
    if (when === 'before') reader.current = () => null
    reader.order = () => {
      calls.push('order')
      if (when === 'order') stamp.grant = 'other'
      return order
    }
    reader.tracked = () => { calls.push('tracked'); stamp.expiresAtMs = stamp.nowMs; return tracked }
    assert.deepEqual(read(), { kind: 'denied' })
    assert.deepEqual(calls, when === 'before' ? [] : when === 'order' ? ['order'] : ['order', 'tracked'])
  }
  for (const change of [{ project: 'Q' }, { queue: 'private' }, { grant: '' }, { expiresAtMs: 48 * hour }]) {
    const { stamp, read } = fixture()
    Object.assign(stamp, change)
    assert.deepEqual(read(), { kind: 'denied' })
  }
  const { stamp, reader, tracked, read } = fixture()
  reader.tracked = () => {
    stamp.nowMs = stamp.expiresAtMs
    stamp.expiresAtMs += hour
    return tracked
  }
  assert.deepEqual(read(), { kind: 'denied' })
})

test('both observations need matching pins, fresh times and positive coverage', () => {
  const gap = { kind: 'incomplete', reading: { project: 'P', name: 'queue coverage', readMs: 48 * hour, items: null } }
  for (const name of ['order', 'tracked'] as const) {
    for (const change of [
      { complete: false }, { complete: 1 }, { project: 'Q' }, { queue: 'other' }, { revision: 'older' },
      { workRevision: 'later' }, { grant: 'foreign' }, { readMs: 48 * hour - 1 }, { readMs: 48 * hour + 1 },
    ]) {
      const world = fixture()
      Object.assign(world[name], change)
      assert.deepEqual(world.read(), gap)
    }
    const { reader, read } = fixture()
    reader[name] = () => null
    assert.deepEqual(read(), gap)
    reader[name] = () => { throw Error('private') }
    assert.deepEqual(read(), gap)
  }
  const { reader, tracked, stamp, read } = fixture()
  reader.tracked = () => { stamp.revision = 'later'; return tracked }
  assert.equal(read().kind, 'incomplete')
})

test('age is counted only through the tracked observation, never through a later refresh', () => {
  const { tracked, reader } = fixture()
  const fromMs = 48 * hour - 1
  tracked.readMs = fromMs
  tracked.items = [active('A')]
  const report = readWorkCoverage({ ...scope, fromMs }, reader)
  assert.equal(report.kind, 'complete')
  assert.equal(report.reading.readMs, fromMs)
  assert.deepEqual(report.reading.items, [])
})

test('missing, stale or ambiguous bindings do not mask an omission or make an idle claim', () => {
  for (const change of [
    { bindings: [] }, { bindings: [{ work: 'A', generation: 'old' }] },
    { bindings: [identity('A'), identity('A')] }, { order: ['A', 'A'] },
    { order: ['A', 'C'], bindings: [identity('A'), identity('C')] },
    { holds: ['A'] }, { holds: ['unknown'] },
  ]) {
    const { order, read } = fixture()
    Object.assign(order, change)
    assert.equal(read().kind, 'incomplete')
  }
  for (const change of [
    { work: 'A' }, { membership: '' }, { generation: '' }, { state: 'unknown' }, { state: 'held' },
    { state: 'blocked', reason: 'waiting', reviewAtMs: null }, { reason: 'paused', reviewAtMs: null },
    { eligibleSinceMs: NaN }, { eligibleSinceMs: 48 * hour + 1 }, { progressMs: undefined }, { progressMs: 48 * hour + 1 },
  ]) {
    const { tracked, read } = fixture()
    Object.assign(tracked.items[1], change)
    assert.equal(read().kind, 'incomplete')
  }
  const { read } = fixture()
  for (const idleMs of [0, -1, 1.5, NaN]) assert.equal(read(idleMs).kind, 'incomplete')
})

test('release starts a new interval. A real advance or a reopening starts another', () => {
  const { at, stamp, tracked, order, complete } = fixture()
  tracked.items = [{ ...identity('A'), state: 'paused', reason: 'release', reviewAtMs: 60 * hour }]
  order.holds = ['A']
  at(60 * hour)
  assert.deepEqual(complete().waits, [{ work: 'A', generation: 'first', state: 'paused', reason: 'release', reviewAtMs: 60 * hour }])
  assert.deepEqual(complete().reading.items, [])
  order.holds = []
  tracked.items = [{ ...active('A'), eligibleSinceMs: 60 * hour, progressMs: hour }]
  at(108 * hour - 1)
  assert.deepEqual(complete().findings, [])
  at(108 * hour)
  const first = complete().findings
  assert.equal(first.length, 1)
  at(110 * hour)
  stamp.grant = tracked.grant = order.grant = 'second login'
  stamp.revision = tracked.revision = order.revision = 'different order'
  stamp.workRevision = tracked.workRevision = order.workRevision = 'bot comment'
  assert.deepEqual(complete().findings, first)
  tracked.items = [{ ...active('A'), eligibleSinceMs: 60 * hour, progressMs: stamp.nowMs }]
  assert.deepEqual(complete().findings, [])
  at(112 * hour)
  const advanced = complete(2 * hour).findings
  assert.equal(advanced.length, 1)
  assert.notEqual(advanced[0].id, first[0].id)
  tracked.items = [{ ...active('A'), generation: 'second', eligibleSinceMs: stamp.nowMs }]
  order.bindings[0].generation = 'second'
  assert.deepEqual(complete(2 * hour).findings, [])
  at(114 * hour)
  assert.notEqual(complete(2 * hour).findings[0].id, advanced[0].id)
})

test('a stable omission survives a reorder, but restoration and a second removal are distinct', () => {
  const { tracked, order, complete, at } = fixture()
  const id = () => complete().findings.find(f => f.kind === 'omitted')?.id
  const steady = complete().findings.find(f => f.work === 'A')
  assert.ok(steady)
  const first = id()
  assert.ok(first)
  tracked.items.reverse()
  tracked.items.push({ ...identity('C'), state: 'held', reason: 'waiting', reviewAtMs: null })
  order.order.unshift('C')
  order.bindings.push(identity('C'))
  order.holds = ['C']
  at(50 * hour)
  assert.equal(id(), first)
  order.order.push('B')
  order.bindings.push(identity('B'))
  tracked.items[0].membership = 'added'
  assert.equal(id(), undefined)
  order.order.pop()
  order.bindings.pop()
  tracked.items[0].membership = 'removed'
  const second = id()
  assert.ok(second && second !== first)
  tracked.items[0] = { ...active('B'), generation: 'next' }
  assert.notEqual(id(), first)
  assert.deepEqual(complete().findings.find(f => f.work === 'A'), steady)
})

test('only full empty pages show no work, and the same keys in a different project get distinct IDs', () => {
  const { reader, stamp, order, tracked, complete } = fixture()
  const original = complete()
  stamp.project = order.project = tracked.project = 'other'
  const read = () => readWorkCoverage({ queue: scope.queue, project: 'other', fromMs: stamp.nowMs }, reader)
  const other = read()
  assert.equal(other.kind, 'complete')
  assert.equal(other.findings.length, original.findings.length)
  const keys = new Set(original.reading.items.map(item => item.id))
  assert.ok(other.reading.items.every(item => !keys.has(item.id)))
  order.order = []
  order.bindings = []
  tracked.items = []
  assert.deepEqual(read(), { kind: 'complete', waits: [], findings: [],
    reading: { project: 'other', name: 'queue coverage', readMs: stamp.nowMs, items: [] } })
  tracked.complete = false
  assert.equal(read().kind, 'incomplete')
})

test('bounded check of page coverage, presence and two independent clocks, including a weaker clock', () => {
  // At 60h, only events at 12h or earlier are old enough. Index by eligibility start, then last advance.
  const eligible = [0, 12, 13, 60]
  const progress = [null, 12, 13]
  const table = [[true, true, false], [true, true, false], [false, false, false], [false, false, false]]
  let checked = 0, falseAlarms = 0
  for (const queuePage of [true, false]) for (const workPage of [true, false]) for (const present of [true, false]) {
    for (const [i, start] of eligible.entries()) for (const [j, advance] of progress.entries()) {
      const { order, tracked, read, at } = fixture()
      at(60 * hour)
      order.complete = queuePage
      tracked.complete = workPage
      if (!present) { order.order = []; order.bindings = [] }
      tracked.items = [{ ...active('A'), eligibleSinceMs: start * hour, progressMs: advance === null ? null : advance * hour }]
      const actual = read()
      if (!queuePage || !workPage) assert.equal(actual.kind, 'incomplete')
      else {
        assert.equal(actual.kind, 'complete')
        assert.deepEqual(actual.findings.map(f => f.kind), [...(present ? [] : ['omitted']), ...(table[i][j] ? ['idle'] : [])])
        // Control: using only the last advance would page a ticket just released after 60h on hold.
        if ((advance ?? 0) <= 12 && !table[i][j]) falseAlarms++
      }
      checked++
    }
  }
  assert.deepEqual([checked, falseAlarms], [96, 8])
})
