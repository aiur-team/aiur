import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseProvider } from './choose.ts'

const a = {
  route: {
    id: 'a', host: 'local', provider: 'codex', transport: 'app', model: 'M', family: 'gpt',
    account: 'A', billing: 'subscription', billingRef: 'A-plan',
  },
  granted: true, funding: 'funded', operations: ['run'], efforts: ['medium'],
} as const
const b = {
  ...a,
  route: { ...a.route, id: 'b', account: 'B', billingRef: 'B-plan' },
  efforts: ['medium', 'high'],
} as const
const job = { host: 'local', operation: 'run', minimum: 'high', candidates: [a, b] } as const

test('the launcher gets B at high or waits for pinned A, even on retry', () => {
  const result = chooseProvider(job)
  assert.equal(result.status, 'chosen')
  assert.deepEqual(result.route, b.route)
  assert.equal(result.effort, 'high')
  assert.deepEqual(result.excluded, [{ id: 'a', reason: 'effort' }])

  for (const candidates of [[a, b], [b, a]]) {
    const retry = chooseProvider({ ...job, candidates, pin: { account: 'A', model: 'M' } })
    assert.equal(retry.status, 'hold')
    assert.deepEqual(retry.excluded.toSorted((x, y) => x.id.localeCompare(y.id)), [
      { id: 'a', reason: 'effort' }, { id: 'b', reason: 'pin' },
    ])
  }
})

type Request = Parameters<typeof chooseProvider>[0]
type Candidate = Request['candidates'][number]
const review = { ...job, minimum: 'medium' } as const

function chosen(request: Request) {
  const result = chooseProvider(request)
  assert.equal(result.status, 'chosen', JSON.stringify(result))
  return result
}

function held(request: Request) {
  const result = chooseProvider(request)
  assert.equal(result.status, 'hold', JSON.stringify(result))
  return result
}

test('a suggestion from the lead cannot raise effort, lower the minimum or switch the payer', () => {
  const advice = { ...review, suggestedEffort: 'high', pin: { id: 'a' } } as const
  const preview = chosen(advice)
  assert.deepEqual([preview.route, preview.effort], [a.route, 'medium'])
  held({ ...advice, minimum: 'high' })
  const alternative = { ...a, route: { ...a.route, id: 'api', billing: 'api', billingRef: 'corp' } } as const
  const paid = { ...review, candidates: [alternative], paidRoutes: [alternative.route] } as const
  assert.deepEqual(chosen(paid).route, alternative.route)
  for (const billing of ['api', 'credits'] as const) {
    const metered = { ...alternative, route: { ...alternative.route, billing } }
    assert.deepEqual(held({ ...review, candidates: [metered] }).excluded, [{ id: 'api', reason: 'payer' }])
  }
  held({ ...paid, pin: { id: 'a' }, candidates: [{ ...a, funding: 'exhausted' }, alternative] })
  held({ ...paid, pin: preview.route })
})

test('reusing a paid route ID cannot transfer approval to a new binding', () => {
  const original = { ...a.route, billing: 'credits' } as const
  const paid = { ...a, route: original }
  held({ ...review, candidates: [paid], paidRoutes: [original.id] as unknown as Request['paidRoutes'] })
  const approved = { ...review, paidRoutes: [{ ...original }] }
  assert.deepEqual(chosen({ ...approved, candidates: [paid] }).route, original)
  for (const change of [
    { account: 'other' }, { billingRef: 'other' }, { billing: 'api' }, { provider: 'broker' }, { model: 'N' },
  ] as const) {
    const other = { ...paid, route: { ...original, ...change } }
    held({ ...approved, candidates: [other] })
    held({ ...approved, candidates: [other, paid] })
    assert.deepEqual(chosen({ ...approved, candidates: [paid, other] }).route, original)
  }
})

const alternative = { ...b.route, billing: 'api', billingRef: 'B-invoice' } as const

