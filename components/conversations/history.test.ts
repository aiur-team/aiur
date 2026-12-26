import assert from 'node:assert/strict'
import test from 'node:test'
import { readExchange, type Cursor, type Entry, type History, type JournalRow, type ReadScope, type Snapshot } from './history.ts'

const source = {
  project: 'factory', repository: 'A', ticket: 'T4:open2', account: 'codex:one',
  run: 'run', attempt: '7', session: 'S', child: 'builder',
}
const scope: ReadScope = { source, revision: 'v1', grant: 'g1' }
const query = { source, before: 9, limit: 2 }
const row = (position: number): JournalRow => ({
  source, position, visibility: 'visible', role: 'assistant', excerpt: 'Line ' + position,
})
const journal: Snapshot = { scope, complete: true, rows: [row(9), row(8), row(5), row(7)] }
function history(snapshot: Snapshot = journal): History {
  return { grant: () => snapshot.scope, load: () => snapshot }
}

test('two entries before 9 arrive oldest first, without the private fields of the saved record', () => {
  const saved = { ...row(8), recorded: 'e4', occurredMs: 30, toolArguments: 'private', usage: 'private' }
  const entries: Entry[] = [
    { position: 7, role: 'assistant', excerpt: 'Line 7' },
    { position: 8, role: 'assistant', excerpt: 'Line 8', recorded: 'e4', occurredMs: 30 },
  ]
  const rows = [row(9), saved, row(5), row(7)]
  const initial = structuredClone(rows)
  const host = history({ ...journal, rows })
  const result = readExchange(query, host)
  assert.deepEqual(result, { scope, entries, gaps: [], next: { ...scope, before: 7 } })
  assert.deepEqual(rows, initial)
  assert.deepEqual(readExchange(query, host), result)
  assert.deepEqual(readExchange({ ...query, before: result.next }, host), {
    scope, entries: [{ position: 5, role: 'assistant', excerpt: 'Line 5' }], gaps: [],
  })
})

test('a valid grant on B never accepts the cursor for A’s identically named session', () => {
  const other = { ...source, repository: 'B' }
  const fresh = { ...scope, source: other }
  let reads = 0
  const host: History = {
    grant: () => fresh,
    load() {
      reads++
      return { scope: fresh, complete: true, rows: [
        row(7), { ...row(7), source: other, excerpt: 'Only B', toolArguments: 'private' },
      ] }
    },
  }
  const page = readExchange(query, history())
  assert.ok(typeof page === 'object' && page.next)
  assert.equal(readExchange({ ...query, source: other, before: page.next }, host), 'staleCursor')
  assert.equal(reads, 0)
  assert.deepEqual(readExchange({ ...query, source: other }, host), {
    scope: fresh, entries: [{ position: 7, role: 'assistant', excerpt: 'Only B' }], gaps: [],
  })
  assert.equal(reads, 1)
})

test('the grant must still hold after reading, including a stale snapshot during compaction', () => {
  const old = readExchange(query, history())
  assert.ok(typeof old === 'object' && old.next)
  const compacted = { ...scope, revision: 'v2' }
  const renewed = { ...scope, grant: 'g2' }
  const resume = { ...query, before: old.next }
  let reads = 0
  for (const current of [compacted, renewed]) {
    assert.equal(readExchange(resume, {
      grant: () => current,
      load() { reads++; return journal },
    }), 'staleCursor')
    assert.equal(readExchange(resume, {
      grant: () => scope, load: () => ({ ...journal, scope: current }),
    }), 'staleCursor')
  }
  assert.equal(reads, 0)
  for (const revoked of [undefined, compacted, renewed]) {
    let current: ReadScope | undefined = scope
    assert.equal(readExchange(query, {
      grant: () => current,
      load() { current = revoked; return journal },
    }), 'denied')
  }
  const updated = history({ scope: compacted, rows: [row(8)], complete: false, missing: [{ from: 5, to: 7 }] })
  assert.deepEqual(readExchange(query, updated), {
    scope: compacted, entries: [{ position: 8, role: 'assistant', excerpt: 'Line 8' }],
    gaps: [{ from: 5, to: 7 }, 'omitted'],
  })
})

