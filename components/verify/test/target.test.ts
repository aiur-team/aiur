import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { health, type Snapshot } from '../../main-branch-health/src/health.ts'
import { inspect, type Plan } from '../src/evidence.ts'
import { checkTable } from '../src/table.ts'

const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
const job = { kind: 'check', context: 'build', producer: 'ci' } as const
const push = { workflow: 'ci-1', event: 'push', ref: 'refs/heads/main' }
const first = { ...job, sha: 'H', trigger: push, attempt: 'target', order: 1 }
const passed = { ...first, result: 'success' }
const failed = { ...first, result: 'failure' }
const retry = { ...first, attempt: 'retry', order: 2 }

const histories = [
  ['missing', [], 'missing'],
  ['queued', [{ ...first, result: 'queued' }], 'pending'],
  ['failure', [failed], 'fail'],
  ['success', [passed], 'pass'],
  ['failure then success', [{ ...retry, result: 'success' }, failed], 'pass'],
  ['success then failure', [passed, { ...retry, result: 'failure' }], 'fail'],
  ['unordered', [failed, { ...passed, attempt: 'retry', order: undefined }], 'unknown'],
] as const

const siblings = [
  ['merge_group', { ...push, event: 'merge_group' }],
  ['pull_request', { ...push, event: 'pull_request' }],
  ['other workflow', { ...push, workflow: 'ci-2' }],
  ['tag', { ...push, ref: 'refs/tags/main' }],
  ['unknown trigger', undefined],
] as const

const rows = siblings.flatMap(([name, trigger]) => histories.flatMap(([history, runs, verdict]) =>
  [true, false].map(complete => ({
    label: `${name} / ${history} / ${complete ? 'complete' : 'incomplete'}`,
    input: {
      repo: 'example/project', branch: 'main', tip: 'H', policyRev: 'p1', observedAtMs: 123, complete,
      required: [{ ...job, trigger: push }],
      observations: [...runs, { ...job, sha: 'H', attempt: 'other', order: 3, result: 'success', trigger }],
    },
    expected: complete && trigger ? verdict : 'unknown',
  }))))

test('Branch Health → Verify: a queue success cannot stand in for a required push', t => {
  assert.ok(t.filePath)
  const plan: Plan = {
    project: 'aiur', subject: 'Branch Health', operation: 'health', environment: 'fixture',
    digest: sha(resolve(dirname(t.filePath), '../../main-branch-health/src/health.ts')),
    harness: sha(t.filePath), method: 'typescript', checker: process.version, producer: 'local-comparison',
    rule: 'Only the newest verified push to the required workflow and branch can pass.',
    assumptions: 'One required job. All attempts share a commit, app and job name. One other run is green.',
    bounds: 'Seven target histories × five other triggers × complete or incomplete listing.', cases: 70,
    outside: 'Provider reads, concurrent branch changes, other job sets and merge decisions.',
  }
  const ignoreTrigger = (input: Snapshot) => health({ ...input, required: [job] }).verdict
  const table = {
    plan, rows, positive: 'merge_group / success / complete',
    trace: { observationId: 'real', attempt: 'local', evidence: 'target-table' },
    control: { label: 'merge_group / missing / complete', wrong: 'pass', run: ignoreTrigger },
  }
  const actual = inspect(plan, [checkTable(table, input => health(input).verdict)])
  assert.equal(actual.status, 'passed', JSON.stringify(actual.failure ?? actual.reason))
  assert.equal(actual.kind, 'bounded')
  assert.equal(actual.checked, 70)

  const variant = { ...table, plan: { ...plan, operation: 'ignoreTrigger' },
    trace: { observationId: 'ignore-trigger', attempt: 'control', evidence: 'target-fault' } }
  const fault = inspect(variant.plan, [checkTable(variant, ignoreTrigger)])
  assert.equal(fault.status, 'failed')
  assert.equal(fault.checked, 1)
  assert.deepEqual(fault.failure, {
    input: 'merge_group / missing / complete', expected: 'missing', actual: 'pass',
  })
})
