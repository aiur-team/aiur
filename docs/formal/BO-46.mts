// Web API Host. BO-46#interfaces and integration/reviews/40-52.md, V1-46-A…D.
// V1-46-C in integration/METHODS.md, V1-16-C for journal generations.
// V0 be8676b3 usage_accounts_api_controller.ex used an explicit projection and no-store.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-46',
  scope: 'Map selected HTTP operations to project-scoped replies and retained events. Recheck authority at the final controlled write.',
  assumptions: [
    'The trusted host supplies the viewer. An immutable grant binds viewer, project, ticket, operation and permission revision.',
    'Authorization is serialized with the last controlled write. The owner checks its own domain and supplies safe errors.',
    'BO-16 supplies authentic ordered positions and opaque event IDs for one origin and topic per stream generation.',
  ],
  invariants: [
    'Unselected or unauthorized requests never call the owner. A late denial reveals no result.',
    'A lost or denied response after a possible edit reports unknown. Reconcile with the caller’s original operation key before any retry.',
    'No snapshot or buffered frame crosses the boundary under an obsolete grant.',
    'Only an activity grant can subscribe, resume or receive a frame. Each page receives contiguous owner IDs once. Disconnect releases its producer without a final flush.',
  ],
  progress: 'With a valid grant and retained cursor, the next frame can pass. A gap requires a fresh authorized snapshot.',
  exclusions: [
    'Bytes already handed off cannot be recalled. Network buffers, live grant fencing, producer cancellation and GitHub calls need adapter tests.',
    'One read projection, one mutation and a one-frame buffer per page. Ten open readers share one saved revision in the consumer trace. No socket concurrency, general HTTP parser or journal integrity proof.',
  ],
  tickets: {
    'V1-46-A': 'Select exact method, version and path before loading a handler. Reject collisions.',
    'V1-46-B': 'Preserve mutation identity, owner revision and safe errors. Return only allowed fields under current authority.',
    'V1-46-C': 'Recheck each flush, bind reconnect to viewer and stream, cancel on disconnect and resync on gaps.',
    'V1-46-D': 'Ten pages can use saved snapshots, replay once and unsubscribe without requesting a tracker refresh.',
  },
} as const

type Grant = Readonly<{
  viewer: 'Ada' | 'Bo'
  repo: 'R' | 'S'
  ticket: '42' | '43'
  purpose: 'usage' | 'activity' | 'edit'
  revision: 1 | 2
}>
type Route = readonly [methodVersionPath: string, purpose: Grant['purpose']]
type Request = Omit<Grant, 'purpose' | 'revision' | 'viewer'> & { viewer: Grant['viewer'] | null, route: string, key?: string }
type Owner = (source: 'saved' | 'action' | 'tracker', scope: Grant, key?: string) =>
  { revision: string, count: number, internal: string } | { error: 'stale' } | undefined
const usage: Route = ['GET v1 /usage', 'usage']
const activity: Route = ['GET v1 /activity', 'activity']
const edit: Route = ['POST v1 /priority', 'edit']
const ada: Grant = { viewer: 'Ada', repo: 'R', ticket: '42', purpose: 'usage', revision: 1 }

function mount(routes: readonly Route[]) {
  const enabled = new Map(routes)
  if (enabled.size !== routes.length) throw Error('duplicate route')
  return enabled
}

function same(a: Grant, b: Grant) {
  return a.viewer === b.viewer && a.repo === b.repo && a.ticket === b.ticket &&
    a.purpose === b.purpose && a.revision === b.revision
}

const selected = mount([usage, activity])

test('only selected operations may call their owner, and only for the granted project', () => {
  assert.throws(() => mount([usage, [usage[0], 'activity']]), /duplicate route/)
  const request: Request = { viewer: 'Ada', repo: 'R', ticket: '42', route: usage[0] }
  const never = () => assert.fail('unexpected owner invocation')
  for (const route of ['GET v1 /transcript', 'GET v2 /usage', 'POST v1 /usage', edit[0]]) {
    assert.equal(decide(selected, { ...request, route }, ada, ada, never).status, 404)
  }
  assert.equal(decide(selected, { ...request, viewer: null }, ada, ada, never).status, 401)
  assert.equal(decide(selected, { ...request, repo: 'S' }, ada, ada, never).status, 403)
  const change = mount([edit]), authorized: Grant = { ...ada, purpose: 'edit' }
  const write = { ...request, route: edit[0] }
  assert.equal(decide(change, write, authorized, authorized, never).status, 400)
  const stale = decide(change, { ...write, key: 'op-01' }, authorized, authorized, (source, actor, key) => {
    assert.deepEqual([source, actor, key], ['action', authorized, 'op-01'])
    return { error: 'stale' }
  })
  assert.deepEqual(stale, { status: 409, cache: 'no-store', key: 'op-01', error: 'stale' })
})

