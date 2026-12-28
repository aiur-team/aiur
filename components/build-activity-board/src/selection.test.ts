import assert from 'node:assert/strict'
import test from 'node:test'
import { projectActivity } from './selection.ts'

const A = { repository: 'org/A', grant: 'a1', revision: 'r1' } as const
const B = { repository: 'org/B', grant: 'b1', revision: 'r1' } as const
const seven = { id: '7', generation: 'first' } as const
const a = { ...seven, title: 'North', lifecycle: 'Open', feature: 'F', pauses: [], blockers: [] } as const
const job = { ...seven, title: 'Unticketed export' } as const
const b = {
  ...seven, title: 'South', epic: 'E', feature: 'G', lane: 'L', lifecycle: 'Active',
  pauses: [{ reason: 'aiur:paused' }],
  blockers: [{ reason: 'aiur:blocked' }, { reason: 'request:Q', step: 'ship' }],
} as const
const source = { observedMs: 90, coverage: 'complete', jobs: [], graph: [], attempts: [] } as const
const north = { ...A, ...source, tickets: [a], jobs: [job] } as const
const south = { ...B, ...source, tickets: [b] } as const
const input = { access: [A, B], snapshots: [north, south], asOfMs: 100, maxAgeMs: 20 } as const
const northKey = { repository: 'org/A', kind: 'ticket', ...seven, grant: 'a1' } as const
const jobKey = { ...northKey, kind: 'job' } as const
const southKey = { ...northKey, repository: 'org/B', grant: 'b1' } as const

test('the build view restores B #7 through a link and clears its epic without selecting A #7 or job 7', () => {
  const state = { view: 'timeline', scope: { epic: 'E' }, selected: southKey } as const
  const filtered = projectActivity({ ...input, state })
  assert.deepEqual(filtered.rows.map(row => row.identity), [southKey])
  const link = encodeURIComponent(JSON.stringify(filtered.state))
  const saved = JSON.parse(decodeURIComponent(link))
  const restored = projectActivity({ ...input, action: { type: 'restore', saved } })
  assert.deepEqual(restored.state, state)
  const cleared = projectActivity({ ...input, state: restored.state, action: { type: 'filter', scope: {} } })
  assert.deepEqual(cleared.rows.map(row => row.identity), [northKey, jobKey, southKey])
  assert.deepEqual(cleared.rows.map(row => row.selected), [false, false, true])
  assert.deepEqual(cleared.state.selected, southKey)
})

type Input = Parameters<typeof projectActivity>[0]
const edge = {
  ...B, ...seven, dependency: 'outside', impact: { revision: 'r1', count: 4, authorized: true },
} as const
const attempt = { ...B, ...seven, kind: 'ticket', stalled: true, provider: 'codex' } as const
const active = { ...south, graph: [edge], attempts: [attempt] } as const
const board = { ...input, snapshots: [north, active] } as const
const saved = { view: 'timeline', scope: { epic: 'E' }, selected: southKey } as const

test('one Active row matches each independent hold and keeps the other reasons after a refresh', () => {
  const refreshed = { ...B, revision: 'r2' }
  const updated = {
    ...active, ...refreshed, tickets: [{ ...b, blockers: [{ reason: 'request:Q', step: 'ship' }] }],
    graph: [{ ...edge, ...refreshed }], attempts: [{ ...attempt, ...refreshed }],
  }
  const next = { ...board, access: [A, refreshed], snapshots: [north, updated] }
  for (const scope of [
    { epic: 'E' }, { feature: 'G' }, { lane: 'L' }, { lifecycle: 'Active' }, { paused: true },
    { blocked: true }, { stalled: true }, { held: true }, { epic: 'E', lane: 'L', feature: 'G', blocked: true },
  ] as const) {
    const result = projectActivity({ ...board, state: { scope, selected: southKey } })
    assert.deepEqual(result.rows.map(row => row.identity), [southKey])
    const [original] = result.rows
    assert.deepEqual([original.lifecycle, original.paused, original.blocked, original.stalled], ['Active', true, true, true])
    assert.deepEqual([original.pauses, original.blockers, original.dependency], [b.pauses, b.blockers, 'outside'])
    assert.equal(original.impact, 4)
    const refreshedView = projectActivity({ ...next, state: result.state })
    assert.equal(refreshedView.rows.length, 1)
    const [current] = refreshedView.rows
    assert.deepEqual([current.lifecycle, current.paused, current.blocked, current.stalled], ['Active', true, true, true])
    assert.deepEqual([current.pauses, current.blockers, current.dependency], [b.pauses, [b.blockers[1]], 'outside'])
    assert.equal(current.impact, undefined)
    assert.deepEqual(refreshedView.state.selected, southKey)
  }
  assert.equal(projectActivity({ ...board, state: { scope: { epic: 'E', feature: 'F' } } }).rows.length, 0)
})

