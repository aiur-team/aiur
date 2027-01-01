import assert from 'node:assert/strict'
import test from 'node:test'
import { admitCall, settleCall, type Admission, type Hints, type QuotaState, type QuotaStore } from './admission.ts'

const s = 1000, hour = 3600 * s
const limits = { actorPerHour: 100, idlePerHour: 50, keepForForeground: 0 }
const base: Admission = { quotaRef: 'user-1', op: '', actor: 'A', pool: 'core', units: 1, background: false, limits }

// Simulated durable store with a fixed clock. State is kept as text, so every
// call acts like a new process that reads it after a restart.
function fixture() {
  const saved = new Map<string, string>()
  let now = 0, down = false, next = 0
  const store: QuotaStore = {
    transact(quotaRef, decide) {
      if (down) throw new Error('store offline')
      const state: QuotaState = JSON.parse(saved.get(quotaRef) ?? '{"cooldownUntilMs":0,"windows":{},"debits":[]}')
      const result = decide(state, now)
      saved.set(quotaRef, JSON.stringify(state))
      return result
    },
  }
  const admit = (more: Partial<Admission> = {}) => admitCall({ ...base, op: 'op' + ++next, ...more }, store)
  const settle = (op: string, hints: Partial<Hints> = {}, quotaRef = base.quotaRef) =>
    settleCall({ quotaRef, op, hints: { limited: false, ...hints } }, store)
  return {
    admit, settle, at: (ms: number) => { now = ms }, fail: (value: boolean) => { down = value },
    // Learn a window through one ordinary call.
    observe(remaining: number, resetAtMs: number, more: Partial<Admission> = {}) {
      const op = 'observe' + ++next
      assert.equal(admit({ ...more, op }).kind, 'admitted')
      settle(op, { remaining, resetAtMs, used: 1 }, more.quotaRef)
    },
  }
}
const deferred = (cause: string, untilMs: number) => ({ kind: 'deferred', untilMs, causes: [{ cause, untilMs }] })

test('a refusal defers through the latest hint and a shorter hint never shortens it', () => {
  const f = fixture()
  f.at(10 * s)
  for (const op of ['x', 'y']) f.admit({ op, pool: op === 'x' ? 'core' : 'graphql' })
  assert.deepEqual(f.settle('x', { limited: true, resetAtMs: 20 * s, retryAfterMs: 15 * s }), { kind: 'settled', cooldownUntilMs: 25 * s })
  // The delayed reply from another call says to retry after five seconds.
  assert.deepEqual(f.settle('y', { limited: true, retryAfterMs: 5 * s }), { kind: 'settled', cooldownUntilMs: 25 * s })
  f.at(16 * s)
  assert.deepEqual(f.admit(), deferred('cooldown', 25 * s))
  assert.deepEqual(f.admit({ pool: 'graphql' }), deferred('cooldown', 25 * s))
  assert.equal(f.admit({ quotaRef: 'user-2' }).kind, 'admitted')
  f.at(25 * s)
  assert.equal(f.admit({ op: 'z' }).kind, 'admitted')
  // The reset wins when it is later than the retry delay.
  assert.deepEqual(f.settle('z', { limited: true, resetAtMs: 50 * s, retryAfterMs: 5 * s }), { kind: 'settled', cooldownUntilMs: 50 * s })
})

test('a refusal with allowance left waits for the retry delay, not the hourly reset', () => {
  // A secondary limit also carries the reset of the healthy primary window.
  const f = fixture(), healthy = { limited: true, remaining: 4000, resetAtMs: hour }
  f.admit({ op: 'x' })
  assert.deepEqual(f.settle('x', { ...healthy, retryAfterMs: 90 * s }), { kind: 'settled', cooldownUntilMs: 90 * s })
  f.at(90 * s)
  f.admit({ op: 'y' })
  assert.deepEqual(f.settle('y', healthy), { kind: 'settled', cooldownUntilMs: 150 * s })
  f.at(150 * s)
  assert.equal(f.admit().kind, 'admitted')
})

