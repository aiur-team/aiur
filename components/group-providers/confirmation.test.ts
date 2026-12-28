import assert from 'node:assert/strict'
import test from 'node:test'
import { confirmRoute, type FundedChoice, type RouteReport } from './health.ts'

const route = {
  id: 'primary', provider: 'vendor', account: 'A', host: 'desk', transport: 'cli',
  model: 'writer-3', family: 'writer', billing: 'subscription', billingRef: 'included',
} as const
const funded: FundedChoice = {
  attempt: 'first', limitRef: 'allowance-1', operation: 'run', effort: 'high', windows: ['week'],
  preview: { route, login: 'work', generation: '2' },
}
const report: RouteReport = {
  attempt: 'first', limitRef: 'allowance-1', effort: 'high', fresh: true, held: true, events: [],
  current: { ...funded.preview, granted: true, signedIn: true, operations: ['run'] },
}

test('only the funded route, login revision, allowance and requested effort confirm this attempt', () => {
  assert.equal(confirmRoute(funded, report), true)
  for (const change of [
    { account: 'B' }, { provider: 'other' }, { id: 'secondary' }, { host: 'other' }, { model: 'writer-4' },
    { billingRef: 'different' }, { transport: 'cloud' }, { billing: 'credits' as const }, { family: null },
  ]) {
    const current = { ...report.current, route: { ...route, ...change } }
    assert.equal(confirmRoute(funded, { ...report, current }), false)
  }
  for (const change of [{ generation: '3' }, { login: 'new' }, { granted: false }, { signedIn: false }, { operations: [] }]) {
    assert.equal(confirmRoute(funded, { ...report, current: { ...report.current, ...change } }), false)
  }
})

test('no confirmation from stale observations, another attempt or an unsettled launch', () => {
  for (const change of [
    { attempt: 'late' }, { limitRef: 'other' }, { fresh: false }, { held: false }, { effort: 'medium' }, { effort: 'max' },
    { effort: null }, { effort: undefined }, { events: [{ kind: 'timeout' as const, attempt: 'first' }] },
    { events: [{ kind: 'limited' as const, provider: 'vendor', account: 'A', window: 'week' }] },
  ]) assert.equal(confirmRoute(funded, { ...report, ...change }), false)
  assert.equal(confirmRoute(funded, undefined), false)
  for (const field of Object.keys(report)) {
    const missing = { ...report }
    Reflect.deleteProperty(missing, field)
    assert.equal(confirmRoute(funded, missing), false, field)
  }
  for (const field of Object.keys(funded)) {
    const missing = { ...funded }
    Reflect.deleteProperty(missing, field)
    assert.equal(confirmRoute(missing, report), false, field)
  }
  const empty = { limitRef: '  ' }
  assert.equal(confirmRoute({ ...funded, ...empty }, { ...report, ...empty }), false)
  assert.equal(confirmRoute({ ...funded, effort: 'unpriced' as never }, { ...report, effort: 'unpriced' }), false)
})