test('an exhausted subscription retry waits even when a paid alternative is approved', () => {
  const paid = { ...b, route: alternative }
  const initial = { ...review, candidates: [a, paid], paidRoutes: [alternative] }
  const retry = chosen(initial)
  assert.deepEqual(retry.route, a.route)
  const current: Request = { ...initial, candidates: [{ ...a, funding: 'exhausted' }, paid] }
  assert.deepEqual(chosen(current).route, alternative)
  assert.deepEqual(held({ ...current, retry }).excluded, [
    { id: a.route.id, reason: 'exhausted' }, { id: alternative.id, reason: 'retry' },
  ])
})

for (const [reason, change] of [['exhausted', 'funding runs out'], ['payer', 'approval is withdrawn']] as const) {
  test('a paid retry waits when its ' + change + ' even if another route is approved', () => {
    const original = { ...a.route, billing: 'api', billingRef: 'A-invoice' } as const
    const first = { ...a, route: original }
    const retry = chosen({ ...review, candidates: [first], paidRoutes: [original] })
    const current: Request = {
      ...review,
      candidates: [reason === 'exhausted' ? { ...first, funding: 'exhausted' } : first, { ...b, route: alternative }],
      paidRoutes: reason === 'payer' ? [alternative] : [original, alternative],
    }
    assert.deepEqual(chosen(current).route, alternative)
    assert.deepEqual(held({ ...current, retry }).excluded, [
      { id: original.id, reason }, { id: alternative.id, reason: 'retry' },
    ])
  })
}

test('an empty pin does not silently remove the intended constraint', () => {
  held({ ...review, pin: {} })
})

test('an admitted retry cannot silently change a login, host, payer, transport or effort', () => {
  const retry = chosen(job)
  for (const change of [
    { id: 'new' }, { host: 'cloud' }, { provider: 'broker' }, { transport: 'cli' }, { model: 'N' },
    { family: 'alias' }, { account: 'A' }, { billing: 'credits' }, { billingRef: 'other' },
  ] as const) {
    const route = { ...b.route, ...change }
    held({ ...job, host: route.host, retry, candidates: [{ ...b, route }], paidRoutes: [route] })
  }
  held({ ...review, retry })
  held({ ...job, retry, pin: { id: 'a' } })
  assert.deepEqual(chosen({ ...job, retry, candidates: [b, a] }).route, b.route)
  held({ ...job, retry, candidates: [{ ...b, granted: false }, { ...a, efforts: ['high'] }] })
})

test('registration coalesces repeats, rejects a rebound ID and cannot assemble a pin from two routes', () => {
  const n = { ...a, route: { ...a.route, model: 'N' } }
  const repeat = { ...n, route: { ...n.route } }
  const rebound = { ...n, route: { ...n.route, billingRef: 'other' } }
  const registered = { ...review, candidates: [n, repeat, rebound, b] }
  assert.deepEqual(chosen(registered).route, n.route)
  assert.deepEqual(held({ ...registered, pin: { account: 'A', model: 'M' } }).excluded, [
    { id: 'a', reason: 'conflict' }, { id: 'a', reason: 'pin' }, { id: 'b', reason: 'pin' },
  ])
  held({ ...review, candidates: [{ ...a, granted: false }, a] })
})

test('one reason for every rejected route, including a later candidate after a valid one', () => {
  const blocked: [Partial<Candidate>, string][] = [
    [{ granted: false }, 'grant'], [{ funding: 'unknown' }, 'unknown'], [{ funding: 'exhausted' }, 'exhausted'],
    [{ blocked: 'unavailable' }, 'unavailable'], [{ operations: ['chat'] }, 'operation'], [{ efforts: ['high'] }, 'effort'],
    [{ route: { ...a.route, host: 'cloud' } }, 'host'], [{ route: { ...a.route, provider: '' } }, 'invalid'],
  ]
  for (const [change, reason] of blocked) {
    const result = chosen({ ...review, candidates: [b, { ...a, ...change }] })
    assert.deepEqual(result.route, b.route)
    assert.deepEqual(result.excluded, [{ id: 'a', reason }])
  }
})