test('a transfer preserves the old worker’s attribution, visible gaps and redactions for a reused child ID', () => {
  const previous = { ...source, attempt: '6' }
  const rows: JournalRow[] = [
    { ...row(7), source: previous, excerpt: 'Earlier', toolArguments: 'private' },
    { ...row(7), excerpt: 'Now', cause: 'e4' },
    { ...row(8), source: previous, visibility: 'hidden', excerpt: 'private' },
    { ...row(7), source: { ...source, child: 'other' }, excerpt: 'private' },
  ]
  const earlier = { ...scope, source: previous }
  const prior = readExchange({ ...query, source: previous }, history({
    scope: earlier, rows, complete: true, missing: [{ from: 1, to: 3 }],
  }))
  assert.deepEqual(prior, {
    scope: earlier, entries: [{ position: 7, role: 'assistant', excerpt: 'Earlier' }],
    gaps: [{ from: 1, to: 3 }, 'omitted'],
  })
  assert.deepEqual(readExchange(query, history({ ...journal, rows })), {
    scope, entries: [{ position: 7, role: 'assistant', excerpt: 'Now', cause: 'e4' }], gaps: [],
  })
})

test('hidden positions, counts, event links and times never change the visible page or cursor', () => {
  const hidden = (position: number): JournalRow => ({
    ...row(position), visibility: 'hidden', excerpt: 'private', occurredMs: 12, recorded: 'e4', cause: 'e6',
  })
  const shown = [row(2), row(7), row(8)]
  const first = readExchange(query, history({ ...journal, rows: [...shown, hidden(1)] }))
  assert.deepEqual(first, {
    scope, entries: [
      { position: 7, role: 'assistant', excerpt: 'Line 7' },
      { position: 8, role: 'assistant', excerpt: 'Line 8' },
    ], gaps: ['omitted'], next: { ...scope, before: 7 },
  })
  for (const positions of [[6], [12], [0, 1, 3, 4, 6, 20]]) {
    const host = history({ ...journal, rows: [...positions.map(hidden), ...shown] })
    assert.deepEqual(readExchange(query, host), first)
    assert.deepEqual(readExchange({ ...query, before: first.next }, host), {
      scope, entries: [{ position: 2, role: 'assistant', excerpt: 'Line 2' }], gaps: ['omitted'],
    })
  }
})

test('a missing journal, a hidden page and an empty verified snapshot remain distinguishable where authorized', () => {
  const gap = { scope, entries: [], gaps: ['omitted'] }
  assert.deepEqual(readExchange(query, { grant: () => scope, load: () => undefined }), gap)
  assert.deepEqual(readExchange(query, history({ ...journal, rows: [], complete: false })), gap)
  assert.deepEqual(readExchange(query, history({ ...journal, rows: [{ ...row(7), visibility: 'hidden' }] })), gap)
  assert.deepEqual(readExchange(query, history({ ...journal, rows: [] })), { scope, entries: [], gaps: [] })
})

test('a host sees a bounded read and the reader refuses to scan an oversized export', () => {
  let requested = 0, touched = false
  const oversized = Array<JournalRow>(5001)
  Object.defineProperty(oversized, 0, { get() { touched = true; return row(0) } })
  const result = readExchange(query, {
    grant: () => scope,
    load(_scope, maxRows) {
      requested = maxRows
      return { ...journal, rows: oversized }
    },
  })
  assert.equal(requested, 5000)
  assert.equal(touched, false)
  assert.deepEqual(result, { scope, entries: [], gaps: ['omitted'] })
})

test('every change to the eight source IDs, journal or grant fences the original cursor before lookup', () => {
  const first = readExchange(query, history())
  assert.ok(typeof first === 'object' && first.next)
  const original = JSON.parse(JSON.stringify(first.next))
  let reads = 0, denied = 0, stale = 0
  for (let mask = 1; mask < 1024; mask++) {
    const target = {
      project: mask & 1 ? 'product' : source.project,
      repository: mask & 2 ? 'B' : source.repository,
      ticket: mask & 4 ? 'T4:open3' : source.ticket,
      account: mask & 8 ? 'codex:two' : source.account,
      run: mask & 16 ? 'other-run' : source.run,
      attempt: mask & 32 ? '8' : source.attempt,
      session: mask & 64 ? 'B' : source.session,
      child: mask & 128 ? undefined : source.child,
    }
    const changed = {
      source: target, revision: mask & 256 ? 'v2' : scope.revision, grant: mask & 512 ? 'g2' : scope.grant,
    }
    const host: History = {
      grant: () => changed,
      load() { reads++; return journal },
    }
    const input = { source: target, limit: 1, before: original }
    assert.equal(readExchange(input, host), 'staleCursor', 'cursor drift ' + mask)
    stale++
    if (mask & 255) {
      assert.equal(readExchange(query, host), 'denied', 'foreign grant ' + mask)
      denied++
      const foreign = { ...row(7), source: target, excerpt: 'private' }
      const mixed = history({ ...journal, rows: [foreign, ...journal.rows, foreign] })
      assert.deepEqual(readExchange(query, mixed), first, 'foreign entry ' + mask)
    }
    const wrongSnapshot = { ...journal, scope: changed }
    assert.equal(readExchange(query, { grant: () => scope, load: () => wrongSnapshot }),
      'staleCursor', 'wrong snapshot ' + mask)
  }
  assert.deepEqual({ reads, denied, stale }, { reads: 0, denied: 1020, stale: 1023 })
})