test('a refusal whose reset has already passed pauses as if it had no hint', () => {
  const now = 100 * s
  const cases: [Partial<Hints>, number | undefined][] = [
    [{}, 60 * s], [{ resetAtMs: now - 1 }, 60 * s], [{ resetAtMs: now }, 60 * s], [{ resetAtMs: now + 1 }, 1],
    [{ resetAtMs: now, retryAfterMs: 5 * s }, 5 * s], [{ remaining: 7, resetAtMs: now - 1 }, 60 * s],
    // An exhausted pool waits only for its own reset, and there is nothing to wait for once that has passed.
    [{ remaining: 0, resetAtMs: now - 1 }, undefined], [{ remaining: 0, resetAtMs: now }, undefined],
  ]
  for (const [hints, waitMs] of cases) {
    const f = fixture(), name = JSON.stringify(hints)
    f.at(now)
    f.admit({ op: 'x' })
    const settled = f.settle('x', { limited: true, ...hints })
    if (waitMs !== undefined) {
      const untilMs = now + waitMs
      assert.deepEqual(settled, { kind: 'settled', cooldownUntilMs: untilMs }, name)
      for (const pool of ['core', 'graphql'] as const) assert.deepEqual(f.admit({ pool }), deferred('cooldown', untilMs), name)
      f.at(untilMs)
    } else assert.deepEqual(settled, { kind: 'settled' }, name)
    assert.equal(f.admit().kind, 'admitted', name)
  }
})

test('two instances and two actors racing for the last request admit exactly one across a restart', async () => {
  const f = fixture()
  f.observe(1, hour)
  const race = await Promise.all(['A', 'B'].map(async actor => { await Promise.resolve(); return f.admit({ actor, op: 'last-' + actor }) }))
  assert.deepEqual(race, [{ kind: 'admitted', op: 'last-A', pool: 'core', units: 1, remaining: 0, resetAtMs: hour }, deferred('pool', hour)])
  assert.equal(f.admit({ op: 'last-A' }).kind, 'duplicate')
  // A higher header in the same window cannot refund the reserved unit.
  assert.deepEqual(f.settle('last-A', { remaining: 40, resetAtMs: hour }), { kind: 'settled' })
  assert.deepEqual(f.admit(), deferred('pool', hour))
  assert.equal(f.settle('last-A', { used: 0 }).kind, 'duplicate')
  assert.equal(f.admit({ pool: 'graphql', units: 5 }).kind, 'admitted', 'GraphQL has its own allowance')
})

test('unreported use stays absent and charged, while reported points return only their own reservation', () => {
  const f = fixture()
  f.observe(20, hour, { pool: 'graphql' })
  assert.equal(f.admit({ op: 'q1', pool: 'graphql', units: 10 }).kind, 'admitted')
  assert.equal(f.admit({ op: 'q2', pool: 'graphql', units: 10 }).kind, 'admitted')
  assert.deepEqual(f.settle('q1'), { kind: 'settled' })
  assert.deepEqual(f.admit({ pool: 'graphql' }), deferred('pool', hour))
  assert.deepEqual(f.settle('q2', { used: 3 }), { kind: 'settled', points: 3 })
  assert.deepEqual(f.admit({ op: 'q3', pool: 'graphql', units: 7 }),
    { kind: 'admitted', op: 'q3', pool: 'graphql', units: 7, remaining: 0, resetAtMs: hour })
  f.admit({ op: 'c' })
  assert.deepEqual(f.settle('c', { used: 1 }), { kind: 'settled', core: 1 })
})

test('unreported use counts toward the hourly ceiling until the ledger drops it', () => {
  const f = fixture(), one = { ...limits, actorPerHour: 1 }
  f.admit({ op: 'once', limits: one })
  f.settle('once', { remaining: 50, resetAtMs: 2 * hour })
  assert.deepEqual(f.admit({ limits: one }), deferred('actor', hour))
  f.at(hour)
  assert.equal(f.admit({ op: 'once', limits: one }).kind, 'admitted')
})

test('a late reply neither moves the reset earlier nor refunds a newer window', () => {
  const f = fixture()
  f.observe(12, 60 * s)
  for (const op of ['early', 'slow']) f.admit({ op, units: 5 })
  f.settle('early', { remaining: 2, resetAtMs: 50 * s, used: 5 })
  assert.deepEqual(f.admit({ units: 3 }), deferred('pool', 60 * s))
  f.at(61 * s)
  f.observe(8, hour)
  const left = f.admit({ op: 'first' })
  f.settle('slow', { used: 1 })
  const next = f.admit({ op: 'second' })
  assert.ok(left.kind === 'admitted' && next.kind === 'admitted' && next.remaining === left.remaining! - 1)
})

