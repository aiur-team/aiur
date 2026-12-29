import { test } from 'node:test'
import assert from 'node:assert/strict'
import { comparePort, readPortInputs } from './port-checks.mjs'

const inputs = readPortInputs()

test('keep V0 outcomes, ticket progress and later evidence distinct', () => {
  const { scenarios, totals } = comparePort(inputs)
  assert.deepEqual(totals, [28,160,3,7,2])
  const fixed = scenarios.filter(x => x.later)
  assert.equal(fixed.length, 10)
  assert.equal(fixed.filter(x => x.later.prs.includes(9933)).length, 2)
  const pickup = scenarios.find(x => x.id === 'INT-06')
  assert.equal(pickup.n, 9092)
  assert.equal(pickup.result, 'Different')
  assert.deepEqual(pickup.later.prs, [9933, 10086])
  assert.match(pickup.later.limit, /fixtures/)
  const changed = inputs.tickets.map(t => ({ ...t, state: 'done', percent: 100 }))
  assert.deepEqual(comparePort({ ...inputs, tickets: changed }).scenarios, scenarios)
})

test('reject missing evidence, duplicate rows and an unrelated PR', () => {
  assert.throws(() => comparePort({ ...inputs, tickets: inputs.tickets.filter(t => t.n !== 9092) }), /V1 owner/)
  assert.throws(() => comparePort({ ...inputs, reports: [...inputs.reports, inputs.reports[0]] }), /V1 owner/)
  const followup = inputs.followup.replace('aiur-team/aiur/pull/10067)', 'other/example/pull/10067)')
  assert.throws(() => comparePort({ ...inputs, followup }), /public PR/)
})