test('a fresh reviewer needs a known different family even through aliases and alternate logins', () => {
  const claude = { ...b, route: { ...b.route, id: 'c', provider: 'claude', family: 'claude', model: 'C' } }
  const alias = { ...b, route: { ...b.route, provider: 'broker', model: 'writer-alias' } }
  const request = { ...review, writerFamily: 'gpt', candidates: [a, alias, claude] }
  assert.deepEqual(chosen(request).route, claude.route)
  assert.deepEqual(chosen(request).excluded, [{ id: 'a', reason: 'family' }, { id: 'b', reason: 'family' }])
  held({ ...request, writerFamily: null })
  held({ ...request, candidates: [a, alias, { ...claude, route: { ...claude.route, family: null } }] })
  held({ ...request, pin: { model: 'C' }, candidates: [a, alias, { ...claude, granted: false }] })
})

test('a saved priority narrows routes, including an empty list, and cannot name unresolved or duplicate IDs', () => {
  assert.equal(chosen(review).route.id, 'a')
  assert.equal(chosen({ ...review, candidates: [b, a] }).route.id, 'b')
  assert.equal(chosen({ ...review, routePriority: ['b', 'a'] }).route.id, 'b')
  assert.deepEqual(chosen({ ...review, routePriority: ['b'] }).excluded, [{ id: 'a', reason: 'not listed' }])
  assert.equal(held({ ...review, routePriority: [] }).excluded.length, 2)
  for (const routePriority of [['a', 'a'], ['b', 'missing']]) {
    assert.equal(held({ ...review, routePriority }).reason, 'priority')
  }
})

test('Smart prefers only interchangeable subscriptions with fresh surplus and keeps saved ties', () => {
  const later = { ...a, surplus: { fresh: true, resetInMs: 30 } }
  const sooner = { ...b, surplus: { fresh: true, resetInMs: 10 } }
  const request = { ...review, allocation: 'smart', candidates: [later, sooner] } as const
  assert.equal(chosen({ ...request, allocation: 'ordered' }).route.id, 'a')
  assert.equal(chosen({ ...request, allocation: 'ordered' }).reason, 'ordered')
  assert.equal(chosen(request).route.id, 'b')
  assert.equal(chosen(request).reason, 'expiring')
  assert.equal(chosen(request).effort, 'medium')
  assert.equal(chosen({ ...request, pin: { account: 'A' } }).route.id, 'a')
  for (const surplus of [{ fresh: false, resetInMs: 1 }, { fresh: true, resetInMs: NaN }, later.surplus]) {
    assert.equal(chosen({ ...request, candidates: [later, { ...b, surplus }] }).route.id, 'a')
  }
  assert.equal(chosen({ ...request, candidates: [later, { ...b, surplus: later.surplus }], routePriority: ['b', 'a'] }).route.id, 'b')
  const paid = { ...sooner, route: { ...b.route, billing: 'api' } } as const
  assert.equal(chosen({ ...request, candidates: [later, paid], paidRoutes: [paid.route] }).route.id, 'a')
})

test('twelve jobs with exhausted session and weekly windows need a new funding observation', () => {
  const hourMs = 3_600_000
  const unavailable = [
    { ...a, funding: 'exhausted', surplus: { fresh: true, resetInMs: 5 * hourMs } },
    { ...b, funding: 'exhausted', surplus: { fresh: true, resetInMs: 168 * hourMs } },
  ] as const
  for (let task = 0; task < 12; task++) {
    for (const elapsed of [0, 200 * hourMs]) {
      const candidates = unavailable.map(item => ({ ...item, surplus: { fresh: true, resetInMs: item.surplus.resetInMs - elapsed } }))
      assert.deepEqual(held({ ...review, candidates, allocation: 'smart' }).excluded, [
        { id: 'a', reason: 'exhausted' }, { id: 'b', reason: 'exhausted' },
      ])
    }
    assert.equal(chosen({ ...review, candidates: [unavailable[0], b] }).route.id, 'b')
  }
})

