import assert from 'node:assert/strict'
import test from 'node:test'
import { observe, type Store } from '../group-telemetry/src/observe.ts'
import { readExchange, type History, type JournalRow, type Snapshot, type Source } from './history.ts'
import { matchEvent, type AnchorQuery } from './anchors.ts'

const source: Source = {
  project: 'P', repository: 'R', ticket: 'T:1', account: 'provider:A', run: 'run',
  attempt: 'original', session: 'S', child: 'builder',
}
const scope = { source, revision: 'v1', grant: 'reader' }
const event = { source, id: 'e4', occurredMs: 100 }
const query = { source, limit: 1, event }
function row(position: number, extra: Partial<JournalRow> = {}): JournalRow {
  return { source, position, visibility: 'visible', role: 'tool', excerpt: 'line ' + position,
    occurredMs: 100, toolArguments: 'private input', ...extra }
}
function host(rows: JournalRow[], changes: Partial<Snapshot> = {}): History {
  const saved = { scope, complete: true, rows, ...changes }
  return { grant: () => saved.scope, load: () => saved }
}
const exact = (position: number) => row(position, { recorded: 'e4', occurredMs: 40 })

test('The timeline locates recorded e4 outside the displayed page without treating nearby text as exact', () => {
  const rows = [row(17), row(20, { source: { ...source, run: 'other' }, recorded: 'e4', excerpt: 'private' })]
  const history = host(rows)
  const page = readExchange(query, history)
  assert.ok(typeof page === 'object')
  assert.deepEqual(matchEvent(query, history), { ...page, match: 'nearby', context: { position: 17 } })
  rows.push(exact(18), row(19))
  const fresh = host(rows, { scope: { ...scope, revision: 'v2' } })
  const latest = readExchange(query, fresh)
  assert.ok(typeof latest === 'object')
  assert.equal(latest.entries[0].position, 19)
  assert.deepEqual(matchEvent(query, fresh), {
    ...latest, match: 'exact', citation: { source, position: 18, event: 'e4', earlierPage: true },
  })
})

function inspect(rows: JournalRow[], change: Partial<AnchorQuery> = {}, snapshot: Partial<Snapshot> = {}) {
  const result = matchEvent({ ...query, ...change }, host(rows, snapshot))
  assert.ok(typeof result === 'object')
  return result
}

test('An older cause outranks closer time. Proximity is optional context and never a citation', () => {
  const cause = row(12, { cause: 'e4', occurredMs: 10 })
  const near = row(17)
  const causal = inspect([near, cause])
  assert.equal(causal.match, 'causal')
  assert.deepEqual(causal.context, { position: 12, earlierPage: true })
  assert.ok(!('citation' in causal))
  assert.equal(inspect([near, cause, exact(18)]).match, 'exact')
  const pair = [row(1, { occurredMs: 98 }), row(2, { occurredMs: 102 }), row(3, { occurredMs: 105 })]
  assert.equal(inspect(pair).match, 'missing')
  const close = inspect(pair, { nearbyMs: 2 })
  assert.equal(close.match, 'nearby')
  assert.deepEqual(close.context, { position: 2, earlierPage: true })
  assert.ok(!('citation' in close))
  const untimed = { ...event, occurredMs: undefined }
  assert.equal(inspect([row(17, { occurredMs: undefined })], { event: untimed }).match, 'missing')
  assert.equal(inspect([exact(0)], { event: untimed }).match, 'exact')
})

test('Whole-snapshot uniqueness crosses the cursor. Later entries cannot become earlier candidates', () => {
  const both = [exact(12), row(17), exact(18)]
  for (const before of [undefined, 18, { ...scope, before: 17 }]) {
    const result = inspect(both, { before })
    assert.equal(result.match, 'ambiguous')
    assert.ok(!('citation' in result))
  }
  assert.equal(inspect(both, { before: 12 }).match, 'missing')
  assert.equal(inspect([row(17), exact(18)], { before: 18 }).match, 'nearby')
  const first = inspect([exact(12), row(17)])
  assert.ok(first.next)
  const older = inspect([exact(12), row(17)], { before: first.next })
  assert.equal(older.match, 'exact')
  assert.deepEqual(older.citation, { source, event: 'e4', position: 12 })
})

