import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseProvider } from './choose.ts'
import { classifyRoute } from './health.ts'

const route = {
  id: 'work', host: 'cloud', provider: 'claude', transport: 'headless', model: 'claude-opus-4-8',
  family: 'opus', account: 'Q', billing: 'subscription', billingRef: 'work-plan',
} as const
const candidate = {
  route, granted: true, funding: 'funded', operations: ['thread.start'], efforts: ['medium'],
} as const
const job = { host: route.host, operation: 'thread.start', minimum: 'medium', candidates: [candidate] } as const
const preview = { route, login: 'q1', generation: 'g1' }
const current = { ...preview, signedIn: true, granted: true, operations: job.candidates[0].operations }
const query = { preview, current, operation: job.operation, attempt: 'issue-7/1', windows: ['five-hour', 'weekly'] }
const account = { provider: 'claude', account: 'Q' }

test('simulated thread timeout, failed meter and direct success leave the original launch unresolved', () => {
  const events = [
    { kind: 'reading', freshness: 'fresh', ...account },
    { kind: 'timeout', attempt: query.attempt },
    { kind: 'meter failed', ...account },
    { kind: 'direct success', ...account },
  ] as const
  const health = classifyRoute({ ...query, events })
  assert.deepEqual(health, {
    attempt: 'unknown', meter: 'stale', limited: [], blocked: 'unknown', reason: 'launch unknown',
  })
  const separate = classifyRoute({ ...query, attempt: 'issue-8/1', events })
  assert.deepEqual(separate, { attempt: 'unaffected', meter: 'stale', limited: [], reason: 'clear' })
  assert.equal(chooseProvider({ ...job, candidates: [{ ...candidate, blocked: health.blocked }] }).status, 'hold')
  assert.equal(chooseProvider({ ...job, candidates: [{ ...candidate, blocked: separate.blocked }] }).status, 'chosen')
  const refreshed = classifyRoute({
    ...query, events: [...events, events[0], { kind: 'outage', attempt: query.attempt }],
  })
  assert.deepEqual(refreshed, { ...health, meter: 'fresh' })
})

type Query = Parameters<typeof classifyRoute>[0]
type Event = Query['events'][number]
const rejected = { kind: 'rejected', ...account } as const
const verified = {
  kind: 'verified', ...account, host: route.host, login: preview.login, generation: preview.generation,
} as const
const limit = { kind: 'limited', ...account, window: 'five-hour' } as const

function alias(login: string, binding: Partial<Query['preview']['route']> = {}): Omit<Query, 'events'> {
  const other = { ...preview, login, route: { ...route, id: login, ...binding } }
  return { ...query, preview: other, current: { ...current, ...other } }
}
const q2 = alias('q2')
const r = alias('r', { ...route, id: 'other', account: 'R', billingRef: 'other-plan' })

test('a provider outage affects only one attempt and leaves usage and authentication alone', () => {
  const events = [
    { kind: 'reading', ...account, freshness: 'fresh' },
    { kind: 'outage', attempt: query.attempt },
  ] as const
  const before = structuredClone({ events, candidate })
  assert.deepEqual(classifyRoute({ ...query, events }), {
    attempt: 'transient', meter: 'fresh', limited: [], blocked: 'unavailable', reason: 'outage',
  })
  assert.deepEqual(classifyRoute({ ...query, attempt: 'new', events }), {
    attempt: 'unaffected', meter: 'fresh', limited: [], reason: 'clear',
  })
  assert.deepEqual({ events, candidate }, before)
  assert.equal(classifyRoute({ ...query, events: [{ kind: 'meter failed', ...account }] }).meter, 'unknown')
})