// For Ada/R/42, positions 0,1 allow a usage read and 4,5 allow an edit.
// Distinct revisions can start, but cannot finish, one another's request.
test('49 × 49 starting and final grants for both reads and keyed edits', () => {
  const grants: (Grant | null)[] = []
  for (const viewer of ['Ada', 'Bo'] as const) for (const repo of ['R', 'S'] as const)
    for (const ticket of ['42', '43'] as const) for (const purpose of ['usage', 'activity', 'edit'] as const)
      for (const revision of [1, 2] as const) grants.push({ viewer, repo, ticket, purpose, revision })
  grants.push(null)
  assert.equal(grants.length, 49)
  for (const editing of [false, true]) for (const [i, before] of grants.entries()) for (const [j, after] of grants.entries()) {
    let calls = 0
    const operation = editing ? { key: 'edit-1' } : {}
    const req: Request = { viewer: 'Ada', repo: 'R', ticket: '42', route: editing ? edit[0] : usage[0], ...operation }
    const result = decide(mount([usage, edit]), req, before, after, (source, ownerGrant, key) => {
      calls++
      assert.deepEqual([source, ownerGrant, key], [editing ? 'action' : 'saved', before, operation.key])
      return { count: 7, revision: 'r3', internal: 'private' }
    })
    const invoked = editing ? i === 4 || i === 5 : i === 0 || i === 1
    assert.equal(calls, Number(invoked))
    assert.deepEqual(result, invoked && i === j
      ? { status: 200, cache: 'no-store', count: 7, revision: 'r3', ...operation }
      : invoked && editing
      ? { status: 403, cache: 'no-store', outcome: 'unknown', ...operation }
      : { status: 403, cache: 'no-store' })
  }
})

test('revocation after commit conceals the response and preserves the original reconciliation key', () => {
  const routes = mount([edit])
  const auth: Grant = { ...ada, purpose: 'edit' }
  const req: Request = { viewer: 'Ada', repo: 'R', ticket: '42', route: edit[0], key: 'A' }
  const writes: string[] = []
  const late = decide(routes, req, auth, null, (_, _scope, key) => {
    writes.push(key!)
    req.key = 'replacement'
    return { count: 71, revision: 'r7', internal: 'private' }
  })
  assert.deepEqual(late, { status: 403, cache: 'no-store', key: 'A', outcome: 'unknown' })
  assert.deepEqual(writes, ['A'])
  const denied = decide(routes, req, null, null, () => assert.fail('write before authorization'))
  assert.deepEqual(denied, { status: 403, cache: 'no-store' })
})

test('a lost owner reply keeps the original edit key, hides read errors and never repeats the call', () => {
  const routes = mount([usage, edit])
  for (const editing of [true, false]) for (const lost of ['timeout', 'exception'])
  for (const revoked of [false, true]) {
    const auth: Grant = editing ? { ...ada, purpose: 'edit' } : ada
    const req: Request = { viewer: 'Ada', repo: 'R', ticket: '42', route: editing ? edit[0] : usage[0], key: 'A' }
    const calls: unknown[] = []
    const result = decide(routes, req, auth, revoked ? null : auth, (source, grant, key) => {
      calls.push([source, grant, key])
      req.key = 'replacement'
      if (lost === 'exception') throw Error('private owner details')
      return undefined
    })
    assert.deepEqual(calls, [[editing ? 'action' : 'saved', auth, editing ? 'A' : undefined]])
    const status = revoked ? 403 : 502
    assert.deepEqual(result, editing
      ? { status, cache: 'no-store', key: 'A', outcome: 'unknown' }
      : revoked ? { status, cache: 'no-store' } : { status, cache: 'no-store', error: 'owner unavailable' })
  }
})

