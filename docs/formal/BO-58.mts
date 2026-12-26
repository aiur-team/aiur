// Build UI. components/BO-58.md#interfaces and #v1-58-a…d,
// integration/reviews/53-65.md, IMPACT.md and FRESHNESS.md.
// V0 be8676b3 packages/aiur-build-activity/src/{contract,index}.mts had
// repository keys but DOM focus used a bare ID and graph registration was eager.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-58',
  scope: 'Read-only activity views over two repositories, two mounts and one reopening. Check page and callback identities for two grant generations and trace three revocations in sequence.',
  assumptions: [
    'The host authenticates membership changes and supplies the actual source, mount and grant of each page. Each page replaces one complete repository slice.',
    'Ordered grant numbers stand for distinct host grants. The board must remember revocation across disposal.',
    'A remains accessible. B can lose access. No cross-project titles or raw edges enter a restricted projection. A newer snapshot revision supersedes the prior one.',
    'Ticket Handling supplies lifecycle and causes. Only B has a graph here. Build Order supplies the safe blocker flag, revision and any authorized impact. One keyboard action has one host event.',
  ],
  invariants: [
    'Only live pages can supply rows. A stale page, saved selection or keyboard callback cannot revive an earlier grant or select a different incarnation.',
    'Status, pauses, blockers and stalls coexist. Incomplete evidence stays unknown. Filtering never recomputes impact or promotes a row to ready.',
    'Local navigation preserves exact visible selection and never requests tracker reads. Graph removal cannot remove the blocker explanation.',
  ],
  progress: 'A fresh page after a remount or regrant permits a new selection. Removing the optional graph leaves list navigation available.',
  exclusions: [
    'Owner-side pagination, graph construction, permission discovery, transport and mutation authorization are external.',
    'Prove actual focus, scroll restoration, graph bytes, listener removal across repeated attachment of the same revision, packed CSS and zero network calls at both host sizes in a browser.',
  ],
  tickets: {
    'V1-58-A': 'Preserve scoped identities and independent causes when filtering and restoring.',
    'V1-58-B': 'Keep text and focus across ordinary view changes with no graph import.',
    'V1-58-C': 'Scope graph zoom to its revision and preserve a safe blocker indication on detach.',
    'V1-58-D': 'Fence late pages and activations after revocation or teardown. Never request upstream refreshes from the board.',
  },
} as const

type Repo = 'A' | 'B'
type Grant = number
type Mount = 1 | 2
type Rev = 1 | 2 | 3
type Key = 'A/ticket/7/1' | 'A/job/7/1' | 'B/ticket/7/1' | 'B/ticket/7/2'
const a: Key = 'A/ticket/7/1', job: Key = 'A/job/7/1', b: Key = 'B/ticket/7/1', reopened: Key = 'B/ticket/7/2'
type View = 'list' | 'timeline' | 'kanban' | 'graph'
type Filter = 'all' | 'epic E' | 'feature F' | 'lane L' | 'paused' | 'blocked' | 'stalled'
type Facts = Readonly<{
  lifecycle: 'Active' | 'Open', paused: boolean, manual: boolean, request: boolean
  edge: 'outside' | 'incomplete' | 'clear', stalled: boolean
}>
type Row = { key: Key, facts?: Facts, filters: readonly Filter[], impact?: { revision: Rev, count: number } }
const all: Facts = { lifecycle: 'Active', paused: true, manual: true, request: true, edge: 'outside', stalled: true }
const clear: Facts = { lifecycle: 'Open', paused: false, manual: false, request: false, edge: 'clear', stalled: false }
// Only safe explanations are supplied. The blocked B integration step can coexist
// with other active work. The board makes no eligibility decision.
function rows(project: Repo, revision: Rev): Row[] {
  if (project === 'A') return [{ key: a, filters: ['feature F'], facts: clear }, { key: job, filters: [] }]
  if (revision === 3) return [{ key: reopened, filters: ['epic E'], facts: clear }]
  return [{ key: b, filters: ['epic E', 'lane L'], facts: { ...all, manual: revision === 1 },
    impact: { revision: 1, count: 4 } }]
}
type Frame = { mount: Mount, project: Repo, grant: Grant, revision: Rev }
type Capture = { key: Key, grant: Grant, view: View, filter: Filter }
type State = Readonly<{
  mount: 0 | Mount | 'gone', grantB: Grant | null, revokedB: number, A: 0 | Rev, B: 0 | Rev
  selected: Key | null, view: View, filter: Filter, zoom: 1 | 2
}>
type Event =
  | { type: 'revoke B' | 'renew B' | 'dispose' | 'remount' | 'remove graph' }
  | ({ type: 'page' } & Frame)
  | ({ type: 'enter' | 'zoom', key: Key } & Frame)
  | { type: 'restore', saved: Capture }
  | { type: 'view', view: View }
  | { type: 'filter', filter: Filter }
