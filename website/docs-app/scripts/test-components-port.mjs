import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { comparePort } from './port-checks.mjs'

const read = path => readFileSync(new URL('../../../'+path, import.meta.url), 'utf8')
const root = 'docs/research/2026-12-27-v0-outcomes/'
const history = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/history/'
const inputs = {
  revision: JSON.parse(read('website/v1-source.json')).revision,
  tickets: JSON.parse(read('website/public/build/snapshot.json')).plan.tickets,
  reports: ['lifecycle', 'operations', 'landing', 'integration'].map(file => read(root+'cases/'+file+'.md')),
  owners: ['lifecycle', 'stability', 'budget', 'operator', 'landing', 'ogm', 'integration', 'structure']
    .flatMap(file => JSON.parse(read(history+file+'.json'))),
  followup: read(root+'follow-up.md'),
}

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
