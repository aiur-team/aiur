import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseProvider } from './choose.ts'
import { proposeEffort } from './effort.ts'

const route = {
  id: 'team', host: 'local', provider: 'claude', transport: 'cli', model: 'claude-opus-4-8', family: 'opus',
  account: 'team', billing: 'subscription', billingRef: 'team-plan',
} as const
const team = {
  route, granted: true, funding: 'funded', operations: ['run'], efforts: ['medium', 'high'],
} as const
const job = { host: route.host, operation: 'run', minimum: 'medium', candidates: [team] } as const
const short = { window: 'five-hour', fresh: true, resetInMs: 6000, surplus: 4, reserved: 2, protected: 1 }
const week = { ...short, window: 'weekly', resetInMs: 80000, surplus: 12 }
const evidence = {
  model: route.model, from: 'medium' as const, to: 'high' as const, matched: true, withinBudget: true, recoveryPreserved: true,
  pairs: [{ id: 'a', floorMs: 30, higherMs: 20 }, { id: 'b', floorMs: 50, higherMs: 45 }],
}
const boost = {
  route, operation: 'run', from: 'medium', to: 'high', cost: 2, required: ['five-hour', 'weekly'],
  forecasts: [short, week], evidence,
} as const

test('simulated allowance keeps two reservations and a protected share, then funds an exact fit', () => {
  const direct = chooseProvider(job)
  const floor = proposeEffort(job, boost)
  assert.deepEqual(floor, {
    status: 'floor', choice: direct, effort: 'medium', reason: 'insufficient', window: 'five-hour',
  })
  const released = { ...boost, forecasts: [{ ...short, reserved: 1 }, week] }
  assert.deepEqual(proposeEffort(job, released), {
    status: 'raised', choice: direct, effort: 'high', reason: 'surplus',
  })
})

type Request = Parameters<typeof chooseProvider>[0]
type Boost = NonNullable<Parameters<typeof proposeEffort>[1]>
type Forecast = Boost['forecasts'][number]
const free = { ...short, surplus: 11 }
const ample = { ...boost, forecasts: [free, week] } as const

test('each overlapping window has an independent veto and a named reason', () => {
  const cases: [Forecast[], string, string][] = [
    [[free, { ...week, surplus: 4 }], 'insufficient', 'weekly'],
    [[{ ...free, fresh: false }, week], 'stale', 'five-hour'],
    [[{ ...free, resetInMs: 0 }, week], 'reset', 'five-hour'],
    [[week], 'missing', 'five-hour'],
    [[free, { ...week, surplus: undefined }], 'unknown', 'weekly'],
    [[{ ...free, surplus: 10, fresh: false }, { ...week, surplus: 10 }], 'stale', 'five-hour'],
  ]
  for (const [forecasts, reason, window] of cases) {
    for (const rows of [forecasts, forecasts.toReversed()]) {
      assert.deepEqual(proposeEffort(job, { ...boost, forecasts: rows }), {
        status: 'floor', choice: chooseProvider(job), effort: 'medium', reason, window,
      })
    }
  }
})

test('a funded maximum, unsupported increase, frozen retry and owner ceiling all preserve the funded effort', () => {
  const maximum = { ...job, minimum: 'max', candidates: [{ ...team, efforts: ['max'] }] } as const
  for (const target of ['max', 'high'] as const) {
    const result = proposeEffort(maximum, { ...ample, from: 'max', to: target })
    assert.equal(result.status, 'floor')
    assert.equal(result.effort, 'max')
  }
  const requests: [Request, string][] = [
    [{ ...job, ceiling: 'medium' }, 'ceiling'],
    [{ ...job, candidates: [{ ...team, efforts: ['medium'] }] }, 'unsupported'],
    [{ ...job, retry: { route, effort: 'medium' } }, 'retry'],
  ]
  for (const [request, reason] of requests) {
    const result = proposeEffort(request, ample)
    assert.equal(result.status, 'floor')
    assert.equal(result.effort, 'medium')
    assert.equal(result.reason, reason)
  }
  const supportsBoth = { ...job, candidates: [{ ...team, efforts: ['low', 'medium', 'high'] }] } as const
  assert.equal(proposeEffort(supportsBoth, { ...ample, to: 'low' }).reason, 'not higher')
  assert.equal(proposeEffort(job, { ...ample, from: 'low' }).reason, 'scope')
  assert.equal(proposeEffort(job, { ...ample, operation: 'review' }).reason, 'scope')
})