const fable = { provider: 'claude', alias: 'claude-fable', id: 'claude-fable-5', channel: 'stable' } as const
const opus = { provider: 'claude', alias: 'claude-opus', id: 'claude-opus-4-8', channel: 'stable' } as const
const preview = { ...opus, id: 'claude-opus-next', channel: 'preview' } as const
function claude(model: string, account: string): Candidate {
  return { ...b, route: { ...b.route, provider: 'claude', family: 'claude', transport: 'repl', model, account,
    id: model + '-' + account, billingRef: account + '-plan' } }
}

const gateway = { revision: 'g1', levels: { 5: { model: 'claude-fable:latest', effort: 'medium' } } } as const
const repository = { revision: 'r1', levels: { 5: { model: 'claude-fable', effort: 'high' } } } as const
const ticket = { revision: 't1', authorized: ['complexity', 'effort', 'model'], tags: ['complexity:5', 'model:claude-opus'] } as const
const catalog = { revision: 'c1', fresh: true, releases: [preview, opus, fable] } as const
const policy = { gateway, repository, ticket, catalog, decisionRef: 'scope-1' }
const candidates = [claude(preview.id, 'X'), claude(fable.id, 'A'), claude(opus.id, 'A'), claude(opus.id, 'B')]
const layered = { ...review, candidates, policy }

test('gateway and repository values compose per field and skip the table when there is no complexity tag', () => {
  const byLevel = { ...policy, ticket: { ...ticket, tags: ['complexity:5'] } }
  const modelOnly = { ...repository, levels: { 5: { model: 'claude-fable' } } }
  const inherited = chosen({ ...layered, policy: { ...byLevel, repository: modelOnly } })
  assert.deepEqual([inherited.route.model, inherited.effort], [fable.id, 'medium'])
  const changed = chosen({ ...layered, policy: byLevel })
  assert.deepEqual([changed.route.model, changed.effort], [fable.id, 'high'])
  for (const tags of [[], ['level:5'], ['complexity:2'], ['model:claude-opus']]) {
    held({ ...layered, policy: { ...policy, ticket: { ...ticket, tags } } })
  }
  const direct = chosen({ ...layered, policy: { ...policy, ticket: { ...ticket, tags: ['model:claude-opus', 'effort:medium'] } } })
  assert.deepEqual([direct.route.model, direct.effort], [opus.id, 'medium'])
})

test('a model-only ticket tag retains high, binds the current stable release, then applies account order', () => {
  const picked = chosen({ ...layered, routePriority: candidates.map(c => c.route.id).reverse() })
  assert.deepEqual([picked.route, picked.effort], [candidates[3].route, 'high'])
  assert.deepEqual(picked.intent, {
    requested: 'claude-opus', model: opus.id, provider: 'claude', effort: 'high', decisionRef: 'scope-1', catalogRevision: 'c1',
    sources: [
      { source: 'gateway', revision: 'g1', model: 'claude-fable:latest', effort: 'medium' },
      { source: 'repository', revision: 'r1', model: 'claude-fable', effort: 'high' },
      { source: 'ticket', revision: 't1', model: 'claude-opus', complexity: '5' },
    ],
  })
  held({ ...layered, pin: { model: fable.id } })
  held({ ...layered, candidates: [candidates[1], candidates[0]] })
  held({ ...layered, candidates: [{ ...candidates[2], route: { ...candidates[2].route, provider: 'broker' } }] })
})

test('an authorized effort override keeps the model and cannot cross a floor, ceiling, field or expiry', () => {
  const override = { revision: 'o1', current: true, authorized: ['effort'], effort: 'medium' } as const
  const changed = { ...layered, policy: { ...policy, override } }
  const result = chosen(changed)
  assert.deepEqual([result.route.model, result.effort], [opus.id, 'medium'])
  held({ ...changed, minimum: 'high' })
  held({ ...layered, ceiling: 'medium' })
  for (const bad of [{ ...override, current: false }, { ...override, model: fable.id }, { ...override, authorized: [] }]) {
    held({ ...layered, policy: { ...policy, override: bad } })
  }
  held({ ...layered, policy: { ...policy, ticket: { ...ticket, authorized: ['complexity'] } } })
})