type Output = { state: State, detail?: Key, graph?: boolean }
const initial: State = { mount: 1, grantB: 1, revokedB: 0, A: 0, B: 0, selected: null, view: 'list', filter: 'all', zoom: 1 }
const A = { type: 'page', mount: 1, project: 'A', revision: 1, grant: 1 } as const
const B = { ...A, project: 'B' } as const
const enter = { ...B, type: 'enter', key: b } as const
const graph = { type: 'view', view: 'graph' } as const
const run = (...events: Event[]) => events.reduce<State>((s, e) => step(s, e).state, initial)
const ids = (s: State) => visible(s).map(row => row.key)

test('one active row retains all applicable causes and its scoped identity', () => {
  const board = run(A, B, enter)
  assert.deepEqual(ids(board), [a, job, b])
  assert.deepEqual(ids(step(board, { type: 'filter', filter: 'feature F' }).state), [a])
  for (const filter of ['epic E', 'lane L', 'paused', 'blocked', 'stalled'] as const) {
    const filtered = step(board, { type: 'filter', filter }).state
    assert.deepEqual(ids(filtered), [b])
    assert.equal(visible(filtered)[0].impact, 4)
    const next = step(filtered, { ...B, revision: 2 }).state
    assert.deepEqual(ids(next), [b])
    assert.equal(visible(next)[0].impact, undefined, 'stale owner count')
    assert.deepEqual(visible(next)[0].facts, { ...all, manual: false })
    assert.deepEqual(ids(step(next, { type: 'filter', filter: 'all' }).state), [a, job, b])
  }
  const epic = run(A, B, { type: 'filter', filter: 'epic E' }, enter)
  const saved = capture(epic)!
  assert.equal(step(board, { type: 'restore', saved }).state.selected, b)
  const newer = step(board, { ...B, revision: 3 }).state
  assert.deepEqual(ids(newer), [a, job, reopened])
  assert.equal(step(newer, { type: 'restore', saved }).state.selected, null)
  assert.equal(step(newer, enter).detail, undefined)
})

test('ordinary views need no graph, missing media still gives text, and zoom is revision bound', () => {
  const plain = run(A, B, enter)
  let current = plain
  for (const view of ['timeline', 'kanban', 'list'] as const) {
    const out = step(current, { type: 'view', view })
    current = out.state
    assert.deepEqual(Object.keys(out), ['state'])
    assert.deepEqual(visible(out.state).find(row => row.focus)?.key, b)
    assert.equal(visible(out.state).find(row => row.focus)?.text, 'B #7')
  }
  assert.equal(step(run(A), graph).graph, undefined, 'missing graph stays local')
  const zoom = { ...enter, type: 'zoom' } as const
  const active = step(plain, graph)
  assert.equal(active.graph, true)
  const enlarged = step(active.state, zoom).state
  assert.equal(enlarged.zoom, 2)
  const detached = step(enlarged, { type: 'remove graph' }).state
  assert.deepEqual([detached.view, detached.selected], ['list', b])
  assert.equal(visible(detached).find(row => row.focus)?.facts?.edge, 'outside')
  assert.equal(step(detached, zoom).state, detached)
  const updated = step(enlarged, { ...B, revision: 2 }).state
  assert.equal(updated.zoom, 1)
  assert.equal(step(updated, zoom).state, updated)
})