/** Make one scoped owner call, then check the live grant before projecting a record or error. */
export function decide(routes: ReadonlyMap<string, Grant['purpose']>, req: Request, before: Grant | null,
  atWrite: Grant | null, invoke: Owner) {
  const cache = 'no-store'
  const purpose = routes.get(req.route)
  if (!purpose) return { status: 404, cache }
  if (!req.viewer) return { status: 401, cache }
  if (!before || before.viewer !== req.viewer || before.repo !== req.repo ||
      before.ticket !== req.ticket || before.purpose !== purpose) return { status: 403, cache }
  const key = purpose === 'edit' ? req.key : undefined
  if (purpose === 'edit' && !key?.trim()) return { status: 400, cache }
  let record: ReturnType<Owner>
  try {
    record = invoke(purpose === 'edit' ? 'action' : 'saved', before, key)
  } catch {
    record = undefined
  }
  // The operation key belongs to the caller. A response denial cannot undo the
  // owner's edit, or disclose whether it succeeded. Never send a second edit.
  if (!atWrite || !same(before, atWrite)) return key
    ? { status: 403, cache, key, outcome: 'unknown' }
    : { status: 403, cache }
  // In this HTTP fixture 502 means no usable reply. The owner may have
  // committed before a timeout or exception. Never expose raw exception text.
  if (!record) return key
    ? { status: 502, cache, key, outcome: 'unknown' }
    : { status: 502, cache, error: 'owner unavailable' }
  const operation = key ? { key } : {}
  if ('error' in record) return { status: 409, cache, error: record.error, ...operation }
  return { status: 200, cache, count: record.count, revision: record.revision, ...operation }
}


// BO-16 checks the authentic journal and retained interval. The HTTP cursor
// additionally binds effective visibility. One origin and topic per generation.
type Cursor = { grant: Grant, journal: string, through: number }
function resume(current: Grant | null, cursor: Cursor, journal: string, oldest: number, last: number) {
  if (current?.purpose !== 'activity' || !same(current, cursor.grant)) return 403
  if (!Number.isSafeInteger(cursor.through) || cursor.through < 0) return 400
  if (!Number.isSafeInteger(oldest) || !Number.isSafeInteger(last) || oldest < 1 || last < oldest) return 409
  return journal !== cursor.journal || cursor.through < oldest - 1 || cursor.through > last ? 409 : 200
}

// One controlled slot. The IDs come from the owner, never from the sequence.
const ids = { 10: 'c', 11: 'a', 12: 'b', 15: 'k' } as const
type Frame = keyof typeof ids
const actions = [10, 11, 12, 15, 'allow reply', 'flush', 'disconnect', 'revoke', 'reissue'] as const
type Action = typeof actions[number]
type Page = Readonly<{
  state: 'open' | 'closed' | 'denied' | 'resync'
  subscribed: boolean
  current: Grant | null
  cursor: Cursor
  buffered: Frame | null
  answered: boolean
  sent: readonly string[]
}>

function page(grant: Grant, through = 9): Page {
  const permitted = grant.purpose === 'activity'
  return { state: permitted ? 'open' : 'denied', subscribed: permitted, current: permitted ? grant : null,
    cursor: { grant, journal: 'j', through },
    buffered: null, answered: false, sent: [] }
}
function stop(p: Page, state: 'closed' | 'denied' | 'resync'): Page {
  return { ...p, state, subscribed: false, buffered: null, answered: false }
}

/** Apply a single stream event, validating the live activity grant again at each flush. */
export function step(p: Page, action: Action, atWrite?: Grant | null): Page {
  if (p.state !== 'open') return p
  if (action === 'disconnect') return stop(p, 'closed')
  // Explicit revocation interrupts a blocked producer. A new grant needs a new feed.
  if (action === 'revoke' || action === 'reissue') return stop({ ...p, current: null }, 'denied')
  if (p.current?.purpose !== 'activity' || !same(p.cursor.grant, p.current)) return stop(p, 'denied')
  if (action === 'allow reply') return p.buffered === null ? p : { ...p, answered: true }
  if (action === 'flush') {
    // The authority may already have changed before its notification arrives.
    if (!atWrite || !same(p.cursor.grant, atWrite)) return stop({ ...p, current: null }, 'denied')
    if (!p.answered || p.buffered === null) return p
    return { ...p, sent: [...p.sent, ids[p.buffered]], cursor: { ...p.cursor, through: p.buffered },
      buffered: null, answered: false }
  }
  if (action <= p.cursor.through || action === p.buffered) return p
  if (p.buffered !== null || action !== p.cursor.through + 1) return stop(p, 'resync')
  return { ...p, buffered: action }
}

const advance = (p: Page, ...events: Action[]) => events.reduce<Page>((s, e) => step(s, e, s.current), p)
const feed: Grant = { ...ada, purpose: 'activity' }

test('revocation overtakes an authorization reply while another viewer keeps reading', () => {
  for (const viewer of ['Ada', 'Bo'] as const) {
    const slow = advance(page({ ...feed, viewer }, 10), 11, 'allow reply', 'flush', 12)
    const finish = viewer === 'Ada' ? step(slow, 'revoke') : slow
    const next = advance(finish, 'allow reply', 'flush')
    assert.deepEqual([next.sent, next.state, next.subscribed],
      viewer === 'Ada' ? [['a'], 'denied', false] : [['a', 'b'], 'open', true])
  }
})