test('auth follows the provider account across aliases and attempts until each login is verified', () => {
  const events = [rejected, { kind: 'direct success', ...account }, verified] as const
  const later = { ...query, attempt: 'next' }
  for (const other of [later, q2, alias('new-name')]) {
    const failure = classifyRoute({ ...other, events: events.slice(0, 2) })
    assert.equal(failure.blocked, 'authentication')
  }
  assert.equal(classifyRoute({ ...later, events }).reason, 'clear')
  assert.equal(classifyRoute({ ...q2, events }).blocked, 'authentication')
  assert.equal(classifyRoute({ ...r, events }).reason, 'clear')
  assert.equal(classifyRoute({ ...alias('p', { ...route, provider: 'different' }), events }).reason, 'clear')
  for (const change of [{ generation: 'old' }, { host: 'local' }, { login: 'q2' }, { account: 'R' }]) {
    assert.equal(classifyRoute({ ...later, events: [rejected, { ...verified, ...change }] }).blocked, 'authentication')
  }
  assert.equal(classifyRoute({ ...later, events: [...events, rejected] }).blocked, 'authentication')
  const rotated = { ...current, generation: 'g2' }
  const newLogin = { ...verified, generation: 'g2' }
  assert.equal(classifyRoute({ ...later, current: rotated, events: [...events, newLogin] }).reason, 'login changed')
  const renewed = { ...later, preview: rotated, current: rotated }
  assert.equal(classifyRoute({ ...renewed, events }).blocked, 'authentication')
  assert.equal(classifyRoute({ ...renewed, events: [...events, newLogin] }).reason, 'clear')
})

test('one limited window excludes both aliases, leaving the weekly meter and a funded alternate available', () => {
  const events = [{ kind: 'reading', ...account, freshness: 'fresh' }, limit, limit] as const
  const candidates = [query, q2, r].map(scope => {
    const health = classifyRoute({ ...scope, events })
    return { ...candidate, route: scope.preview.route, blocked: health.blocked }
  })
  const result = chooseProvider({ ...job, candidates })
  assert.equal(result.status, 'chosen')
  assert.deepEqual(result.route, r.preview.route)
  assert.deepEqual(result.excluded, [{ id: 'work', reason: 'unavailable' }, { id: 'q2', reason: 'unavailable' }])
  assert.deepEqual(classifyRoute({ ...q2, events }), {
    attempt: 'unaffected', meter: 'fresh', limited: ['five-hour'], blocked: 'unavailable', reason: 'rate limit',
  })
  assert.equal(classifyRoute({ ...q2, events, windows: ['weekly'] }).reason, 'clear')
  const reset = { ...limit, kind: 'reset' } as const
  for (const change of [{ window: 'weekly' }, { provider: 'different' }, { account: 'R' }]) {
    assert.equal(classifyRoute({ ...q2, events: [...events, { ...reset, ...change }] }).reason, 'rate limit')
  }
  assert.equal(classifyRoute({ ...q2, events: [...events, reset] }).reason, 'clear')
  const unknown = { kind: 'timeout', attempt: query.attempt } as const
  assert.equal(classifyRoute({ ...r, events: [...events, unknown] }).reason, 'launch unknown')
})

test('a preview is tied to the current grant, operation, effective billing and login generation', () => {
  const selection = chooseProvider(job)
  assert.equal(selection.status, 'chosen')
  const failures: [Partial<Query['current']>, string][] = [
    [{ generation: 'rotated' }, 'login changed'], [{ login: 'q2' }, 'login changed'],
    [{ signedIn: false }, 'sign-in expired'], [{ granted: false }, 'grant'],
    [{ operations: ['read'] }, 'operation'], [{ route: { ...route, account: 'R' } }, 'route changed'],
    [{ route: { ...route, host: 'local' } }, 'route changed'], [{ route: { ...route, model: 'N' } }, 'route changed'],
    [{ route: { ...route, billing: 'api' } }, 'billing changed'],
    [{ route: { ...route, billingRef: 'different' } }, 'billing changed'],
  ]
  for (const [change, reason] of failures) {
    const effective = { ...current, ...change, credential: 'private-credential' }
    const status = classifyRoute({ ...query, preview: { ...preview, route: selection.route }, current: effective, events: [] })
    assert.equal(status.reason, reason)
    assert.ok(status.blocked)
    assert.doesNotMatch(JSON.stringify(status), /private-credential/)
    const paid = { ...candidate, route: { ...route, id: 'paid', billing: 'api', billingRef: 'corp' } } as const
    const retry = chooseProvider({
      ...job, retry: selection, candidates: [{ ...candidate, blocked: status.blocked }, paid], paidRoutes: [paid.route],
    })
    assert.equal(retry.status, 'hold')
  }
  assert.equal(classifyRoute({ ...query, events: [] }).reason, 'clear')
})