test('a late selection, page or callback cannot cross a grant, mount, project or row kind', () => {
  const shared = run(A, B, enter)
  const snapshot = capture(shared)!
  const denied = step(shared, { type: 'revoke B' }).state
  assert.deepEqual(ids(denied), [a, job])
  assert.equal(denied.selected, null)
  const renewed = step(denied, { type: 'renew B' }).state
  assert.deepEqual(ids(step(renewed, B).state), [a, job])
  const now = step(renewed, { ...B, grant: 2 }).state
  assert.equal(step(now, { type: 'restore', saved: snapshot }).state.selected, null)
  const closed = run(A, B, enter, { type: 'dispose' })
  assert.deepEqual(ids(step(closed, B).state), [])
  assert.deepEqual(ids(step(closed, { type: 'restore', saved: snapshot }).state), [])
  const remounted = run(B, { type: 'dispose' }, { type: 'remount' }, { ...A, mount: 2 })
  for (const key of [b, a, job]) assert.equal(step(remounted, { ...enter, key }).detail, undefined)
  assert.equal(step(remounted, { ...enter, mount: 2, key: a }).detail, undefined)
  assert.equal(step(remounted, { ...A, type: 'enter', key: a }).detail, undefined)
  assert.deepEqual(step(remounted, { ...A, type: 'enter', mount: 2, key: a }).detail, a)
})

function checkRevocation(reduce: typeof step) {
  let state = run(A)
  for (const grant of [1, 2, 3] as const) {
    const mount: Mount = grant === 3 ? 2 : 1
    const page = { ...B, grant, mount }
    state = reduce(state, { ...A, mount }).state
    const loaded = reduce(state, page).state
    const selected = reduce(loaded, { ...enter, grant, mount }).state
    const opened = reduce(selected, graph).state
    const active = reduce(opened, { ...enter, type: 'zoom', grant, mount }).state
    assert.equal(active.zoom, 2)
    assert.deepEqual(ids(active), [a, job, b], 'fresh row missing')
    const saved = capture(active)!
    assert.equal(saved.key, b)
    const restored = reduce(loaded, { type: 'restore', saved })
    assert.deepEqual([saved.grant, restored.state.selected, restored.graph], [grant, b, true], 'current grant refused')
    const denied = reduce(active, { type: 'revoke B' }).state
    assert.deepEqual(ids(denied), [a, job], 'revoked row visible')
    assert.deepEqual([denied.B, denied.selected, denied.view, denied.zoom], [0, null, 'list', 1])
    assert.deepEqual(reduce(denied, { type: 'revoke B' }), { state: denied })
    const disposed = grant === 2 ? reduce(denied, { type: 'dispose' }).state : denied
    const fresh = reduce(disposed, { type: 'renew B' }).state
    state = grant === 2 ? reduce(fresh, { type: 'remount' }).state : fresh
    // Even a stale response replayed through the current mount lacks a live grant.
    const current: Mount = grant === 1 ? 1 : 2
    assert.deepEqual(reduce(state, { ...page, mount: current }), { state }, 'revived grant')
    assert.deepEqual(reduce(state, { type: 'restore', saved }), { state })
  }
  const exhausted: State = { ...initial, grantB: null, revokedB: Number.MAX_SAFE_INTEGER }
  assert.deepEqual(reduce(exhausted, { type: 'renew B' }), { state: exhausted })
}

test('repeated revocation clears a renewed grant and never recycles its authority', () => {
  checkRevocation(step)
  assert.throws(() => checkRevocation((s, e) => e.type === 'restore' && e.saved.grant !== 1
    ? { state: s } : step(s, e)), /current grant refused/)
  assert.throws(() => checkRevocation((s, e) => e.type === 'revoke B' && s.grantB === 2
    ? { state: s } : step(s, e)), /revoked row visible/)
})