test('a header does not count calls that are still in flight', () => {
  const f = fixture()
  f.observe(10, hour)
  for (const op of ['a', 'b', 'c']) f.admit({ op })
  f.settle('a', { remaining: 2, resetAtMs: hour, used: 1 })
  assert.deepEqual(f.admit(), deferred('pool', hour))
})

test('local ceilings are reported apart from healthy upstream capacity', () => {
  const f = fixture(), small = { actorPerHour: 2, idlePerHour: 3, keepForForeground: 0 }
  f.observe(4000, 2 * hour, { actor: 'setup' })
  f.at(5 * s)
  f.admit({ limits: small })
  f.at(6 * s)
  f.admit({ limits: small })
  assert.deepEqual(f.admit({ limits: small }), deferred('actor', hour + 5 * s))
  assert.equal(f.admit({ actor: 'B', limits: small }).kind, 'admitted')
  // The idle ceiling is absolute. More actors cannot raise it.
  for (const actor of ['C', 'D', 'E']) assert.equal(f.admit({ actor, background: true, limits: small }).kind, 'admitted')
  assert.deepEqual(f.admit({ actor: 'F', background: true, limits: small }), deferred('idle', hour + 6 * s))
  f.at(hour + 5 * s)
  assert.equal(f.admit({ limits: small }).kind, 'admitted')
})

test('background work leaves capacity for foreground decisions', () => {
  const f = fixture(), keep = { ...limits, keepForForeground: 5 }
  f.observe(6, hour)
  assert.equal(f.admit({ background: true, limits: keep }).kind, 'admitted')
  assert.deepEqual(f.admit({ background: true, limits: keep }), deferred('reserved', hour))
  assert.equal(f.admit({ limits: keep }).kind, 'admitted')
})

test('an unknown window admits one call at a time and recovers without lifting another hold', () => {
  const f = fixture()
  f.observe(1, 30 * s)
  f.admit({ op: 'spent' })
  f.settle('spent', { limited: true, remaining: 0, resetAtMs: 30 * s, used: 1 })
  assert.equal(f.admit({ pool: 'graphql', op: 'other' }).kind, 'admitted', 'an exhausted pool pauses only itself')
  f.at(30 * s)
  assert.deepEqual(f.admit({ op: 'probe' }), { kind: 'admitted', op: 'probe', pool: 'core', units: 1 })
  assert.deepEqual(f.admit(), deferred('unknown', 90 * s))
  // The reply omits the reset, so the window stays unknown but is not stuck.
  f.settle('probe', { remaining: 50, used: 1 })
  assert.deepEqual(f.admit({ op: 'again' }), { kind: 'admitted', op: 'again', pool: 'core', units: 1 })
  f.at(90 * s)
  assert.equal(f.admit({ op: 'lost' }).kind, 'admitted', 'a lost probe cannot hold the pool forever')
  f.settle('lost', { remaining: 50, resetAtMs: hour, used: 1 })
  assert.deepEqual(f.admit({ op: 'known' }), { kind: 'admitted', op: 'known', pool: 'core', units: 1, remaining: 48, resetAtMs: hour })
})

test('a failed store or malformed request never grants an allowance', () => {
  const f = fixture()
  f.observe(5, hour)
  f.fail(true)
  assert.deepEqual(f.admit(), { kind: 'unavailable' })
  assert.deepEqual(f.settle('x'), { kind: 'unavailable' })
  f.fail(false)
  for (const bad of [{ units: 0 }, { units: NaN }, { units: 101 }, { units: 51, background: true }, { actor: '' }, { quotaRef: '' }])
    assert.deepEqual(f.admit(bad), { kind: 'invalid' })
  assert.deepEqual(f.settle('never-admitted', { used: 0 }), { kind: 'invalid' })
  f.admit({ op: 'n' })
  assert.deepEqual(f.settle('n', { remaining: -1 }), { kind: 'invalid' })
  f.admit({ op: 'm' })
  assert.deepEqual(f.settle('m', { limited: true }), { kind: 'settled', cooldownUntilMs: 60 * s })
})