test('tag order is immaterial and ambiguity cannot authorize fallback', () => {
  for (const tags of [
    ['complexity:0'], ['complexity:6'], ['complexity:2'], ['effort:???'], ['model:'], ['model:latest'],
    ['model:claude-fable'], ['effort:high', 'effort:medium'], ['complexity:5:foo'], ['model:missing'],
  ]) {
    for (const combined of [[...tags, ...ticket.tags], [...ticket.tags, ...tags]]) {
      held({ ...layered, policy: { ...policy, ticket: { ...ticket, tags: combined } } })
    }
  }
  const tags = [...ticket.tags, 'level:2', 'bug', 'model:claude-opus', 'complexity:5']
  assert.equal(chosen({ ...layered, policy: { ...policy, ticket: { ...ticket, tags } } }).route.model, opus.id)
})

test('a stale, ambiguous or missing latest holds, an exact supported release survives a catalog change', () => {
  const newer = { ...opus, id: 'new-stable' }
  const advanced = { revision: 'c2', fresh: true, releases: [newer, { ...opus, channel: 'supported' }] } as const
  for (const bad of [
    { ...catalog, fresh: false }, { ...catalog, releases: [preview] }, { ...catalog, releases: [opus, newer] },
  ]) held({ ...layered, policy: { ...policy, catalog: bad } })
  const exact = { ...policy, catalog: advanced, ticket: { ...ticket, tags: ['complexity:5', 'model:' + opus.id] } }
  const original = chosen({ ...layered, policy: exact })
  assert.equal(original.route.model, opus.id)
  const alternative = claude(newer.id, 'A')
  held({ ...layered, policy: exact, candidates: [alternative, { ...candidates[2], granted: false }] })
  held({ ...layered, policy: { ...exact, catalog: { ...advanced, releases: [newer, { ...opus, channel: 'retired' }] } } })
  held({ ...layered, policy: { ...policy, catalog: advanced }, retry: original, candidates: [...candidates, alternative] })
})

test('an inherited grant or a malformed capability list cannot authorize a provider', () => {
  const inherited = Object.assign(Object.create({ granted: true }), {
    route: a.route, funding: 'funded', operations: ['run'], efforts: ['medium'],
  })
  const malformed = [
    inherited, { ...a, granted: 'yes' }, { ...a, funding: 'pending' }, { ...a, blocked: '' },
    { ...a, efforts: 'medium' }, { ...a, operations: 'dry-run' }, { ...a, operations: undefined },
    { ...a, route: { ...a.route, family: '' } }, { ...a, route: { ...a.route, model: 'fleet:latest' } },
  ]
  for (const candidate of malformed) held({ ...review, candidates: [candidate] })
  for (const id of ['__proto__', 'constructor']) {
    const unusual = { ...a, route: { ...a.route, id } }
    assert.equal(chosen({ ...review, candidates: [unusual], routePriority: [id] }).route.id, id)
    held({ ...review, candidates: [{ ...unusual, granted: false }] })
  }
  for (const pin of [{ account: '' }, { model: 'latest' }, Object.create({ model: 'N' }), { typo: 'A' }]) {
    held({ ...review, pin })
  }
  held({ ...review, minimum: 'huge' as Request['minimum'] })
  const billed = { ...a, route: { ...a.route, billing: 'api' } } as const
  held({ ...review, candidates: [billed], paidRoutes: 'abc' as unknown as Request['paidRoutes'] })
})

test('neither order of contradictory current reports for the same route grants admission', () => {
  for (const other of [{ ...a, granted: false }, { ...a, funding: 'unknown' }, { ...a, efforts: [] }] as const) {
    for (const candidates of [[a, other], [other, a]]) held({ ...review, candidates })
  }
})

test('a name shared by a family alias and an exact release cannot bypass a stale latest lookup', () => {
  const sameName = { ...opus, id: 'claude-opus', alias: 'different' }
  const collision = { ...catalog, fresh: false, releases: [opus, sameName] }
  held({ ...layered, policy: { ...policy, catalog: collision }, candidates: [claude('claude-opus', 'A')] })
})