test('all six journal permutations and eight visibility patterns match an independent page table', () => {
  const expected = [
    { last: [], earlier: [] },
    { last: [1], earlier: [] },
    { last: [4], earlier: [] },
    { last: [1, 4], earlier: [] },
    { last: [8], earlier: [] },
    { last: [1, 8], earlier: [] },
    { last: [4, 8], earlier: [] },
    { last: [4, 8], earlier: [1] },
  ]
  let cases = 0
  for (const [mask, { last, earlier }] of expected.entries()) {
    const samples = [1, 4, 8].map((n, i): JournalRow =>
      mask & (1 << i) ? row(n) : { ...row(n), visibility: 'hidden', excerpt: 'private' })
    for (const order of [[0,1,2], [0,2,1], [1,0,2], [1,2,0], [2,0,1], [2,1,0]]) {
      const host = history({ ...journal, rows: order.map(i => samples[i]) })
      const page = readExchange(query, host)
      assert.ok(typeof page === 'object')
      assert.deepEqual(page.entries.map(e => e.position), last, 'wrong visible positions')
      assert.deepEqual(page.gaps, mask === 7 ? [] : ['omitted'])
      assert.doesNotMatch(JSON.stringify(page), /private/)
      assert.equal(page.next?.before, earlier.length ? 4 : undefined)
      if (page.next) {
        const older = readExchange({ ...query, before: page.next }, host)
        assert.ok(typeof older === 'object' && !older.next)
        assert.deepEqual(older.entries.map(e => e.position), earlier)
      }
      cases++
    }
  }
  assert.equal(cases, 48)
})

