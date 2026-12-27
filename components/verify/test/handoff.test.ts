import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { previewSetup, type Inventory } from '../../project-setup/src/preview.ts'
import { assess } from '../../group-testing/src/assess.ts'
import { caseFor, inspect, type Plan } from '../src/evidence.ts'
import { checkTable } from '../src/table.ts'

// Bind the exact function bytes and the independent decision table in this fixture.
// This is a local comparison, with no authority to publish or apply the preview.
const sha = (url: URL) => createHash('sha256').update(readFileSync(url)).digest('hex')
const plan: Plan = {
  project: 'aiur', subject: 'Setup', operation: 'previewSetup', environment: 'fixture',
  digest: sha(new URL('../../project-setup/src/preview.ts', import.meta.url)),
  harness: sha(new URL(import.meta.url)), rule: 'Only prepare settings for a tool that can be installed',
  method: 'typescript', checker: process.version, producer: 'local-comparison',
  assumptions: 'Local project, one missing file, requested version differs from installed version.',
  bounds: 'Two flags, four combinations.', cases: 4,
  outside: 'Version detection, write authorization and the installer.',
}
type Flags = { pinned: boolean, compatible: boolean }
const rows = [
  { label: 'can upgrade', input: { pinned: false, compatible: true }, expected: 'prepare' },
  { label: 'pinned', input: { pinned: true, compatible: true }, expected: 'defer' },
  { label: 'incompatible', input: { pinned: false, compatible: false }, expected: 'defer' },
  { label: 'both', input: { pinned: true, compatible: false }, expected: 'defer' },
]
function evaluate(flags: Flags) {
  const inventory: Inventory = {
    root: '/local', scope: 'project', baseDigest: 'a'.repeat(64), origins: [],
    selected: ['sample'], files: { settings: null }, installed: { tool: { version: '1', ...flags } },
    manifests: [{ id: 'sample', revision: 'v2', edits: [{ path: 'settings', content: 'v2' }],
      native: [{ name: 'tool', version: '2' }], verify: ['check'] }],
  }
  const result = previewSetup(inventory)
  if (typeof result === 'string') return result
  const counts = [result.edits.length, result.nativeSteps.length, result.verify.length, result.deferred.length].join()
  return counts === '1,1,1,0' ? 'prepare' : counts === '0,0,0,1' ? 'defer' : 'mixed'
}

const ignorePin = (flags: Flags) => evaluate({ ...flags, pinned: false })
const table = { plan, rows, positive: 'can upgrade', control: { label: 'pinned', wrong: 'prepare', run: ignorePin },
  trace: { observationId: 'now', attempt: 'job/2', evidence: 'all', order: 2 } }

test('Setup → Verify → Tests: restoring the full table cannot resolve two uploads for an earlier attempt', () => {
  const prior = { ...table, plan: { ...plan, cases: 3, bounds: 'One flag at a time.' }, rows: rows.slice(0, 3),
    trace: { observationId: 'prior', attempt: 'job/1', evidence: 'subset', order: 1 } }
  const old = checkTable(prior, evaluate)
  const rival = checkTable({ ...prior, trace: { ...prior.trace, observationId: 'rival', evidence: 'other' } }, ignorePin)
  const current = checkTable(table, evaluate)
  assert.deepEqual(rival.failure, { input: 'pinned', expected: 'defer', actual: 'prepare' })
  const selected = { view: 'pr' as const, selected: current.row }
  const disputed = inspect(plan, [rival, current, old], selected)
  assert.equal(disputed.status, 'unverified')
  assert.equal(disputed.failure, undefined)
  assert.equal(inspect(plan, [rival, current], selected).status, 'passed')
})

test('Setup → Verify → Tests: a pinned upgrade cannot leave a settings edit behind', () => {
  const current = checkTable(table, evaluate)
  const result = assess({ digest: plan.digest, required: [caseFor(plan)], observations: [current.row] })
  assert.ok(result !== 'invalid_evidence')
  assert.deepEqual(result.passed, [caseFor(plan)])
  assert.equal(inspect(plan, [current]).status, 'passed')
  const fault = checkTable(table, ignorePin)
  assert.deepEqual(inspect(plan, [fault]).failure, { input: 'pinned', expected: 'defer', actual: 'prepare' })
  assert.equal(inspect({ ...plan, digest: 'next' }, [current]).status, 'unverified')
})