for (const pool of ['core', 'graphql'] as const) test(`an older ${pool} header that arrives last cannot offer a call that GitHub no longer has`, () => {
  const f = fixture()
  f.admit({ op: 'other', pool: pool === 'core' ? 'graphql' : 'core' })
  assert.equal(f.admit({ op: 'first', pool }).kind, 'admitted')
  f.at(60 * s - 1)
  assert.deepEqual(f.admit({ pool }), deferred('unknown', 60 * s))
  f.at(60 * s)
  assert.equal(f.admit({ op: 'second', pool }).kind, 'admitted')
  // GitHub had two left and handled both in order. The reply to the second has no quota headers.
  assert.deepEqual(f.settle('second'), { kind: 'settled' })
  assert.deepEqual(f.settle('first', { remaining: 1, resetAtMs: hour }), { kind: 'settled' })
  assert.deepEqual(f.admit({ pool }), deferred('pool', hour))
  assert.equal(f.settle('first', { remaining: 1, resetAtMs: hour, used: 0 }).kind, 'duplicate')
  assert.deepEqual(f.admit({ pool }), deferred('pool', hour))
  // A call that ended before the next one started is already in its header.
  f.at(hour)
  assert.equal(f.admit({ op: 'fresh', pool }).kind, 'admitted')
  f.settle('fresh', { remaining: 9, resetAtMs: 2 * hour, used: 1 })
  const next = f.admit({ pool })
  assert.equal(next.kind === 'admitted' && next.remaining, 8)
})

for (const pool of ['core', 'graphql'] as const) test(`a ${pool} reply counts until its call is an hour old, also when no other call came between`, () => {
  const late = (ms: number) => {
    const f = fixture()
    f.admit({ op: 'slow', pool })
    f.at(ms)
    const reply = f.settle('slow', { limited: true, remaining: 7, resetAtMs: 2 * hour, retryAfterMs: 5 * s })
    f.at(ms + 5 * s)
    return [reply.kind, f.admit({ pool })]
  }
  assert.deepEqual(late(hour - 1), ['settled', { kind: 'admitted', op: 'op2', pool, units: 1, remaining: 6, resetAtMs: 2 * hour }])
  // The window stays unknown and the refusal opens no cooldown.
  assert.deepEqual(late(hour), ['invalid', { kind: 'admitted', op: 'op2', pool, units: 1 }])
})

for (const pool of ['core', 'graphql'] as const) test(`a ${pool} call stays in the record while an open call may have an older header`, () => {
  const f = fixture(), other = pool === 'core' ? 'graphql' : 'core', reset = hour + 60 * s
  f.admit({ op: 'a', pool })
  f.at(60 * s)
  assert.equal(f.admit({ op: 'b', pool }).kind, 'admitted')
  // GitHub handles b first, with one left. Then a takes that one.
  f.at(61 * s)
  f.settle('a')
  f.at(hour)
  assert.equal(f.admit({ op: 'c', pool: other }).kind, 'admitted')
  f.at(hour + s)
  assert.deepEqual(f.settle('b', { remaining: 1, resetAtMs: reset }), { kind: 'settled' })
  assert.deepEqual(f.admit({ pool }), deferred('pool', reset))
})

test('a record kept for an older header is no use of the last hour, and its name is free again', () => {
  const f = fixture(), two = { ...limits, actorPerHour: 2 }
  f.admit({ op: 'a' })
  f.at(60 * s)
  f.admit({ op: 'b' })
  f.at(hour)
  assert.equal(f.admit({ op: 'a', limits: two }).kind, 'admitted')
})

// Three calls against a simulated GitHub with two units left. Its window ends at `reset` and then has two again.
// A call may cost less than it reserved. The first may only cost all of it.
const costs = { a: 1, b: 2, c: 1 }, actual = { a: [1], b: [1, 2], c: [0, 1] }
// A short run over a reset, and a long run in which the first call is an hour old before its window ends.
const clocks = { short: { times: [0, 60 * s, 120 * s], reset: 120 * s }, long: { times: [0, 60 * s, hour], reset: hour + 60 * s } }
type Name = keyof typeof costs
type Sent = { sentMs: number, at: 'travelling' | 'handled' | 'settled', window?: number, used: number, limited: boolean, remaining: number, resetAtMs: number }
type World = { quota: QuotaState, time: number, left: number, calls: Partial<Record<Name, Sent>> }
type Break = 'an old header is complete' | 'an hour ends every record' | 'a second reply is counted again'