test('bounded selection matches the caller table across grants, pins, input order, priority and surplus', () => {
  // Expected survivors before grant and priority restrictions, written from the two account fixtures.
  const plans = [
    { minimum: 'medium', pin: undefined, allowed: 'ab' },
    { minimum: 'high', pin: undefined, allowed: 'b' },
    { minimum: 'medium', pin: { account: 'A', model: 'M' }, allowed: 'a' },
    { minimum: 'high', pin: { account: 'A', model: 'M' }, allowed: '' },
    { minimum: 'high', pin: { id: 'b' }, allowed: 'b' },
    { minimum: 'medium', pin: { billingRef: 'B-plan' }, allowed: 'b' },
    { minimum: 'medium', pin: { account: 'B', billingRef: 'A-plan' }, allowed: '' },
    { minimum: 'medium', pin: { host: 'remote' }, allowed: '' },
  ] as const
  const conditions = [{}, { granted: false }, { funding: 'unknown' }, { funding: 'exhausted' }] as const
  const orders = [undefined, [], ['b'], ['a', 'b'], ['b', 'a']] as const
  const forecasts = [
    { allocation: 'ordered', fresh: true, preferred: '' },
    { allocation: 'smart', fresh: false, preferred: 'a' },
    { allocation: 'smart', fresh: true, preferred: 'b' },
  ] as const
  let cases = 0
  for (const { minimum, pin, allowed } of plans) {
    for (const left of conditions) for (const right of conditions) {
      const unavailable = new Set<string>()
      if (left !== conditions[0]) unavailable.add('a')
      if (right !== conditions[0]) unavailable.add('b')
      for (const routePriority of orders) for (const { allocation, fresh, preferred } of forecasts) {
        const first = { ...a, ...left, surplus: { fresh: true, resetInMs: 10 } }
        const second = { ...b, ...right, surplus: { fresh, resetInMs: 5 } }
        for (const [candidates, order] of [[[first, second], 'ab'], [[second, first], 'ba']] as const) {
          const input = { ...job, candidates, minimum, pin, allocation, routePriority }
          const result = chooseProvider(input)
          const ranking = routePriority ?? [...order]
          const survivors = ranking.filter(id => allowed.includes(id) && !unavailable.has(id))
          const wanted = survivors.includes(preferred) ? preferred : survivors[0]
          assert.equal(result.status === 'chosen' ? result.route.id : undefined, wanted, JSON.stringify(input))
          if (result.status === 'chosen') {
            assert.deepEqual(result.route, wanted === 'a' ? a.route : b.route)
            assert.equal(result.effort, minimum)
          }
          assert.deepEqual(result.excluded.map(row => row.id), [...order].filter(id => !survivors.includes(id)))
          cases++
        }
      }
    }
  }
  assert.equal(cases, 3840)
})

test('malformed policy snapshots cannot suppress a pin or manufacture permission', () => {
  const inherited = Object.assign(Object.create({ authorized: ['model', 'complexity'] }), {
    revision: 't2', tags: ticket.tags,
  })
  for (const snapshot of [
    null, { ...policy, gateway: undefined }, { ...policy, catalog: null }, { ...policy, ticket: inherited },
    { ...policy, ticket: { ...ticket, tags: [42] } }, { ...policy, ticket: { ...ticket, tags: 'model:forbidden' } },
    { ...policy, gateway: { ...gateway, levels: null } }, { ...policy, catalog: { ...catalog, releases: [null] } },
  ]) {
    held({ ...layered, policy: snapshot as Request['policy'] })
  }
})

test('an agent may change only the model it was delegated and other advice is inert', () => {
  const override = { revision: 'o2', current: true, authorized: ['model'], model: 'claude-fable:latest' } as const
  const input = { ...layered, policy: { ...policy, override }, suggestedEffort: 'low' }
  const result = chosen(input)
  assert.deepEqual([result.route.model, result.effort], [fable.id, 'high'])
  held({ ...input, pin: { model: opus.id } })
  held({ ...input, policy: { ...policy, override: { ...override, effort: 'medium' } } })
  const malformed = { ...ticket, tags: ['complexity:5', 'model:latest'] }
  held({ ...input, policy: { ...policy, ticket: malformed, override } })
})