test('a dependency holds ticket 7 only, even beside an unticketed job 7', () => {
  const dependency = { ...A, ...seven, dependency: 'unmet' } as const
  const first = { ...input, snapshots: [{ ...north, graph: [dependency] }], access: [A] }
  const selected = projectActivity({ ...first, action: { type: 'select', identity: northKey } })
  const held = projectActivity({ ...first, state: selected.state, action: { type: 'filter', scope: { held: true } } })
  const link = JSON.parse(JSON.stringify(held.state))
  const restored = projectActivity({ ...first, action: { type: 'restore', saved: link } })
  assert.deepEqual(restored.rows.map(row => [row.identity, row.lifecycle, row.blocked]), [[northKey, 'Open', true]])
  const clear = projectActivity({ ...first, state: restored.state, action: { type: 'filter', scope: {} } })
  assert.deepEqual(clear.rows.map(row => [row.identity, row.selected, row.blocked]), [[northKey, true, true], [jobKey, false, false]])
  const lost = projectActivity({ ...first, state: clear.state, action: { type: 'filter', scope: { feature: 'G' } } })
  assert.equal(lost.state.selected, null)
})

test('a soft ordering hint is not a prerequisite and incomplete evidence stays unknown', () => {
  const suggestion = { ...a, hint: 'after B', lifecycle: 'Open' } as const
  for (const dependency of ['clear', 'incomplete'] as const) {
    const graph = [{ ...A, ...seven, dependency }]
    const [row] = projectActivity({ ...input, snapshots: [{ ...north, tickets: [suggestion], graph }] }).rows
    assert.equal(row.lifecycle, 'Open')
    assert.equal(row.blocked, dependency === 'clear' ? false : null)
    assert.equal('ready' in row, false)
    assert.equal('action' in row, false)
  }
  const [missing] = projectActivity(board).rows
  assert.deepEqual([missing.dependency, missing.blocked], ['incomplete', null])
})

test('a link cannot transfer selection to a reopened ticket, new grant or same-number job', () => {
  const previous = { view: 'list', scope: {}, selected: northKey } as const
  for (const selected of [
    { ...southKey, generation: 'older' }, { ...southKey, grant: 'revoked' }, { ...southKey, kind: 'job' },
    { ...southKey, repository: 'org/A' }, { ...southKey, id: '8' }, { id: '7' }, null,
  ]) {
    const link = selected === null ? { ...saved, scope: { bad: 42 } } : { ...saved, selected }
    const restored = projectActivity({ ...board, state: previous, action: { type: 'restore', saved: link } })
    assert.deepEqual(restored.state, previous)
  }
  const reopened = { ...active, tickets: [{ ...b, generation: 'second' }] }
  const now = projectActivity({ ...board, snapshots: [north, reopened], state: saved })
  assert.equal(now.state.selected, null)
  assert.deepEqual([now.rows[0].dependency, now.rows[0].stalled, now.rows[0].impact], ['incomplete', null, undefined])
  const revoked = projectActivity({ ...board, access: [A], state: saved })
  assert.deepEqual(revoked.rows, [])
  assert.equal(revoked.state.selected, null)
  assert.equal(JSON.stringify(revoked).includes('South'), false)
})

