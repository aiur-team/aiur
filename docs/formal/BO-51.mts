// implementation/components/BO-51.md · integration/reviews/40-52.md § V1-51-A–D
// #9255–9258. V0 anchor_resolver.ex at 9fa063c5 supplies the historical match order.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-51',
  scope: 'Page one saved conversation, match a run event to visible evidence and separately describe the original session.',
  assumptions: [
    'The reader authenticates before lookup. The host preserves the read grant through disclosure or withholds the response. The journal pins immutable sparse positions, recorded call references, omissions and a revision for each scoped snapshot.',
    'The event owner supplies a stable run, attempt and child identity. Text marked displayable has already passed field-level redaction.',
    'A live status refers to the independently verified provider account and original session. Only Session Launcher can resolve a join reference.',
  ],
  invariants: [
    'A changed grant or journal invalidates a cursor. Scoped positions are unique nonnegative safe integers below the maximum, which is reserved for an exclusive cursor. A foreign account, repository, attempt or child cannot supply text, an anchor or a session.',
    'Only a unique recorded link in a complete authorized attempt can support an exact citation. Prefer that link across authorized earlier pages. A gap reveals neither hidden counts nor contents.',
    'A missing journal preserves only the authorized attempt and a gap. Reading never sends, attaches or starts an agent.',
  ],
  progress: 'A fresh read can find a newly linked entry. Compaction can remove it. A provider timeout leaves authorized history readable without a join reference.',
  exclusions: [
    'One event, bounded pages and synthetic source identifiers. Real provider exports, journal consistency, field redaction, permissions and session recovery need independent checks.',
  ],
  tickets: {
    'V1-51-A': 'Scope every cursor to the authorized snapshot. Return ordered entries and visible omission markers.',
    'V1-51-B': 'Prefer one recorded anchor. Mark causal, nearby, missing and ambiguous matches without upgrading by time alone.',
    'V1-51-C': 'Describe the original session only under a live grant, independently of saved read access.',
    'V1-51-D': 'Re-evaluate a decision after late evidence, compaction, transfer or revocation. Keep a missing journal explicit.',
  },
} as const

type Source = {
  project: 'factory' | 'product', repository: 'R' | 'S', account: 'A' | 'B'
  run: 1 | 2, attempt: 'X' | 'Y', session: 'one' | 'two', child: 'a' | 'b'
}
type Scope = { source: Source, revision: 1 | 2, grant: 1 | 2 }
type Cursor = Scope & { before: number }
type Entry = {
  source: Source, position: number, timestamp: 1 | 2
  recorded?: 'e4' | 'other', cause?: 'e4'
  visibility: 'visible' | 'hidden', excerpt: string, toolArguments: string
}
type Page = {
  state: 'read', attempt: Source['attempt'], gaps: boolean
  entries: { position: number, excerpt: string }[]
  match: 'exact' | 'ambiguous' | 'causal' | 'nearby' | 'missing'
  citation?: { source: Source, position: number, event: 'e4', earlierPage?: true }
  next?: Cursor
}
type Query = {
  scope: Scope, readGrant?: Scope, limit: 1 | 2, cursor: Cursor
  event: { source: Source, id: 'e4', timestamp: 1 }
}
type Snapshot = { scope: Scope, rows: readonly Entry[], complete: boolean }
const source: Source = { project: 'factory', repository: 'R', account: 'A', run: 1, attempt: 'X', session: 'one', child: 'a' }
const scope: Scope = { source, revision: 1, grant: 1 }
const query: Query = {
  scope, readGrant: scope, limit: 2, cursor: { ...scope, before: 9 },
  event: { source, id: 'e4', timestamp: 1 },
}
const row: Entry = { source, position: 7, timestamp: 1, visibility: 'visible', excerpt: 'decision', toolArguments: 'private' }

function same(a: Source, b: Source) {
  return a.project === b.project && a.repository === b.repository && a.account === b.account &&
    a.run === b.run && a.attempt === b.attempt && a.session === b.session && a.child === b.child
}
const bound = (a: Scope, b: Scope) => same(a.source, b.source) && a.revision === b.revision && a.grant === b.grant

type Rules = {
  positions: (scoped: readonly Entry[]) => boolean,
  order: (eligible: Entry[]) => Entry[],
  search: (before: readonly Entry[], page: readonly Entry[]) => readonly Entry[],
  linked: (entry: Entry, event: Query['event']) => boolean,
}
const validBound = (n: number) => Number.isSafeInteger(n) && n >= 0
const authorized: Rules = {
  positions: rows => rows.every(e => validBound(e.position) && e.position < Number.MAX_SAFE_INTEGER) &&
    new Set(rows.map(e => e.position)).size === rows.length,
  order: rows => rows.sort((a, b) => a.position - b.position),
  search: before => before,
  linked: (entry, event) => entry.recorded === event.id,
}