function checkRestore(reduce: typeof step) {
  const saved = capture(run(A, B, enter, { type: 'filter', filter: 'epic E' }, graph))!
  const restore = { type: 'restore', saved } as const
  const live = run(A, B, { ...A, type: 'enter', key: a })
  const removed = step(live, { ...B, revision: 3 }).state
  assert.deepEqual(reduce(removed, restore), { state: removed }, 'missing selection changed view')
  const opened = reduce(live, restore)
  assert.equal(opened.graph, true, 'missing graph request')
  assert.deepEqual([opened.state.view, opened.state.filter, opened.state.selected], ['graph', 'epic E', b])
  assert.deepEqual(reduce(opened.state, restore), { state: opened.state }, 'duplicate graph request')
  for (const view of ['list', 'kanban', 'timeline'] as const) {
    const ordinary = { ...restore, saved: { ...saved, view } }
    for (const board of [live, opened.state]) {
      const out = reduce(board, ordinary)
      assert.equal(out.graph, undefined, 'ordinary restore requested graph')
      assert.deepEqual([out.state.view, out.state.filter, out.state.selected], [view, 'epic E', b])
    }
  }
  const closed = step(opened.state, { type: 'dispose' }).state
  const gone = step(step(closed, { type: 'remount' }).state, { type: 'dispose' }).state
  for (const state of [closed, gone]) {
    for (const event of [restore, { type: 'view', view: 'kanban' }, { type: 'filter', filter: 'paused' }] as const)
      assert.deepEqual(reduce(state, event), { state }, 'navigation after dispose')
  }
}

test('restore a visible selection once, ignoring removed rows and disposed boards', () => {
  checkRestore(step)
  assert.throws(() => checkRestore((s, e) => e.type === 'restore' ? { state: step(s, e).state } : step(s, e)),
    /missing graph request/)
  assert.throws(() => checkRestore((s, e) => {
    const result = step(s, e)
    return e.type === 'restore' && result.state.selected === e.saved.key && s.view !== 'graph'
      ? { ...result, graph: true } : result
  }), /ordinary restore requested graph/)
})

function matches(row: Row, filter: Filter) {
  const f = row.facts
  if (filter === 'blocked') return !!f && (f.manual || f.request || f.edge === 'outside')
  if (filter === 'paused' || filter === 'stalled') return !!f?.[filter]
  return filter === 'all' || row.filters.includes(filter)
}

function visible(s: State) {
  return (['A', 'B'] as const).flatMap(project => {
    const revision = s[project]
    if (!revision || project === 'B' && !s.grantB) return []
    return rows(project, revision).filter(row => matches(row, s.filter)).map(row => ({
      key: row.key, facts: row.facts, focus: row.key === s.selected,
      text: row.key === job ? 'Job 7' : project + ' #7',
      impact: row.impact?.revision === revision ? row.impact.count : undefined,
    }))
  })
}

const repo = (key: Key) => key === a || key === job ? 'A' : 'B'
function capture(s: State): Capture | null {
  const key = s.selected
  if (!key) return null
  const grant = repo(key) === 'A' ? 1 : s.grantB
  return grant ? { key, grant, view: s.view, filter: s.filter } : null
}

export function step(s: State, event: Event): Output {
  const same = { state: s }
  const keep = (delta: Partial<State>): Output => {
    const next = { ...s, ...delta }
    if (next.selected && !ids(next).includes(next.selected)) next.selected = null
    if (!next.B && next.view === 'graph') next.view = 'list'
    return { state: next }
  }
  if (event.type === 'revoke B') return s.grantB === null ? same : keep({ revokedB: s.grantB, grantB: null, B: 0, zoom: 1 })
  if (event.type === 'renew B') {
    const next = s.revokedB + 1
    return s.grantB === null && Number.isSafeInteger(next) ? keep({ grantB: next }) : same
  }
  if (event.type === 'remount') return s.mount === 0 ? keep({ mount: 2 }) : same
  if (s.mount === 0 || s.mount === 'gone') return same
  if ('mount' in event) {
    if (event.mount !== s.mount || event.grant !== (event.project === 'A' ? 1 : s.grantB)) return same
    if (event.type === 'page') {
      if (event.revision <= s[event.project]) return same
      return keep(event.project === 'A' ? { A: event.revision } : { B: event.revision, zoom: 1 })
    }
    if (event.revision !== s[event.project] || event.project !== repo(event.key) || !ids(s).includes(event.key)) return same
    if (event.type === 'zoom') return s.view === 'graph' && event.project === 'B' ? keep({ zoom: 2 }) : same
    return { ...keep({ selected: event.key }), detail: event.key }
  }
  switch (event.type) {
    case 'dispose': return { state: { ...initial, grantB: s.grantB, revokedB: s.revokedB, mount: s.mount === 1 ? 0 : 'gone' } }
    case 'remove graph': return s.view === 'graph' ? keep({ view: 'list' }) : same
    case 'filter': return keep({ filter: event.filter })
    case 'view':
      if (event.view !== 'graph') return keep({ view: event.view })
      return s.B && s.view !== 'graph' ? { ...keep({ view: 'graph' }), graph: true } : same
    case 'restore': {
      const { key, view, grant, filter } = event.saved
      if (grant !== (repo(key) === 'A' ? 1 : s.grantB)) return same
      const out = keep({ selected: key, filter, view })
      if (!out.state.selected) return same
      return out.state.view === 'graph' && s.view !== 'graph' ? { ...out, graph: true } : out
    }
  }
  return same
}