test('missing or inherited host facts cannot establish a login, grant or operation', () => {
  for (const changed of [
    { current: undefined }, { current: Object.create(current) },
    { current: { ...current, signedIn: undefined } }, { current: { ...current, granted: 'yes' } },
    { preview: { ...preview, generation: '' } }, { windows: [] }, { windows: ['short', 'short'] },
    { events: [rejected, Object.create(verified)] }, { events: [{ kind: 'unknown' }] },
    { events: [{ kind: 'timeout', attempt: '' }] }, { events: [null] },
  ]) {
    const uncertain = classifyRoute({ ...query, events: [], ...changed } as Query)
    assert.ok(uncertain.blocked)
  }
})

test('a healthy paid candidate still needs the exact approval for that payer', () => {
  const paid = { ...route, billing: 'api', billingRef: 'org' } as const
  const scope = alias('paid', paid)
  const { blocked } = classifyRoute({ ...scope, events: [] })
  const request = { ...job, candidates: [{ ...candidate, route: paid, blocked }] }
  assert.equal(chooseProvider({ ...request, paidRoutes: [paid] }).status, 'chosen')
  for (const change of [{ billingRef: 'other' }, { account: 'other' }, { billing: 'credits' }] as const) {
    const other = { ...paid, ...change }
    assert.equal(chooseProvider({ ...request, paidRoutes: [other] }).status, 'hold')
    const effect = classifyRoute({ ...scope, current: { ...scope.current, route: other }, events: [] })
    assert.ok(effect.blocked)
    assert.ok('operation' in effect && effect.operation === job.operation)
  }
})

test('bounded histories agree with the last relevant account, login and window evidence', () => {
  const timeout = { kind: 'timeout', attempt: query.attempt } as const
  const failed = { kind: 'meter failed', ...account } as const
  const alphabet = [
    timeout, failed, { kind: 'direct success', ...account }, rejected, verified, { ...verified, login: 'q2' },
    limit, { ...limit, window: 'weekly' }, { ...limit, kind: 'reset' },
    { ...rejected, account: 'R' }, { ...limit, account: 'R' },
  ] as const
  let count = 0
  function visit(history: Event[]) {
    count++
    for (const scope of [query, q2, r]) {
      const { route, login } = scope.preview
      const events: Event[] = [{ kind: 'reading', ...account, freshness: 'fresh' }, ...history]
      const health = classifyRoute({ ...scope, events })
      const relevant = history.filter(e => 'account' in e && e.account === route.account)
      const auth = relevant.findLast(e => e.kind === 'rejected' || e.kind === 'verified' && e.login === login)
      const windows = scope.windows.filter(w => relevant.findLast(e => 'window' in e && e.window === w)?.kind === 'limited')
      const unknown = history.includes(timeout)
      assert.equal(health.reason, unknown ? 'launch unknown' : auth?.kind === 'rejected' ? 'authentication' :
        windows.length ? 'rate limit' : 'clear')
      assert.equal(health.attempt, unknown ? 'unknown' : 'unaffected')
      assert.deepEqual(health.limited, windows)
      assert.equal(health.meter, scope === r ? 'unknown' : history.includes(failed) ? 'stale' : 'fresh')
    }
    if (history.length < 4) for (const next of alphabet) visit([...history, next])
  }
  visit([])
  assert.equal(count, 16105)
})