export function decide(q: Query, load: () => Snapshot | undefined): Page | 'denied' | 'staleCursor' {
  return project(authorized, q, load)
}

function project(rules: Rules, q: Query, load: () => Snapshot | undefined): Page | 'denied' | 'staleCursor' {
  const { source } = q.scope
  if (!q.readGrant || !bound(q.scope, q.readGrant)) return 'denied'
  if (!bound(q.scope, q.cursor) || !validBound(q.cursor.before)) return 'staleCursor'
  const snapshot = load()
  const page: Page = { state: 'read', attempt: source.attempt, gaps: true, entries: [], match: 'missing' }
  if (!snapshot) return page
  if (!bound(q.scope, snapshot.scope)) return 'staleCursor'

  const scoped = snapshot.rows.filter(entry => same(source, entry.source))
  // BO-51.md:137–157. A damaged source has no reliable order or position
  // to cite. Use the same gap as a missing journal until the revision changes.
  if (!rules.positions(scoped)) return page
  // Compute the omission bit on the snapshot. Let only authorized entries fill
  // the page or choose a cursor, otherwise short pages reveal hidden counts.
  page.gaps = !snapshot.complete || scoped.some(entry => entry.visibility === 'hidden')
  const before = rules.order(scoped.filter(entry => entry.visibility === 'visible' && entry.position < q.cursor.before))
  const visible = before.slice(-q.limit)
  if (before.length > q.limit) page.next = { ...q.scope, before: visible[0].position }
  page.entries = visible.map(({ position, excerpt }) => ({ position, excerpt }))
  if (!same(q.event.source, source)) return page
  // The cursor bounds the search. The page size limits excerpts, not the
  // strength of a link already visible to this reader in that earlier range.
  const candidates = rules.search(before, visible)
  const anchor = candidates.find(entry => rules.linked(entry, q.event))
  if (anchor) {
    // Refuse a citation on incomplete coverage. Do not reveal whether an
    // inaccessible entry was the duplicate, or indeed linked this event at all.
    if (page.gaps || scoped.filter(entry => rules.linked(entry, q.event)).length !== 1) {
      page.match = 'ambiguous'
    } else {
      page.match = 'exact'
      page.citation = { source, position: anchor.position, event: q.event.id }
      if (!visible.includes(anchor)) page.citation.earlierPage = true
    }
  } else if (candidates.some(entry => entry.cause === q.event.id)) page.match = 'causal'
  else if (candidates.some(entry => entry.timestamp === q.event.timestamp)) page.match = 'nearby'
  return page
}

test('BO-51 · sort and redact a bounded page, preserve gaps and page backward', () => {
  const rows: Entry[] = [
    { ...row, position: 8, visibility: 'hidden', excerpt: 'secret' },
    { ...row, position: 6 }, row, { ...row, position: 9 },
  ]
  const load = () => ({ scope, rows, complete: true })
  const page = decide({ ...query, limit: 1 }, load)
  assert.deepEqual(page, {
    state: 'read', attempt: 'X', gaps: true, match: 'nearby',
    entries: [{ position: 7, excerpt: 'decision' }],
    next: { ...scope, before: 7 },
  })
  assert.ok(page.next)
  const previous = decide({ ...query, cursor: page.next }, load)
  assert.ok(typeof previous !== 'string')
  assert.deepEqual(previous.entries, [{ position: 6, excerpt: 'decision' }])
  assert.equal(previous.next, undefined)
})

function inspect(rows: readonly Entry[], q = query): Page {
  const result = decide(q, () => ({ scope: q.scope, rows, complete: true }))
  assert.ok(typeof result !== 'string')
  return result
}