test('Any known gap blocks exactness. Hidden identities and counts are indistinguishable', () => {
  const hidden = row(18, {
    visibility: 'hidden', recorded: 'e4', excerpt: 'private', toolArguments: 'private',
  })
  const partial = inspect([exact(12)], {}, { complete: false })
  assert.equal(partial.match, 'ambiguous')
  assert.deepEqual(partial.gaps, ['omitted'])
  for (const rows of [
    [exact(12), hidden],
    [exact(12), { ...hidden, recorded: 'unrelated' }, { ...hidden, position: 8 }],
  ]) assert.deepEqual(inspect(rows), partial)
  assert.doesNotMatch(JSON.stringify(partial), /private/)
  const known = inspect([exact(12)], {}, { missing: [{ from: 1, to: 4 }] })
  assert.equal(known.match, 'ambiguous')
  assert.deepEqual(known.gaps, [{ from: 1, to: 4 }])
  assert.equal(inspect([hidden]).match, 'missing')
  assert.equal(inspect([hidden, row(17)]).match, 'nearby')
  assert.deepEqual(inspect([exact(12), { ...hidden, position: 12 }]), {
    scope, entries: [], gaps: ['omitted'], match: 'missing',
  })
  assert.deepEqual(matchEvent(query, { grant: () => scope, load: () => undefined }), {
    scope, entries: [], gaps: ['omitted'], match: 'missing',
  })
})

test('INT-24: queue acknowledgement and another run cannot supply a recorded turn for instruction M', () => {
  // Real run telemetry, simulated provider queue and saved turn. No send or worker operation.
  const store: Store = new Map()
  const observation = {
    scope: { project: source.project, run: source.run, attempt: source.attempt }, source: 'turns', epoch: 'boot',
    seq: 4, revision: 1, kind: 'instruction', bytes: new TextEncoder().encode('M'), dataRef: 'private', occurredMs: 100,
  }
  assert.equal(observe(observation, store), 'inserted')
  const [id] = store.keys()
  const message = { source, id, occurredMs: observation.occurredMs }
  const other = row(18, { recorded: id, source: { ...source, run: 'replacement' }, excerpt: 'private' })
  const queue = row(17, { recorded: 'provider queue receipt', excerpt: 'queued' })
  const queued = inspect([queue, other], { event: message })
  assert.equal(queued.match, 'nearby')
  assert.ok(!('citation' in queued))
  assert.equal(inspect([other], { event: message }).match, 'missing')
  const turn = row(19, { recorded: id, role: 'assistant', occurredMs: 150 })
  const restored = inspect([queue, other, turn], { event: message }, { scope: { ...scope, revision: 'v2' } })
  assert.equal(restored.match, 'exact')
  assert.deepEqual(restored.citation, { source, event: id, position: 19 })
  assert.doesNotMatch(JSON.stringify(restored), /private|accepted/)
  assert.equal(observe(observation, store), 'duplicate')
  assert.equal(store.size, 1)
})