test('revocation tears down a stalled reader even if it never flushes', () => {
  const stalled = advance(page(feed), 10, 'allow reply')
  assert.equal(step(stalled, 10), stalled)
  assert.deepEqual(advance(stalled, 10, 'flush', 10, 'flush').sent, ['c'])
  for (const current of [null, { ...feed, viewer: 'Bo' as const }]) {
    for (const event of [10, 'allow reply', 'flush'] as const) {
      const denied = step({ ...stalled, current }, event, feed)
      assert.deepEqual([denied.state, denied.subscribed, denied.buffered, denied.answered], ['denied', false, null, false])
    }
  }
  assert.equal(step(stalled, 'flush').state, 'denied')
  for (const event of ['revoke', 'reissue'] as const) {
    const closed = step(stalled, event)
    assert.deepEqual([closed.state, closed.subscribed, closed.buffered, closed.answered], ['denied', false, null, false])
    assert.deepEqual(advance(closed, 'allow reply', 'flush').sent, [])
  }
})

test('reconnect binds the viewer, query, journal and readable interval', () => {
  const c = page(feed, 11).cursor
  for (const change of [{ repo: 'S' }, { ticket: '43' }, { viewer: 'Bo' }, { purpose: 'usage' }, { revision: 2 }] as const) {
    assert.equal(resume({ ...feed, ...change }, c, 'j', 12, 15), 403)
  }
  assert.equal(resume(feed, c, 'replacement', 1, 15), 409)
  assert.equal(resume(feed, c, 'j', 15, 15), 409)
  assert.equal(resume(feed, c, 'j', 1, 10), 409)
  assert.equal(resume(feed, c, 'j', 12, 11), 409)
  for (const through of [NaN, 11.5, -1]) assert.equal(resume(feed, { ...c, through }, 'j', 10, 15), 400)
  const gap = advance(page(feed, 11), 15, 'allow reply', 'flush')
  assert.deepEqual([gap.state, gap.cursor.through, gap.sent], ['resync', 11, []])
  const fresh = advance(page(feed, 14), 15, 'allow reply', 'flush')
  assert.deepEqual(fresh.sent, ['k'])
  assert.equal(advance(page(feed), 10, 11).state, 'resync')
})

test('reconnect accepts both endpoints and rejects an invalid retained range', () => {
  function status(through: number, first: number, last: number) {
    return resume(feed, page(feed, through).cursor, 'j', first, last)
  }
  assert.equal(status(0, 1, 1), 200)
  assert.equal(status(1, 1, 1), 200)
  assert.equal(status(11, 12, 15), 200)
  assert.equal(status(15, 12, 15), 200)
  assert.equal(status(1, 0, 10), 409)
  assert.equal(status(11, 10.5, 15), 409)
  assert.equal(status(11, 10, Number.MAX_SAFE_INTEGER + 1), 409)
})

test('ten concurrent activity pages share a saved snapshot, reconnect, deduplicate and close', () => {
  const calls: string[] = []
  const owner: Owner = source => {
    calls.push(source)
    return { revision: '9', count: 9, internal: 'private' }
  }
  const request: Request = { viewer: 'Ada', repo: 'R', ticket: '42', route: activity[0] }
  const pages = Array.from({ length: 10 }, () => {
    const snapshot = decide(selected, request, feed, feed, owner)
    assert.ok('revision' in snapshot)
    assert.equal(snapshot.revision, '9')
    return page(feed, Number(snapshot.revision))
  })
  const active = () => pages.filter(p => p.subscribed).length
  const send = (i: number, ...events: Action[]) => { pages[i] = advance(pages[i], ...events) }
  assert.equal(active(), 10)
  // All ten producers exist before any subscriber sees event 10. One reader
  // stalls after authorization while the other nine release their buffers.
  for (const i of pages.keys()) send(i, 10, 'allow reply')
  assert.equal(pages.filter(p => p.buffered === 10).length, 10)
  assert.equal(decide(selected, { ...request, route: edit[0] }, feed, feed, owner).status, 404)
  for (let i = 1; i < pages.length; i++) send(i, 'flush')
  assert.deepEqual(pages[0].sent, [])
  assert.equal(pages.filter(p => p.sent.length === 1).length, 9)
  send(0, 'flush')
  const first = pages.slice()
  for (const i of pages.keys()) {
    send(i, 'disconnect')
    assert.equal(active(), 9 - i)
  }
  for (const i of pages.keys()) {
    const { cursor } = pages[i]
    assert.equal(resume(feed, cursor, 'j', 10, 11), 200)
    pages[i] = page(feed, cursor.through)
  }
  assert.equal(active(), 10)
  for (const i of pages.keys()) send(i, 10, 11, 11, 'allow reply')
  for (let i = 9; i >= 0; i--) {
    send(i, 'flush', 11, 'disconnect')
    assert.deepEqual([...first[i].sent, ...pages[i].sent], ['c', 'a'])
    assert.equal(active(), i)
  }
  assert.equal(active(), 0)
  assert.deepEqual(calls, Array(10).fill('saved'))
})