test('BO-51 · a recorded event changes the match. Compaction erases the citation and invalidates the cursor.', () => {
  const near = { ...row, position: 17 }
  const exact = { ...row, recorded: 'e4', position: 18 } as const
  const q = { ...query, cursor: { ...scope, before: 19 } }
  assert.equal(inspect([near], q).match, 'nearby')
  assert.equal(inspect([{ ...near, cause: 'e4' }], q).match, 'causal')
  const late = inspect([near, exact], q)
  assert.equal(late.match, 'exact')
  assert.deepEqual(late.citation, { source, position: 18, event: 'e4' })
  const moved: Scope = { ...scope, revision: 2 }
  const compacted = () => ({ scope: moved, rows: [near], complete: false })
  assert.equal(decide(q, compacted), 'staleCursor')
  const refreshed = decide({ ...q, scope: moved, readGrant: moved, cursor: { ...moved, before: 19 } }, compacted)
  assert.ok(typeof refreshed !== 'string')
  assert.equal(refreshed.match, 'nearby')
  assert.equal(refreshed.gaps, true)
  assert.equal(refreshed.citation, undefined)
  assert.deepEqual(decide(q, () => undefined), {
    state: 'read', attempt: 'X', match: 'missing', entries: [], gaps: true,
  })
})

type Live = { source: Source, state: 'active' | 'ended' | 'timeout', current: boolean }
export function describeSession(requested: Source, joinGrant: Source | undefined, live: Live) {
  if (!joinGrant || !same(requested, joinGrant)) return 'denied'
  if (!live.current || !same(requested, live.source) || live.state === 'timeout') return 'unknown'
  return live.state === 'ended' ? 'gone' : 'opaque-join-reference'
}

test('BO-51 · exhaust nine independent scope changes. Deny before lookup and keep live access separate.', () => {
  let reads = 0
  const load = () => { reads++; return { scope, rows: [row], complete: true } }
  const live: Live = { source, current: true, state: 'active' }
  const { readGrant, ...revoked } = query
  assert.ok(readGrant)
  assert.equal(decide(revoked, load), 'denied')
  assert.equal(describeSession(source, undefined, live), 'denied')
  assert.equal(describeSession(source, source, live), 'opaque-join-reference')
  assert.equal(describeSession(source, source, { ...live, state: 'ended' }), 'gone')
  assert.equal(describeSession(source, source, { ...live, state: 'timeout' }), 'unknown')
  assert.equal(describeSession(source, source, { ...live, current: false }), 'unknown')
  for (let drift = 1; drift < 512; drift++) {
    const different: Source = {
      project: drift & 1 ? 'product' : 'factory', repository: drift & 2 ? 'S' : 'R',
      account: drift & 4 ? 'B' : 'A', run: drift & 8 ? 2 : 1, attempt: drift & 16 ? 'Y' : 'X',
      session: drift & 32 ? 'two' : 'one', child: drift & 64 ? 'b' : 'a',
    }
    const stale: Scope = { source: different, revision: drift & 128 ? 2 : 1, grant: drift & 256 ? 2 : 1 }
    assert.equal(decide({ ...query, readGrant: stale }, load), 'denied')
    assert.equal(decide({ ...query, cursor: { ...stale, before: 9 } }, load), 'staleCursor')
    if (drift & 127) {
      const foreign: Entry = { ...row, source: different, recorded: 'e4', excerpt: 'private' }
      assert.deepEqual(inspect([foreign]).entries, [])
      assert.equal(inspect([{ ...row, recorded: 'e4' }], { ...query, event: { ...query.event, source: different } }).match, 'missing')
      assert.equal(describeSession(source, source, { ...live, source: different }), 'unknown')
    }
  }
  assert.equal(reads, 0)
  assert.ok(typeof decide(query, load) !== 'string')
  assert.equal(reads, 1)
})

function anchorOracle(check: typeof decide) {
  const candidates: Entry[] = [
    { ...row, timestamp: 2 },
    row,
    { ...row, cause: 'e4' },
    { ...row, recorded: 'e4' },
    { ...row, recorded: 'e4', visibility: 'hidden', excerpt: 'secret' },
  ]
  const expected = [
    ['missing', 'nearby', 'causal', 'exact', 'missing'],
    ['nearby', 'nearby', 'causal', 'exact', 'nearby'],
    ['causal', 'causal', 'causal', 'exact', 'causal'],
    ['exact', 'exact', 'exact', 'ambiguous', 'ambiguous'],
    ['missing', 'nearby', 'causal', 'ambiguous', 'missing'],
  ]
  let cases = 0
  for (const [i, a] of candidates.entries()) for (const [j, b] of candidates.entries()) {
    const second = { ...b, position: 8 }
    for (const entries of [[a, second], [second, a]]) for (const limit of [2, 1] as const) {
      const page = check({ ...query, limit }, () => ({ rows: entries, complete: true, scope }))
      assert.ok(typeof page !== 'string')
      const permitted = [...(i === 4 ? [] : [7]), ...(j === 4 ? [] : [8])]
      assert.deepEqual(page.entries.map(e => e.position), permitted.slice(-limit), 'wrong journal order')
      assert.equal(page.next?.before, permitted.length > limit ? 8 : undefined)
      assert.equal(page.match, expected[i][j], 'wrong anchor for rows ' + i + '/' + j + ' at limit ' + limit)
      assert.equal(page.gaps, i === 4 || j === 4)
      assert.equal(page.citation?.position, expected[i][j] === 'exact' ? i === 3 ? 7 : 8 : undefined)
      assert.equal(!!page.citation?.earlierPage, expected[i][j] === 'exact' && i === 3 && limit === 1)
      assert.doesNotMatch(JSON.stringify(page), /secret|private/)
      cases++
    }
  }
  assert.equal(cases, 100)
}

