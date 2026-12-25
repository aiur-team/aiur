import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectOwners } from './ownership.ts'

const legacy = { path: 'src/old.ts', matches: [] }
const alpha = { owner: 'Alpha', specificity: 8 }
const beta = { owner: 'Beta', specificity: 8 }
const shared = {
  path: 'src/new.ts',
  matches: [beta, { owner: 'Fallback', specificity: 4 }, alpha, beta],
}
const conflict = { path: shared.path, kind: 'ambiguous', owners: ['Alpha', 'Beta'] }

test('only new violations block, with all equally specific original owners', () => {
  assert.deepEqual(inspectOwners({ base: [legacy], head: [shared, legacy] }), {
    baseline: [{ path: legacy.path, kind: 'unowned', owners: [] }],
    violations: [conflict],
    blocked: true,
  })
})

test('an unowned path becoming ambiguous is new even at the same problem count', () => {
  const base = [{ path: shared.path, matches: [] }]
  assert.deepEqual(inspectOwners({ base, head: [shared] }), {
    baseline: [], violations: [conflict], blocked: true,
  })
  const changed = { ...shared, matches: [alpha, { ...beta, owner: 'Gamma' }] }
  assert.deepEqual(inspectOwners({ base: [shared], head: [changed] }).violations,
    [{ ...conflict, owners: ['Alpha', 'Gamma'] }])
})

test('path and match ordering do not affect baseline debt or block a change', () => {
  const base = [legacy, shared]
  const head = [{ ...shared, matches: [alpha, beta] }, legacy]
  const report = inspectOwners({ base, head })
  assert.deepEqual(report, inspectOwners({ base: head, head: base }))
  assert.deepEqual(report.baseline, [conflict, { path: legacy.path, kind: 'unowned', owners: [] }])
  assert.equal(report.blocked, false)
  assert.deepEqual(report.violations, [])
})

test('a stronger owner resolves a tie and a missing baseline is not an empty tree', () => {
  const fixed = { ...shared, matches: [...shared.matches, { ...alpha, specificity: 9 }] }
  assert.deepEqual(inspectOwners({ base: [legacy, shared], head: [fixed] }),
    { baseline: [], violations: [], blocked: false })
  assert.throws(() => inspectOwners({ base: null, head: [shared] }), /missingBase/)
  assert.throws(() => inspectOwners({ base: [], head: [legacy, legacy] }), /duplicate/)
})