test('an old page, attempt or graph for a different repository, generation or revision carries no authority', () => {
  for (const stale of [{ ...A }, { grant: 'old' }, { revision: 'old' }]) {
    const ignored = { ...active, ...stale, title: 'forbidden' }
    const result = projectActivity({ ...board, access: [B], snapshots: [ignored], state: saved })
    assert.deepEqual(result.rows, [])
    assert.equal(result.complete, false)
    assert.equal(result.state.selected, null)
    assert.equal(JSON.stringify(result).includes('forbidden'), false)
    const wrong = { ...active, graph: [{ ...edge, ...stale }], attempts: [{ ...attempt, ...stale }] }
    const [row] = projectActivity({ ...board, access: [B], snapshots: [wrong] }).rows
    assert.deepEqual([row.dependency, row.impact, row.stalled, row.provider], ['incomplete', undefined, null, null])
  }
})

test('current authorized impact survives local filters but restricted or stale counts are hidden', () => {
  for (const count of [0, 4, 99]) {
    const graph = [{ ...edge, impact: { ...edge.impact, count } }]
    const scoped = { ...board, snapshots: [north, { ...active, graph }] }
    for (const scope of [{}, { epic: 'E' }, { blocked: true }]) {
      assert.equal(projectActivity({ ...scoped, state: { scope } }).rows.at(-1)?.impact, count)
    }
  }
  for (const change of [{ authorized: false }, { revision: 'r0' }, { count: -1 }, { count: NaN }]) {
    const graph = [{ ...edge, impact: { ...edge.impact, ...change } }]
    const result = projectActivity({ ...board, snapshots: [north, { ...active, graph }] })
    assert.equal(result.rows.at(-1)?.impact, undefined)
  }
})

test('source age and completeness explain stale rows despite a new envelope', () => {
  const cases = [
    { observedMs: 80, coverage: 'complete', ageMs: 20, freshness: 'fresh', reasons: [] },
    { observedMs: 40, coverage: 'partial', ageMs: 60, freshness: 'stale', reasons: ['stale sample', 'partial coverage'] },
    { observedMs: 101, coverage: 'complete', ageMs: null, freshness: 'unknown', reasons: ['clock skew'] },
    { observedMs: null, coverage: 'complete', ageMs: null, freshness: 'unknown', reasons: ['missing sample'] },
  ] as const
  for (const { observedMs, coverage, ageMs, freshness, reasons } of cases) {
    const snapshot = { ...active, envelopeMs: 100, observedMs, coverage }
    const result = projectActivity({ ...board, access: [B], snapshots: [snapshot], state: saved })
    assert.deepEqual(result.sources, [{ repository: 'org/B', revision: 'r1', ageMs, freshness, reasons }])
    assert.equal(result.complete, freshness === 'fresh')
    assert.deepEqual(result.state.selected, southKey)
    assert.equal(result.rows[0].impact, freshness === 'fresh' ? 4 : undefined)
  }
  const old = { ...active, observedMs: 30, unavailable: ['graph', 'attempts'] } as const
  const state = projectActivity({ ...board, snapshots: [north, old], state: saved, action: { type: 'view', view: 'kanban' } })
  assert.deepEqual(state.sources[1].reasons, ['stale sample', 'graph unavailable', 'attempts unavailable'])
  assert.deepEqual([state.state.view, state.state.selected], ['kanban', southKey])
  assert.deepEqual([state.rows[0].dependency, state.rows[0].stalled], ['incomplete', null])
})