test('BO-51 · the same 100 anchor and order cases reject timestamp-only, page-only and unsorted projections', () => {
  anchorOracle(decide)
  const variant = (patch: Partial<Rules>): typeof decide => (q, load) => project({ ...authorized, ...patch }, q, load)
  const timeOnly = variant({ linked: (entry, event) => entry.timestamp === event.timestamp })
  assert.throws(() => anchorOracle(timeOnly), /wrong anchor for rows 0\/1 at limit 2/)
  assert.throws(() => anchorOracle(variant({ order: entries => entries })), /wrong journal order/)
  assert.throws(() => anchorOracle(variant({ search: (_, page) => page })), /wrong anchor for rows 1\/0 at limit 1/)
  const sibling: Entry = { ...row, source: { ...source, attempt: 'Y' }, recorded: 'e4' }
  assert.equal(inspect([sibling]).match, 'missing')
  assert.equal(inspect([sibling, { ...row, position: 8 }]).match, 'nearby')
})

test('BO-51 · paging cannot hide an ambiguous anchor on a different page', () => {
  const exact: Entry = { ...row, recorded: 'e4' }
  const split = inspect([exact, { ...exact, position: 8 }], { ...query, limit: 1 })
  assert.equal(split.entries.length, 1)
  assert.equal(split.match, 'ambiguous')
  assert.equal(split.citation, undefined)
})

test('BO-51 · a hidden duplicate cannot support a citation, even if only one row is displayed', () => {
  const shown: Entry = { ...row, recorded: 'e4' }
  const privateRow: Entry = { ...shown, position: 8, visibility: 'hidden', excerpt: 'secret' }
  const page = inspect([shown, privateRow])
  assert.deepEqual(page, {
    state: 'read', attempt: 'X', match: 'ambiguous', entries: [{ position: 7, excerpt: 'decision' }], gaps: true,
  })
  const incomplete = decide(query, () => ({ rows: [shown], complete: false, scope }))
  assert.ok(typeof incomplete !== 'string')
  assert.equal(incomplete.citation, undefined)
  assert.equal(incomplete.gaps, true)
})

test('BO-51 · a gap discloses neither hidden count nor positions, even through pagination', () => {
  const shared: Entry[] = [{ ...row, position: 2 }, { ...row, recorded: 'e4' }]
  const hidden: Entry = { ...row, recorded: 'e4', position: 8, visibility: 'hidden', excerpt: 'secret' }
  const q = { ...query, limit: 1 } as const
  const page = inspect([...shared, hidden], q)
  assert.deepEqual(page, {
    state: 'read', attempt: 'X', match: 'ambiguous', gaps: true,
    entries: [{ position: 7, excerpt: 'decision' }], next: { ...scope, before: 7 },
  })
  const unrelated = { ...hidden, recorded: 'other' } as const
  assert.deepEqual(inspect([...shared, unrelated], q), page)
  assert.deepEqual(inspect([...shared, hidden, { ...unrelated, position: 6 }, { ...hidden, position: 5 }], q), page)
  assert.deepEqual(inspect([hidden]), inspect([hidden, { ...hidden, position: 5 }, { ...hidden, position: 6 }]))
})

test('BO-51 · a nearby excerpt on the latest page cannot eclipse an older exact link', () => {
  const linked: Entry = { ...row, recorded: 'e4', position: 6, excerpt: 'older' }
  const q = { ...query, limit: 1 } as const
  const page = inspect([row, linked], q)
  assert.deepEqual(page, {
    state: 'read', attempt: 'X', gaps: false, entries: [{ position: 7, excerpt: 'decision' }],
    match: 'exact', citation: { source, event: 'e4', position: 6, earlierPage: true },
    next: { ...scope, before: 7 },
  })
  assert.ok(page.next)
  const earlier = inspect([row, linked], { ...q, cursor: page.next })
  assert.deepEqual(earlier.entries, [{ position: 6, excerpt: 'older' }])
  assert.deepEqual(earlier.citation, { source, event: 'e4', position: 6 })
  const hidden: Entry = { ...linked, visibility: 'hidden' }
  const masked = inspect([row, hidden], q)
  assert.deepEqual(masked, inspect([row, { ...hidden, recorded: 'other', position: 5 }], q))
  assert.equal(masked.match, 'nearby')
  assert.equal(masked.gaps, true)
  assert.equal(masked.citation, undefined)
  assert.equal(masked.next, undefined)
})