// Independently compare the emitted prefix, the write boundary and outstanding
// readers after every reachable event. Roles and journals are held fixed here.
function explore(transition: typeof step) {
  const first = page(feed)
  const states = new Map([[JSON.stringify(first), first]])
  const grants: (Grant | null)[] = [feed, null, { ...feed, revision: 2 }]
  for (const before of states.values()) for (const action of actions)
  for (const live of action === 'flush' ? grants : [before.current]) {
    const after = transition(before, action, live)
    const authorized = live === feed
    const mustSend = before.state === 'open' && authorized && action === 'flush' &&
      before.answered && before.buffered !== null
    const n = before.sent.length + Number(mustSend)
    assert.equal(after.sent.length, n, 'wrong output at the boundary')
    assert.deepEqual(after.sent, ['c', 'a', 'b'].slice(0, n), 'non-contiguous owner IDs')
    assert.equal(after.cursor.through, 9 + n)
    if (after.state !== 'open' || ['disconnect', 'revoke', 'reissue'].includes(String(action)) ||
        action === 'flush' && !authorized) {
      assert.equal(after.subscribed, false, 'reader still active')
      assert.equal(after.buffered, null)
    } else assert.equal(after.subscribed, true)
    states.set(JSON.stringify(after), after)
  }
  return states.size
}

test('every interleaving of four positions and five authorization or transport events', t => {
  const states = explore(step)
  t.diagnostic(`${states} reachable states × ${actions.length + 2} events including three possible grants at flush`)
  assert.equal(states, 22)
  assert.equal(explore((p, event, grant) => ({ ...step(p, event, grant) })), states)
  const cached: typeof step = (p, event, grant) => step(p, event, p.answered ? p.current : grant)
  assert.throws(() => explore(cached), /wrong output at the boundary/)
  const leaked: typeof step = (p, event, grant) => event === 'disconnect' ? { ...step(p, event), subscribed: true } : step(p, event, grant)
  assert.throws(() => explore(leaked), /reader still active/)
})

function purposeOracle(open: typeof page, reconnect: typeof resume, transition: typeof step) {
  for (const grant of [ada, { ...ada, purpose: 'edit' } as const]) {
    const denied = open(grant, 11)
    assert.equal(reconnect(grant, denied.cursor, 'j', 12, 15), 403, 'unrelated cursor resumed')
    assert.deepEqual([denied.state, denied.subscribed], ['denied', false], 'unrelated grant subscribed')
    assert.deepEqual(advance(open(grant), 10, 'allow reply', 'flush').sent, [])
    // Even an internally consistent but misrouted producer page is unsafe.
    const ready = advance(page(feed), 10, 'allow reply')
    const wrong = { ...ready, current: grant, cursor: { ...ready.cursor, grant } }
    const dropped = transition(wrong, 'flush', grant)
    assert.deepEqual([dropped.state, dropped.sent, dropped.buffered, dropped.subscribed],
      ['denied', [], null, false], 'unrelated grant flushed an activity frame')
  }
}

test('activity needs its own purpose even when every supplied grant and cursor agrees', () => {
  purposeOracle(page, resume, step)
  const anyCursor: typeof resume = (g, c, j, lo, hi) =>
    g && same(g, c.grant) ? resume(feed, { ...c, grant: feed }, j, lo, hi) : 403
  const anyPage: typeof page = (g, n) => ({ ...page(g, n), state: 'open', subscribed: true, current: g })
  const anyFlush: typeof step = (p, event, g) => g && same(g, p.cursor.grant)
    ? step({ ...p, current: feed, cursor: { ...p.cursor, grant: feed } }, event, feed) : step(p, event, g)
  assert.throws(() => purposeOracle(page, anyCursor, step), /unrelated cursor resumed/)
  assert.throws(() => purposeOracle(anyPage, resume, step), /unrelated grant subscribed/)
  assert.throws(() => purposeOracle(page, resume, anyFlush), /unrelated grant flushed an activity frame/)
})