test('hold filters preserve incomplete evidence independently of known causes', () => {
  for (const edge of ['outside', 'incomplete', 'clear'] as const) for (let bits = 0; bits < 16; bits++) {
    const facts: Facts = { lifecycle: 'Active', edge, paused: !!(bits & 1), manual: !!(bits & 2),
      request: !!(bits & 4), stalled: !!(bits & 8) }
    const row: Row = { key: b, filters: [], facts }
    assert.equal(matches(row, 'blocked'), !!(bits & 6) || edge === 'outside')
    assert.equal(matches(row, 'paused'), !!(bits & 1))
    assert.equal(matches(row, 'stalled'), !!(bits & 8))
    assert.equal(matches(row, 'all'), true)
    assert.equal(row.facts?.edge, edge)
  }
})

// Independent table for B while A is a control. Vary live mount, grant,
// prior B page and every delayed callback. Check both data and activations.
function challenge(reduce: typeof step) {
  let count = 0
  for (const mount of [1, 2] as const) for (const grantB of [null, 1, 2] as const)
    for (const before of [0, 1, 2, 3] as const) {
      if (!grantB && before) continue
      const selected = before === 3 ? reopened : before ? b : a
      const s: State = { ...initial, mount, grantB, revokedB: grantB === 1 ? 0 : 1, A: 1, B: before, selected }
      for (const source of [1, 2] as const) for (const grant of [1, 2] as const)
        for (const revision of [1, 2, 3] as const) {
          const frame = { ...B, mount: source, grant, revision }
          const current = source === mount && grant === grantB
          const expected = current ? Math.max(before, revision) : before
          const page = reduce(s, frame)
          assert.equal(page.state.B, expected, 'wrong page')
          assert.equal(page.state.selected, selected === b && expected === 3 ? null : selected, 'selection jumped')
          assert.deepEqual(ids(page.state), [a, job, ...[[], [b], [b], [reopened]][expected]], 'wrong rows')
          assert.deepEqual(Object.keys(page), ['state'])
          for (const key of [a, job, b, reopened]) {
            const event = { ...frame, key, type: 'enter' as const }
            const detail = current && revision === before && key === selected ? key : undefined
            const next = reduce(s, event)
            assert.equal(next.detail, detail, 'wrong detail')
            if (!detail) assert.deepEqual(next.state, s, 'stale focus')
          }
          count++
        }
    }
  return count
}

test('every B page and four same-number keys across grant and mount changes', () => {
  assert.equal(challenge(step), 216)
  assert.throws(() => challenge((s, e) => step(s, 'mount' in e && s.mount === 2 ? { ...e, mount: 2 } : e)),
    /wrong page/)
  assert.throws(() => challenge((s, e) => step(s, 'grant' in e && s.grantB === 2 ? { ...e, grant: 2 } : e)),
    /wrong page/)
  assert.throws(() => challenge((s, e) => step(s, e.type === 'enter' ? { ...e, key: b } : e)), /wrong detail/)
  assert.throws(() => challenge((s, e) => step(e.type === 'page' ? { ...s, B: 0 } : s, e)), /wrong page/)
})