const work = {
  ...team, route: { ...route, id: 'work', account: 'work', billingRef: 'work-plan' },
  surplus: { fresh: true, resetInMs: 10 },
} as const

test('ordered and Smart select accounts before checking a separately permitted increase', () => {
  for (const allocation of ['ordered', 'smart'] as const) {
    const request = { ...job, allocation, candidates: [team, work] }
    const selected = allocation === 'ordered' ? route : work.route
    const direct = chooseProvider(request)
    assert.equal(direct.status, 'chosen')
    assert.deepEqual(direct.route, selected)
    assert.deepEqual(proposeEffort(request), { status: 'floor', choice: direct, effort: 'medium', reason: 'off' })
    assert.deepEqual(proposeEffort(request, { ...ample, route: selected }), {
      status: 'raised', choice: direct, effort: 'high', reason: 'surplus',
    })
    const other = selected === route ? work.route : route
    assert.equal(proposeEffort(request, { ...ample, route: other }).status, 'floor')
  }
})

test('an explicit ticket or override effort is exact in both modes, even with expiring surplus', () => {
  const release = { id: route.model, provider: route.provider, alias: 'opus', channel: 'stable' } as const
  const table = { revision: 'r1', levels: {} }
  const policy = {
    gateway: table, repository: table, catalog: { revision: 'c1', fresh: true, releases: [release] },
    decisionRef: 't1', ticket: { revision: 't1', tags: ['model:opus', 'effort:medium'], authorized: ['model', 'effort'] },
  } as const
  for (const allocation of ['ordered', 'smart'] as const) {
    const request = { ...job, allocation, policy }
    const high = { ...policy, ticket: { ...policy.ticket, tags: ['model:opus', 'effort:high'] } }
    const override = { current: true, revision: 'o1', authorized: ['effort'], effort: 'medium' } as const
    for (const settings of [policy, { ...high, override }]) {
      const exact = proposeEffort({ ...request, policy: settings }, ample)
      assert.equal(exact.status, 'floor')
      assert.equal(exact.effort, 'medium')
      assert.equal(exact.reason, 'explicit')
    }
    const requested = proposeEffort({ ...request, policy: high })
    assert.equal(requested.status, 'floor')
    assert.equal(requested.effort, 'high')
    assert.equal(proposeEffort({ ...request, policy: high, ceiling: 'medium' }, ample).status, 'hold')
    assert.equal(proposeEffort({ ...request, policy: high, candidates: [{ ...team, efforts: ['medium'] }] }, ample).status, 'hold')
  }
})

test('the chooser still owns funding, health and exact authorization of the payer', () => {
  for (const change of [
    { granted: false }, { blocked: 'authentication' }, { funding: 'unknown' }, { funding: 'exhausted' },
  ] as const) {
    const request = { ...job, candidates: [{ ...team, ...change }] }
    const direct = chooseProvider(request)
    assert.equal(direct.status, 'hold')
    assert.deepEqual(proposeEffort(request, ample), direct)
  }
  const paid = { ...route, billing: 'credits', billingRef: 'corp' } as const
  const request = { ...job, candidates: [{ ...team, route: paid }] }
  const increase = { ...ample, route: paid }
  assert.equal(proposeEffort(request, increase).status, 'hold')
  const approved = { ...request, paidRoutes: [paid] }
  assert.equal(proposeEffort(approved, increase).status, 'raised')
  for (const change of [{ account: 'R' }, { billingRef: 'different' }, { billing: 'api' }] as const) {
    const rebound = { ...paid, ...change }
    assert.equal(proposeEffort({ ...request, paidRoutes: [rebound] }, increase).status, 'hold')
    assert.equal(proposeEffort(approved, { ...increase, route: rebound }).status, 'floor')
  }
})

test('earlier gains alone never carry over to the new revision', () => {
  const next = { ...route, model: 'claude-opus-4-9' }
  const request = { ...job, candidates: [{ ...team, route: next }] }
  const changed = { ...ample, route: next }
  assert.equal(proposeEffort(request, changed).reason, 'evidence')
  assert.equal(proposeEffort(request, { ...changed, evidence: { ...evidence, model: next.model } }).status, 'raised')
  const [first, last] = evidence.pairs
  for (const change of [
    { matched: false }, { withinBudget: false }, { recoveryPreserved: false },
    { pairs: [first] }, { pairs: [first, first] }, { pairs: [first, { ...last, higherMs: last.floorMs }] },
  ]) {
    assert.equal(proposeEffort(job, { ...ample, evidence: { ...evidence, ...change } }).reason, 'evidence')
  }
})