function positionOracle(check: typeof decide) {
  const q = { ...query, limit: 1 } as const
  const gap: Page = { state: 'read', attempt: 'X', gaps: true, entries: [], match: 'missing' }
  const anchor: Entry = { ...row, recorded: 'e4', excerpt: 'linked' }
  const read = (rows: Entry[]) => check(q, () => ({ scope, rows, complete: true }))
  // A scalar cursor cannot page through a tie. Validate under the exact source,
  // before filtering either hidden rows or rows after the requested position.
  for (const conflict of [row, anchor, { ...row, visibility: 'hidden' } as const]) {
    assert.deepEqual(read([anchor, conflict]), gap, 'collision gave a position to two entries')
    assert.deepEqual(read([conflict, anchor]), gap, 'permutation changed a collision')
  }
  const beyond = { ...row, position: 12 }
  assert.deepEqual(read([anchor, beyond, beyond]), gap, 'partial window hid a collision')
  const foreign = { ...row, source: { ...source, attempt: 'Y' } } as const
  const intact = read([anchor])
  assert.deepEqual(read([foreign, anchor, foreign]), intact, 'unrelated source invalidated a page')
  assert.ok(typeof intact !== 'string' && intact.match === 'exact')
  for (const bad of [-1, 2.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(read([{ ...anchor, position: bad }]), gap, 'invalid position was admitted')
    assert.equal(check({ ...q, cursor: { ...q.cursor, before: bad } }, () => assert.fail('invalid cursor reached storage')), 'staleCursor')
  }
  const sentinel = Number.MAX_SAFE_INTEGER
  const high = { ...q, cursor: { ...q.cursor, before: sentinel } }
  const highest = { ...anchor, position: sentinel - 1 }
  assert.deepEqual(check(high, () => ({ scope, rows: [{ ...anchor, position: sentinel }], complete: true })),
    gap, 'sentinel became an unreachable journal position')
  const reached = check(high, () => ({ scope, rows: [highest], complete: true }))
  assert.ok(typeof reached !== 'string')
  assert.deepEqual(reached.citation, { source, event: 'e4', position: sentinel - 1 })
  const fresh: Scope = { ...scope, revision: 2 }
  const repaired: Snapshot = { scope: fresh, rows: [{ ...anchor, position: 0 }, row], complete: true }
  assert.equal(check(q, () => repaired), 'staleCursor')
  const renewed = { ...q, scope: fresh, readGrant: fresh, cursor: { ...fresh, before: 9 } }
  const last = check(renewed, () => repaired)
  assert.ok(typeof last !== 'string' && last.next && last.citation?.earlierPage === true)
  const found = check({ ...renewed, cursor: last.next }, () => repaired)
  assert.ok(typeof found !== 'string')
  assert.deepEqual(found.entries, [{ position: 0, excerpt: 'linked' }])
  assert.deepEqual(found.citation, { source, event: 'e4', position: 0 })
  assert.equal(found.next, undefined)
}

test('BO-51 · a collision never gives an unreachable citation. A repaired revision can be paged.', () => {
  positionOracle(decide)
  const variant = (positions: Rules['positions']): typeof decide => (q, load) =>
    project({ ...authorized, positions }, q, load)
  const afterMasking = variant(rows => authorized.positions(rows.filter(r => r.visibility === 'visible')))
  const uniqueOnly = variant(rows => new Set(rows.map(r => r.position)).size === rows.length)
  const allowSentinel = variant(rows => rows.every(e => validBound(e.position)) &&
    new Set(rows.map(r => r.position)).size === rows.length)
  assert.throws(() => positionOracle(variant(() => true)), /collision gave a position to two entries/)
  assert.throws(() => positionOracle(afterMasking), /collision gave a position to two entries/)
  assert.throws(() => positionOracle(uniqueOnly), /invalid position was admitted/)
  assert.throws(() => positionOracle(allowSentinel), /sentinel became an unreachable journal position/)
})
