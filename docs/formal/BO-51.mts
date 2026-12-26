// implementation/components/BO-51.md · integration/reviews/40-52.md § V1-51-A–D
// #9255–9258. V0 anchor_resolver.ex at 9fa063c5 supplies the historical match order.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-51',
  scope: 'Page one saved conversation, match a run event to visible evidence and separately describe the original session.',
  assumptions: [
    'The reader authenticates a grant before storage lookup. The journal pins immutable sparse positions, recorded call references, omissions and a revision for each scoped snapshot.',
    'The event owner supplies a stable run, attempt and child identity. Text marked displayable has already passed field-level redaction.',
    'A live status refers to the independently verified provider account and original session. Only Session Launcher can resolve a join reference.',
  ],
  invariants: [
    'A changed grant or journal invalidates a cursor. A foreign account, repository, attempt or child cannot supply text, an anchor or a session.',
    'Only a unique recorded link in a complete authorized attempt can support an exact citation. Causal and nearby context remain labeled. A gap reveals neither hidden counts nor contents.',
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
  citation?: { source: Source, position: number, event: 'e4' }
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

export function decide(q: Query, load: () => Snapshot | undefined): Page | 'denied' | 'staleCursor' {
  const { source } = q.scope
  if (!q.readGrant || !bound(q.scope, q.readGrant)) return 'denied'
  if (!bound(q.scope, q.cursor)) return 'staleCursor'
  const snapshot = load()
  const page: Page = { state: 'read', attempt: source.attempt, gaps: true, entries: [], match: 'missing' }
  if (!snapshot) return page
  if (!bound(q.scope, snapshot.scope)) return 'staleCursor'

  const scoped = snapshot.rows.filter(entry => same(source, entry.source))
  // Compute the omission bit on the snapshot. Let only authorized entries fill
  // the page or choose a cursor, otherwise short pages reveal hidden counts.
  page.gaps = !snapshot.complete || scoped.some(entry => entry.visibility === 'hidden')
  const before = scoped.filter(entry => entry.visibility === 'visible' && entry.position < q.cursor.before)
    .sort((a, b) => a.position - b.position)
  const visible = before.slice(-q.limit)
  if (before.length > q.limit) page.next = { ...q.scope, before: visible[0].position }
  page.entries = visible.map(({ position, excerpt }) => ({ position, excerpt }))
  if (!same(q.event.source, source)) return page
  const anchor = visible.find(entry => entry.recorded === q.event.id)
  if (anchor) {
    // Refuse a citation on incomplete coverage. Do not reveal whether an
    // inaccessible entry was the duplicate, or indeed linked this event at all.
    if (page.gaps || scoped.filter(entry => entry.recorded === q.event.id).length !== 1) {
      page.match = 'ambiguous'
    } else {
      page.match = 'exact'
      page.citation = { source, position: anchor.position, event: q.event.id }
    }
  } else if (visible.some(entry => entry.cause === q.event.id)) page.match = 'causal'
  else if (visible.some(entry => entry.timestamp === q.event.timestamp)) page.match = 'nearby'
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

test('BO-51 · exhaust two record positions, five evidence classes and both arrival orders', () => {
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
    for (const entries of [[a, second], [second, a]]) {
      const page = inspect(entries)
      assert.equal(page.match, expected[i][j])
      assert.equal(page.gaps, i === 4 || j === 4)
      assert.equal(page.citation?.position, expected[i][j] === 'exact' ? i === 3 ? 7 : 8 : undefined)
      assert.doesNotMatch(JSON.stringify(page), /secret|private/)
      cases++
    }
  }
  assert.equal(cases, 50)
})

test('BO-51 · negative control: the same timestamp on a sibling attempt invents an exact citation', () => {
  const sibling: Entry = { ...row, source: { ...source, attempt: 'Y' }, recorded: 'e4' }
  const timeOnly = (entries: Entry[]) => entries.some(e => e.timestamp === query.event.timestamp)
  assert.equal(timeOnly([sibling]), true)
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