test('long member identifiers do not truncate the authorized slice or revive late work from A', () => {
  const tickets = Array.from({ length: 30 }, (_, n) => ({
    ...a, id: 'ticket/' + '字'.repeat(100) + '/' + n, title: 'private north details ' + n,
  }))
  assert.ok(Buffer.byteLength(JSON.stringify(tickets.map(ticket => ticket.id))) > 6_000)
  const many = { ...north, tickets: [...tickets, a] }
  const whole = projectActivity({ ...board, snapshots: [many, active], state: { selected: southKey } })
  assert.equal(whole.complete, true)
  assert.equal(whole.rows.length, 33)
  assert.equal(new Set(whole.rows.map(row => row.title)).size, 33)
  const partial = { ...many, coverage: 'partial', tickets: tickets.slice(0, 10) } as const
  const first = projectActivity({ ...board, snapshots: [partial, active], state: whole.state })
  assert.equal(first.complete, false)
  assert.deepEqual(first.state.selected, southKey)
  const now = projectActivity({
    ...board, access: [B], snapshots: [active, many], action: { type: 'restore', saved: first.state },
  })
  assert.deepEqual(now.rows.map(row => row.identity), [southKey])
  assert.deepEqual(now.state.selected, southKey)
  assert.equal(JSON.stringify(now).includes('private north'), false)
})

test('duplicate rows, aliases and a superseded route do not inflate work or invent a provider', () => {
  const old = { ...attempt, revision: 'superseded', provider: 'obsolete' }
  const first = { ...attempt, provider: null, alias: 'login-one' }
  const second = { ...first, alias: 'login-two' }
  const snapshot = { ...active, tickets: [b, b], attempts: [first, old, second] }
  const result = projectActivity({ ...board, snapshots: [north, snapshot] })
  assert.equal(result.rows.length, 3)
  assert.deepEqual([result.rows[2].provider, result.rows[2].stalled], [null, true])
  assert.equal(JSON.stringify(result).includes('login-'), false)
  assert.equal(JSON.stringify(result).includes('obsolete'), false)
})

test('ambiguous current pages or missing identity evidence never select a substitute', () => {
  const other = { ...active, grant: 'b2' }
  const duplicate = { ...active, tickets: [b, { ...b, title: 'contradiction' }] }
  const noGeneration = { ...active, tickets: [{ ...b, generation: '' }] }
  for (const input of [
    { access: [B, other], snapshots: [active, other] },
    { access: [B], snapshots: [active, active] },
    { access: [B], snapshots: [duplicate] },
    { access: [B], snapshots: [noGeneration] },
  ]) {
    const result = projectActivity({ ...board, ...input, state: saved })
    assert.deepEqual(result.rows, [])
    assert.equal(result.complete, false)
    assert.equal(result.state.selected, null)
  }
})

test('a repeated grant change invalidates earlier views while matching revisions remain restorable', () => {
  for (let generation = 1; generation <= 3; generation++) {
    const ref = { ...B, grant: 'g' + generation }
    const page = { ...south, ...ref }
    const current = { ...board, access: [A, ref], snapshots: [north, page] }
    const identity = { ...southKey, grant: ref.grant }
    const selected = projectActivity({ ...current, action: { type: 'select', identity } })
    assert.deepEqual(selected.state.selected, identity)
    for (const view of ['list', 'timeline', 'kanban', 'graph'] as const) {
      const link = { ...selected.state, view }
      const restored = projectActivity({ ...current, action: { type: 'restore', saved: link } })
      assert.deepEqual(restored.state, link)
      const next = { ...ref, grant: 'g' + (generation + 1) }
      const expired = projectActivity({
        ...current, access: [A, next], snapshots: [north, page, { ...page, ...next }],
        action: { type: 'restore', saved: link },
      })
      assert.equal(expired.state.selected, null)
      assert.equal(expired.rows.length, 3)
    }
  }
})