// Try every order with the real operations. The judge knows only what GitHub has and what is on its way.
function explore(pool: Admission['pool'], clock: keyof typeof clocks, broken?: Break) {
  const { times, reset } = clocks[clock]
  const first: World = { quota: { cooldownUntilMs: 0, windows: {}, debits: [] }, time: 0, left: 2, calls: {} }
  const worlds = new Map([[JSON.stringify(first), first]]), faults = new Set<string>()
  let steps = 0
  function visit(world: World, change: (next: World, store: QuotaStore) => string | void) {
    const next = structuredClone(world), store: QuotaStore = { transact: (_, decide) => decide(next.quota, times[next.time]) }
    const fault = change(next, store), window = next.quota.windows[pool]
    const travelling = (Object.keys(next.calls) as Name[]).filter(op => next.calls[op]!.at === 'travelling' && times[next.time] - next.calls[op]!.sentMs < hour)
    const due = travelling.reduce((total, op) => total + costs[op], 0)
    if (fault) faults.add(fault)
    if (window && window.resetAtMs > times[next.time] && window.remaining > 0 && window.remaining + due > next.left) faults.add('offered twice')
    steps++
    worlds.set(JSON.stringify(next), next)
  }
  for (const world of worlds.values()) {
    if (broken && faults.size) break
    if (world.time < times.length - 1) visit(world, next => { if (times[++next.time] === reset) next.left = 2 })
    for (const op of Object.keys(costs) as Name[]) {
      const call = world.calls[op], old = call && times[world.time] - call.sentMs >= hour
      if (!call) visit(world, (next, store) => {
        const receipt = admitCall({ ...base, op, pool, units: costs[op] }, store)
        if (receipt.kind === 'admitted') next.calls[op] = { sentMs: times[next.time], at: 'travelling', window: receipt.resetAtMs, used: 0, limited: false, remaining: 0, resetAtMs: 0 }
      })
      else if (call.at === 'travelling') for (const used of old ? [] : actual[op]) visit(world, next => {
        const limited = next.left < used, resetAtMs = times[next.time] < reset ? reset : 2 * hour
        if (!limited) next.left -= used
        next.calls[op] = { ...call, at: 'handled', used: limited ? 0 : used, limited, remaining: limited ? 0 : next.left, resetAtMs }
        if (limited && call.window === resetAtMs) return 'sent without allowance'
      })
      else for (const header of [true, false]) for (const cost of call.at === 'settled' ? [true] : [true, false]) visit(world, (next, store) => {
        const hints = { limited: call.limited, ...(header && { remaining: call.remaining, resetAtMs: call.resetAtMs }), ...(cost && { used: call.used }) }
        const row = next.quota.debits.find(debit => debit.op === op)
        if (row && broken === 'a second reply is counted again') row.settled = false
        if (broken === 'an hour ends every record') next.quota.debits = next.quota.debits.filter(debit => debit.atMs > times[next.time] - hour)
        const { kind } = settleCall({ quotaRef: base.quotaRef, op, hints }, store)
        // Without the time of its end, a call looks as if every later header shows it.
        if (row && broken === 'an old header is complete') row.settledMs = -1
        // A copy of the reply later claims the most it can: no cost and a full window.
        next.calls[op] = { sentMs: call.sentMs, at: 'settled', used: 0, limited: false, remaining: 2, resetAtMs: 2 * hour }
        if (!broken && kind !== (old ? 'invalid' : call.at === 'settled' ? 'duplicate' : 'settled')) return 'counted twice'
      })
    }
  }
  return { worlds: worlds.size, steps, faults: [...faults] }
}

test('every order of three calls, delayed or missing headers, costs and a reset stays within what GitHub has', () => {
  for (const pool of ['core', 'graphql'] as const) {
    assert.deepEqual(explore(pool, 'short'), { worlds: 36_558, steps: 259_778, faults: [] })
    assert.deepEqual(explore(pool, 'long'), { worlds: 19_156, steps: 128_727, faults: [] })
  }
  for (const [broken, clock] of [['an old header is complete', 'short'], ['a second reply is counted again', 'short'], ['an hour ends every record', 'long']] as const)
    assert.deepEqual(explore('core', clock, broken).faults, ['offered twice'], broken)
})