test('A full export takes one host load and two grant checks, including off-page links and hidden fields', () => {
  let grants = 0, loads = 0
  const rows = Array.from({ length: 5000 }, (_, i) => i === 0 ? exact(i) : row(i))
  const history: History = {
    grant() { grants++; return scope },
    load(bound, maxRows) {
      loads++
      assert.deepEqual(bound, scope)
      assert.equal(maxRows, 5000)
      return { scope, rows, complete: true }
    },
  }
  const result = matchEvent(query, history)
  assert.ok(typeof result === 'object' && result.match === 'exact')
  assert.deepEqual(result.citation, { source, position: 0, event: 'e4', earlierPage: true })
  assert.equal(result.entries.length, 1)
  assert.equal(result.entries[0].position, 4999)
  assert.deepEqual({ loads, grants }, { loads: 1, grants: 2 })
  assert.doesNotMatch(JSON.stringify(result), /private|line 0"/)
  rows[4999] = exact(4999)
  assert.equal(inspect(rows, { before: 100 }).match, 'ambiguous')
  rows.push(row(5000))
  assert.deepEqual(inspect(rows), { scope, entries: [], gaps: ['omitted'], match: 'missing' })
})

test('The grant covers the event and the whole search. Compaction or transfer invalidates earlier cursors', () => {
  let loads = 0
  const saved = (bound = scope): History => ({
    grant: () => bound,
    load() { loads++; return { scope, rows: [exact(0), row(2)], complete: true } },
  })
  for (const change of [{ id: '' }, { id: ' ' }, { occurredMs: NaN }])
    assert.equal(matchEvent({ ...query, event: { ...event, ...change } }, saved()), 'denied')
  for (const nearbyMs of [-1, NaN, Infinity, 0.5])
    assert.equal(matchEvent({ ...query, nearbyMs }, saved()), 'denied')
  const cursor = { ...scope, before: 2 }
  for (const change of [{ revision: 'v2' }, { grant: 'revoked' }]) {
    assert.equal(matchEvent({ ...query, before: cursor }, saved({ ...scope, ...change })), 'staleCursor')
  }
  assert.equal(loads, 0)
  let granted = true
  const offscreen = { ...exact(0), get excerpt() { granted = false; return 'previously allowed' } }
  const revoked: History = {
    grant: () => granted ? scope : undefined,
    load: () => ({ scope, rows: [offscreen, row(2)], complete: true }),
  }
  assert.equal(matchEvent(query, revoked), 'denied')
  const compacted = inspect([row(17)], {}, { scope: { ...scope, revision: 'v2' }, complete: false })
  assert.equal(compacted.match, 'nearby')
  assert.ok(!('citation' in compacted))
})

test('Every individual source field, including the ticket incarnation and child, fences anchor selection', () => {
  for (const field of Object.keys(source)) {
    const foreign = { ...source, [field]: 'changed' }
    const wrong = { ...exact(17), source: foreign, excerpt: 'private' }
    assert.deepEqual(inspect([wrong]), { scope, entries: [], gaps: [], match: 'missing' })
    assert.equal(inspect([wrong, row(17)]).match, 'nearby')
    assert.equal(inspect([exact(17)], { event: { ...event, source: foreign } }).match, 'missing')
  }
})

test('The larger search window cannot hide a malformed page or reveal a hidden link', () => {
  const hidden: JournalRow = {
    ...row(5), visibility: 'hidden',
    get recorded(): string { throw Error('hidden') },
    get excerpt(): string { throw Error('hidden') },
  }
  assert.equal(inspect([hidden, row(10)]).match, 'nearby')
  const invalid = { ...row(4), recorded: '' }
  const result = inspect([invalid, exact(12)])
  assert.deepEqual(result.gaps, ['omitted'])
  assert.equal(result.match, 'ambiguous')
  assert.ok(!('citation' in result))
})

test('Bounded: 100 combinations of evidence, order and page limit catch timestamp-only and page-only matching', () => {
  const kinds = [
    row(7, { occurredMs: 5 }), row(7), row(7, { cause: 'e4' }), exact(7),
    row(7, { visibility: 'hidden', recorded: 'e4', excerpt: 'private' }),
  ]
  const expected = [
    ['missing', 'nearby', 'causal', 'exact', 'missing'],
    ['nearby', 'nearby', 'causal', 'exact', 'nearby'],
    ['causal', 'causal', 'causal', 'exact', 'causal'],
    ['exact', 'exact', 'exact', 'ambiguous', 'ambiguous'],
    ['missing', 'nearby', 'causal', 'ambiguous', 'missing'],
  ]
  let checked = 0, missedTime = 0, missedPage = 0
  for (const [i, first] of kinds.entries()) for (const [j, kind] of kinds.entries()) {
    const second = { ...kind, position: 8 }
    for (const rows of [[first, second], [second, first]]) for (const limit of [1, 2]) {
      const actual = inspect(rows, { limit })
      assert.equal(actual.match, expected[i][j])
      assert.equal('citation' in actual, actual.match === 'exact')
      assert.doesNotMatch(JSON.stringify(actual), /private/)
      if (actual.match === 'exact') {
        assert.equal(actual.citation.position, i === 3 ? 7 : 8)
        assert.equal(!!actual.citation.earlierPage, i === 3 && limit === 1)
      }
      const timeOnly = rows.map(item => ({ ...item, recorded: item.occurredMs === 100 ? 'e4' : undefined }))
      if (inspect(timeOnly, { limit }).match !== expected[i][j]) missedTime++
      const pageOnly = rows.filter(item => item.visibility === 'hidden' ||
        actual.entries.some(shown => shown.position === item.position))
      if (inspect(pageOnly, { limit }).match !== expected[i][j]) missedPage++
      checked++
    }
  }
  assert.equal(checked, 100)
  assert.ok(missedTime > 0 && missedPage > 0)
})