test('invalid limits, missing grants and unqualified IDs stop before resolving the saved session', () => {
  let reads = 0
  const load = () => { reads++; return journal }
  const host = { grant: () => scope, load }
  for (const limit of [0, -1, 201, 1.5, Infinity, NaN]) assert.equal(readExchange({ ...query, limit }, host), 'denied')
  for (const before of [NaN, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(readExchange({ ...query, before }, host), 'staleCursor')
    assert.equal(readExchange({ ...query, before: { ...scope, before } }, host), 'staleCursor')
  }
  for (const field of Object.keys(source)) {
    const unqualified = { ...source, [field]: ' ' }
    assert.equal(readExchange({ ...query, source: unqualified }, {
      grant: () => ({ ...scope, source: unqualified }), load,
    }), 'denied')
  }
  for (const grant of [undefined, { ...scope, grant: '' }, { ...scope, revision: ' ' }]) {
    assert.equal(readExchange(query, { grant: () => grant, load }), 'denied')
  }
  assert.equal(readExchange(query, { grant() { throw Error('private') }, load }), 'denied')
  assert.equal(reads, 0)
})

test('zero and the last reachable position survive replay. Invalid or duplicated positions make a gap.', () => {
  const end = Number.MAX_SAFE_INTEGER
  const host = history({ ...journal, rows: [row(end - 1), row(0)] })
  const latest = readExchange({ source, limit: 1 }, host)
  assert.ok(typeof latest === 'object' && latest.next)
  assert.deepEqual(latest.entries.map(entry => entry.position), [end - 1])
  const earliest = readExchange({ source, before: latest.next, limit: 1 }, host)
  assert.ok(typeof earliest === 'object' && !earliest.next)
  assert.deepEqual(earliest.entries.map(entry => entry.position), [0])
  assert.deepEqual(readExchange({ ...query, before: 0 }, host), { scope, entries: [], gaps: [] })
  const damaged: JournalRow[][] = [
    [row(7), row(7)], [row(7), { ...row(7), visibility: 'hidden' }],
    [row(7), row(12), row(12)], ...[-1, 1.5, NaN, Infinity, end, end + 1].map(n => [row(7), row(n)]),
  ]
  for (const rows of damaged) {
    assert.deepEqual(readExchange(query, history({ ...journal, rows })), { scope, entries: [], gaps: ['omitted'] })
  }
})

test('only disclosable missing ranges survive and a sparse journal alone implies no loss', () => {
  const base = { ...journal, rows: [row(1), row(8)] }
  const result = readExchange(query, history(base))
  assert.ok(typeof result === 'object')
  assert.deepEqual(result.gaps, [])
  const marker = { from: 2, to: 4, reason: 'private' }
  const missing = [marker, { from: 6, to: 7 }]
  const page = readExchange(query, history({ ...base, missing }))
  marker.from = 0
  assert.deepEqual(page, { ...result, gaps: [{ from: 2, to: 4 }, { from: 6, to: 7 }] })
  for (const ranges of [
    [{ from: -1, to: 2 }], [{ from: 5, to: 2 }], [{ from: 3, to: 8 }],
    [{ from: 2, to: 3 }, { from: 3, to: 4 }], [{ from: 2, to: NaN }],
  ]) {
    assert.deepEqual(readExchange(query, history({ ...base, missing: ranges })), {
      scope, entries: [], gaps: ['omitted'],
    })
  }
})

test('a saved read projects only approved scalars and never touches private payloads or a live session', () => {
  const restricted = () => { throw Error('private field was read') }
  const saved = {
    ...row(7), get toolArguments() { return restricted() },
    get metadata() { return restricted() },
  }
  const hidden = { ...row(4), visibility: 'hidden' as const, get excerpt() { return restricted() } }
  const foreign = { ...row(4), source: { ...source, run: 'other' }, get position() { return restricted() } }
  const events: string[] = []
  const host = {
    grant() {
      events.push('check access')
      return { ...scope, token: 'private' }
    },
    load(authorized: ReadScope) {
      events.push('load')
      assert.deepEqual(authorized, scope)
      return { scope, rows: [hidden, saved, foreign], complete: true }
    },
    resume() { events.push('resume') },
  }
  const input = { ...query, source: { ...source, token: 'private' } }
  assert.deepEqual(readExchange(input, host), {
    scope, entries: [{ position: 7, role: 'assistant', excerpt: 'Line 7' }], gaps: ['omitted'],
  })
  assert.deepEqual(events, ['check access', 'load', 'check access'])
  assert.equal(readExchange(query, { ...host, load: restricted }), 'denied')
})

test('malformed journal payloads neither manufacture a complete empty conversation nor expose raw records', () => {
  const gap = { scope, entries: [], gaps: ['omitted'] }
  for (const changed of [
    { excerpt: { token: 'private' } }, { role: 'private' }, { recorded: [] }, { cause: {} }, { occurredMs: Infinity },
  ]) {
    const malformed = { ...row(7), ...changed } as JournalRow
    assert.deepEqual(readExchange(query, history({ ...journal, rows: [malformed] })), gap)
  }
  for (const item of [null, { ...row(7), source: undefined }, { ...row(7), source: {} }]) {
    const rows = [row(6), item as JournalRow, row(8)]
    assert.deepEqual(readExchange(query, history({ ...journal, rows })), gap)
  }
  const missing = Array.from({ length: 201 }, (_, n) => ({ from: n, to: n }))
  assert.deepEqual(readExchange(query, history({ ...journal, missing, rows: [] })), gap)
  const broken = { grant: () => scope, load: () => false as unknown as Snapshot }
  assert.deepEqual(readExchange(query, broken), gap)
})

test('a full export at both bounds pages back to zero without losing or repeating an entry', () => {
  const rows = Array.from({ length: 5_000 }, (_, n) => row(4999 - n))
  const host = history({ scope, rows, complete: true })
  let before: Cursor | undefined
  for (let step = 0; step < 25; step++) {
    const page = readExchange({ source, limit: 200, before }, host)
    assert.ok(typeof page === 'object')
    const first = 4800 - 200 * step
    assert.deepEqual(page.entries.map(entry => entry.position), Array.from({ length: 200 }, (_, n) => first + n))
    assert.deepEqual(page.gaps, [])
    assert.equal(page.next?.before, first || undefined)
    before = page.next
  }
})