test('a two-window forecast must be complete, unambiguous and safe to count', () => {
  const invalidUnits = [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '2', null]
  const bad: unknown[] = [
    { ...ample, cost: 0 }, { ...ample, required: [] }, { ...ample, required: ['weekly', 'weekly'] },
    { ...ample, forecasts: [] }, { ...ample, forecasts: [free, week, week] },
    { ...ample, forecasts: [free, week, { ...week, window: 'foreign' }] },
    { ...ample, forecasts: [free, null] }, { ...ample, forecasts: [free, { ...week, fresh: 'yes' }] },
    { ...ample, forecasts: [free, { ...week, resetInMs: Infinity }] },
    { ...ample, forecasts: [free, { ...week, protected: undefined }] },
    { ...ample, forecasts: [free, Object.create(week)] }, Object.create(ample),
    { ...ample, evidence: Object.create(evidence) }, { ...ample, evidence: undefined },
    { ...ample, evidence: { ...evidence, pairs: [evidence.pairs[0], null] } },
  ]
  for (const value of invalidUnits) {
    bad.push({ ...ample, cost: value })
    for (const field of ['surplus', 'reserved', 'protected']) {
      bad.push({ ...ample, forecasts: [free, { ...week, [field]: value }] })
    }
  }
  for (const input of bad) assert.equal(proposeEffort(job, input as Boost).status, 'floor')
})

test('full cost applies to each window even when the target skips a supported level', () => {
  const request = { ...job, candidates: [{ ...team, efforts: ['medium', 'high', 'max'] }] } as const
  const target = { ...ample, to: 'max', cost: 9, evidence: { ...evidence, to: 'max' } } as const
  const before = structuredClone({ request, target })
  assert.deepEqual(proposeEffort(request, target), {
    status: 'floor', choice: chooseProvider(request), effort: 'medium', reason: 'insufficient', window: 'five-hour',
  })
  assert.deepEqual({ request, target }, before)
  const released = { ...target, forecasts: [week, { ...free, reserved: 1 }] }
  assert.equal(proposeEffort(request, released).status, 'raised')
})

test('bounded two-window allocations can pay every promised unit as well as the increase', () => {
  function readings(template: Forecast) {
    const all: (Forecast | null)[] = [null]
    for (const surplus of [undefined, 0, 1, 2, 3, 4]) for (const reserved of [0, 1, 2]) {
      for (const share of [0, 1]) for (const fresh of [false, true]) {
        all.push({ ...template, surplus, reserved, protected: share, fresh })
      }
    }
    return all
  }
  function fits(row: Forecast | null) {
    if (!row?.fresh || row.surplus === undefined) return false
    const available = Array(row.surplus).fill(true)
    for (const demand of [2, row.reserved, row.protected]) {
      for (let unit = 0; unit < demand; unit++) if (!available.pop()) return false
    }
    return true
  }
  let checked = 0
  let raised = 0
  const first = readings(short)
  const second = readings(week)
  for (const a of first) for (const b of second) {
    const forecasts = [a, b].filter(row => row !== null)
    for (const enabled of [false, true]) for (const supported of [false, true]) {
      const candidate = supported ? team : { ...team, efforts: ['medium'] } as const
      const result = proposeEffort({ ...job, candidates: [candidate] }, enabled ? { ...boost, forecasts } : undefined)
      const expected = enabled && supported && fits(a) && fits(b)
      assert.equal(result.status, expected ? 'raised' : 'floor')
      assert.equal(result.effort, expected ? 'high' : 'medium')
      checked++
      if (result.status === 'raised') raised++
    }
  }
  assert.deepEqual([checked, raised], [21316, 81])
})

test('saved comparisons cannot justify another target or a different starting effort', () => {
  const request = { ...job, candidates: [{ ...team, efforts: ['medium', 'high', 'max'] }] } as const
  const comparison = { ...evidence, from: 'medium', to: 'high' } as const
  const wrongTarget = proposeEffort(request, { ...ample, to: 'max', evidence: comparison })
  assert.equal(wrongTarget.reason, 'evidence')
  const wrongStart = { ...comparison, from: 'low' } as const
  assert.equal(proposeEffort(job, { ...ample, evidence: wrongStart }).reason, 'evidence')
  assert.equal(proposeEffort(job, { ...ample, evidence: comparison }).status, 'raised')
})