test('a wrong transfer changes neither current selection nor its filters', () => {
  const live = { view: 'timeline', scope: { feature: 'F' }, selected: northKey } as const
  const wrong = [
    { ...saved, selected: jobKey }, { ...saved, selected: northKey },
    { ...saved, selected: { ...southKey, id: 7 } }, { ...saved, selected: { ...southKey, grant: undefined } },
    { ...saved, scope: { blocked: 'yes' } }, { ...saved, view: 'not a view' }, null, 'missing',
  ]
  for (const link of wrong) {
    const result = projectActivity({ ...board, state: live, action: { type: 'restore', saved: link } })
    assert.deepEqual(result.state, live)
  }
  const activation = projectActivity({ ...board, state: live, action: { type: 'select', identity: jobKey } })
  assert.deepEqual(activation.state, live)
})

test('a moved ticket cannot transfer its details or its selection under a different envelope', () => {
  for (const extra of [
    { repository: A.repository }, { identity: northKey },
    { identity: { ...southKey, kind: 'job' } }, { identity: { ...southKey, generation: 'old' } },
    { identity: { ...southKey, grant: 'old' } }, { identity: { ...southKey, id: 'other' } },
  ] as const) {
    const moved = { ...b, ...extra, title: 'forbidden detail' }
    const result = projectActivity({ ...board, state: saved, snapshots: [north, { ...active, tickets: [moved] }] })
    assert.equal(result.state.selected, null)
    assert.equal(result.complete, false)
    assert.equal(JSON.stringify(result).includes('forbidden detail'), false)
  }
})

test('every combination of pause, manual block, required request, stalled attempt and dependency is independent', () => {
  const flags = [false, true]
  let count = 0
  for (const dependency of ['clear', 'incomplete', 'outside'] as const) {
    for (const paused of flags) for (const manual of flags) for (const request of flags) for (const stalled of flags) {
      const pauses = paused ? [{ reason: 'aiur:paused' }] : []
      const blockers = [...(manual ? [{ reason: 'aiur:blocked' }] : []), ...(request ? [{ reason: 'request:Q' }] : [])]
      const snapshot = {
        ...active, tickets: [{ ...b, pauses, blockers }],
        graph: [{ ...edge, dependency }], attempts: [{ ...attempt, stalled }],
      }
      const data = { ...board, access: [B], snapshots: [snapshot] }
      const [row] = projectActivity(data).rows
      const blocked = manual || request || dependency === 'outside'
      assert.deepEqual([row.pauses, row.blockers, row.dependency], [pauses, blockers, dependency])
      assert.deepEqual([row.paused, row.stalled, row.lifecycle], [paused, stalled, 'Active'])
      assert.equal(row.blocked, dependency === 'incomplete' && !blocked ? null : blocked)
      const matches: [NonNullable<Input['state']>['scope'], boolean][] = [
        [{ lifecycle: 'Active' }, true], [{ paused: true }, paused], [{ blocked: true }, blocked],
        [{ stalled: true }, stalled], [{ held: true }, paused || blocked], [{ paused: true, blocked: true }, paused && blocked],
      ]
      for (const [scope, expected] of matches) {
        const outcome = projectActivity({ ...data, state: { scope, selected: southKey } })
        assert.deepEqual(outcome.rows.map(item => item.identity), expected ? [southKey] : [])
        assert.deepEqual(outcome.state.selected, expected ? southKey : null)
      }
      count++
    }
  }
  assert.equal(count, 48)
})

test('equal grant strings, delimiter characters and identical job IDs remain separate in any input order', () => {
  const left = { ...A, grant: 'same' }
  const right = { ...B, grant: 'same' }
  const awkward = { id: 'x/y', generation: 'z', title: 'x slash y' }
  const another = { id: 'x', generation: 'y/z', title: 'y slash z' }
  const pages = [{ ...north, ...left, jobs: [job, awkward, another] }, { ...south, ...right }]
  for (const access of [[left, right], [right, left]]) for (const snapshots of [pages, [...pages].reverse()]) {
    const all = projectActivity({ ...board, access, snapshots })
    assert.equal(all.rows.length, 5)
    for (const target of all.rows) {
      const action = { type: 'select', identity: target.identity } as const
      const selected = projectActivity({ ...board, access, snapshots, action })
      assert.deepEqual(selected.rows.filter(row => row.selected).map(row => row.title), [target.title])
    }
  }
})

test('captured state is independent of later edits to the host’s filters and displayed rows', () => {
  const scope = { epic: 'E' }
  const page = projectActivity({ ...board, state: { ...saved, scope } })
  scope.epic = 'other'
  page.rows[0].identity.repository = 'changed'
  assert.deepEqual(page.state, saved)
  const restored = projectActivity({ ...board, action: { type: 'restore', saved: page.state } })
  assert.deepEqual(restored.state, saved)
})

test('ambiguous or unsupported graph evidence preserves uncertainty and hides impact', () => {
  const clean = { ...active, tickets: [{ ...b, pauses: [], blockers: [] }] }
  for (const graph of [[edge, { ...edge, dependency: 'clear' }], [{ ...edge, dependency: 'unrecognized' }]]) {
    const data = { ...board, access: [B], snapshots: [{ ...clean, graph }] } as unknown as Input
    const [row] = projectActivity(data).rows
    assert.deepEqual([row.dependency, row.blocked, row.impact], ['incomplete', null, undefined])
  }
})

test('an expired clear graph cannot imply an unblocked ticket, but known holds remain', () => {
  for (const change of [{ observedMs: 10 }, { observedMs: null }, { coverage: 'partial' as const }]) {
    for (const dependency of ['clear', 'unmet'] as const) {
      const snapshot = { ...north, ...change, graph: [{ ...A, ...seven, dependency }] }
      const result = projectActivity({ ...input, snapshots: [snapshot] })
      assert.equal(result.rows[0].blocked, dependency === 'unmet' ? true : null)
    }
  }
})

test('no grants or omitted sources cannot describe a complete build', () => {
  assert.equal(projectActivity({ ...input, access: [] }).complete, false)
  const observed = { ...active, jobs: [] }
  const read = (snapshot: Input['snapshots'][number]) =>
    projectActivity({ ...input, access: [B], snapshots: [snapshot] })
  assert.equal(read(observed).complete, true)
  for (const section of ['graph', 'jobs', 'attempts'] as const) {
    const result = read({ ...observed, [section]: undefined })
    assert.equal(result.complete, false)
    assert.deepEqual(result.sources[0].reasons, [section + ' unavailable'])
  }
})

test('an unavailable list leaves other sections readable for an untyped dashboard client', () => {
  for (const section of ['tickets', 'jobs', 'graph', 'attempts'] as const) {
    for (const value of [undefined, null, {}]) {
      const snapshot = { ...north, [section]: value } as unknown as Input['snapshots'][number]
      const result = projectActivity({ ...input, access: [A], snapshots: [snapshot] })
      assert.equal(result.complete, false)
      assert.deepEqual(result.sources[0].reasons, [section + ' unavailable'])
      const expected = [northKey, jobKey].filter(key => key.kind + 's' !== section)
      assert.deepEqual(result.rows.map(row => row.identity), expected)
    }
  }
})

test('only current Done rows carry a known closure, without any extra payload', () => {
  const closure = { end: 88, status: 'not_planned' as const, detail: 'private' }
  const done = { ...a, lifecycle: 'Done' as const, closure }
  const show = (ticket: typeof a | typeof done, asOfMs = 100) =>
    projectActivity({ ...input, asOfMs, snapshots: [{ ...north, tickets: [ticket] }] }).rows[0]
  const current = show(done)
  assert.deepEqual([current.end, current.status], [88, 'not_planned'])
  assert.doesNotMatch(JSON.stringify(current), /private/)
  const reopened = { ...a, closure }
  const rows = [show(reopened), show(done, 120)]
  for (const invalid of [{ end: -1 }, { end: 100.5 }, { end: 101 }, { status: 'merged' }]) {
    rows.push(show(Object.assign(structuredClone(done), { closure: { ...closure, ...invalid } })))
  }
  for (const row of rows) assert.deepEqual([row.end, row.status], [undefined, undefined])
})
