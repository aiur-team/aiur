import assert from 'node:assert/strict'
import test from 'node:test'
import { verify, type Evidence, type Input, type Requirement } from './verify.ts'

const A = 'a'.repeat(40), B = 'b'.repeat(40), digest = 'sha256:' + 'd'.repeat(64)
const tests: Requirement = { id: 'tests', kind: 'test', context: 'unit', producer: 'ci', scope: 'commit' }
const visual: Requirement = { id: 'visual', kind: 'visual', context: '/home desktop', producer: 'capture', scope: 'commit', artifact: true }
const body: Requirement = { id: 'body', kind: 'policy', context: 'description', producer: 'ci', scope: 'pr' }
const input: Input = { repo: 'team/repo', pr: 8, head: B, scopeHash: 's1', policyRev: 'p1', required: [tests], checksComplete: true, evidence: [] }
// Simulated provider records. By default each one satisfies its requirement at B.
const pass = ({ kind, context, producer, scope }: Requirement, more: Partial<Evidence> = {}): Evidence => ({
  repo: 'team/repo', sha: B, kind, context, producer, attempt: 'run1/1', order: 1, result: 'success',
  ...(kind === 'visual' && { digest }), ...(scope === 'pr' && { pr: 8, scopeHash: 's1', policyRev: 'p1' }), ...more })

function report(evidence: Evidence[], more: Partial<Input> = {}) {
  const result = verify({ ...input, ...more, evidence })
  assert.ok(result !== 'invalidEvidence')
  return result
}
// The one verdict for a single requirement. Every requirement appears in exactly one list.
function verdict(need: Requirement, evidence: Evidence[], more: Partial<Input> = {}) {
  const { head, ...lists } = report(evidence, { required: [need], ...more })
  const found = Object.entries(lists).filter(([, ids]) => ids.length)
  assert.deepEqual(found.map(([, ids]) => ids), [[need.id]])
  return found[0][0]
}

test('tests at B satisfy tests, a screenshot at A is stale and a lint pass is not a build', () => {
  const build = { ...tests, id: 'build', context: 'build' }
  assert.deepEqual(report([pass(tests), pass(visual, { sha: A }), pass({ ...tests, context: 'lint' })], { required: [tests, visual, build] }),
    { head: B, satisfied: ['tests'], missing: ['build'], stale: ['visual'], failed: [], unknown: [] })
  // After the push, a fresh capture satisfies only its own requirement.
  assert.equal(verdict(visual, [pass(visual, { sha: A }), pass(visual, { attempt: 'run2/1' })]), 'satisfied')
})

test('two copies of one test result do not supply the missing screenshot', () => {
  const { satisfied, missing } = report([pass(tests), pass(tests)], { required: [tests, visual] })
  assert.deepEqual([satisfied, missing], [['tests'], ['visual']])
})

test('a red build, a green lint check and an absent review stay separate', () => {
  const need = (id: string, kind = 'test') => ({ ...tests, id, kind, context: id })
  const required = [need('build'), need('lint'), need('review', 'review')]
  assert.deepEqual(report([pass(required[0], { result: 'failure' }), pass(required[1])], { required }),
    { head: B, satisfied: ['lint'], missing: ['review'], stale: [], failed: ['build'], unknown: [] })
})

test('PR evidence binds the repository, PR, scope and policy, while a commit check does not', () => {
  assert.equal(verdict(body, [pass(body)]), 'satisfied')
  for (const [more, expected] of [[{ repo: 'team/fork' }, 'missing'], [{ pr: 9 }, 'missing'], [{ sha: A }, 'stale'],
    [{ scopeHash: 's0' }, 'stale'], [{ policyRev: 'p0' }, 'stale'],
    [{ pr: undefined }, 'unknown'], [{ scopeHash: undefined }, 'unknown'], [{ policyRev: undefined }, 'unknown']] as const)
    assert.equal(verdict(body, [pass(body, more)]), expected, JSON.stringify(more))
  // Another PR's later run on this commit does not hide this PR's result.
  assert.equal(verdict(body, [pass(body), pass(body, { attempt: 'run2/1', order: 2, pr: 9, result: 'failure' })]), 'satisfied')
  assert.equal(verdict(tests, [pass(tests, { pr: 9, scopeHash: 's0', policyRev: 'p0' })]), 'satisfied')
  assert.equal(verdict(tests, [pass(tests, { repo: 'team/fork' })]), 'missing')
  // An edited description needs a new body check. The test result still holds.
  const edited = report([pass(tests), pass(body)], { required: [tests, body], scopeHash: 's2' })
  assert.deepEqual([edited.satisfied, edited.stale], [['tests'], ['body']])
})

test('only the newest attempt counts, whatever order the records arrive in', () => {
  const rerun = (more: Partial<Evidence>) => pass(tests, { attempt: 'run1/2', order: 2, ...more })
  for (const [later, expected] of [[{}, 'satisfied'], [{ result: 'failure' }, 'failed'], [{ result: 'cancelled' }, 'unknown'],
    [{ result: 'pending' }, 'unknown'], [{ kind: 'build' }, 'unknown'], [{ order: 1 }, 'unknown'], [{ order: undefined }, 'unknown']] as const) {
    const both = [pass(tests), rerun(later)]
    assert.equal(verdict(tests, both), expected, JSON.stringify(later))
    assert.equal(verdict(tests, both.reverse()), expected, JSON.stringify(later))
  }
  assert.equal(verdict(tests, [pass(tests, { result: 'failure' }), rerun({})]), 'satisfied')
  assert.equal(verdict(tests, [pass(tests, { order: undefined })]), 'satisfied', 'a single attempt needs no order')
  // One attempt may report several kinds. Each satisfies its own requirement.
  assert.equal(verdict(tests, [pass(tests, { kind: 'model', result: 'failure' }), pass(tests)]), 'satisfied')
  // A newer run under an old policy hides the older match.
  assert.equal(verdict(body, [pass(body), pass(body, { attempt: 'run1/2', order: 2, policyRev: 'p0' })]), 'stale')
})

test('a trusted upload job or a changed case cannot stand in for the approved check', () => {
  const proof = { ...tests, checkRef: 'cases+inputs@2' }
  assert.equal(verdict(proof, [pass(proof, { checkRef: 'cases+inputs@2' })]), 'satisfied')
  // The upload job is trusted, but only to upload.
  assert.equal(verdict(proof, [pass(proof, { producer: 'upload', checkRef: 'cases+inputs@2' })]), 'missing')
  assert.equal(verdict(proof, [pass(proof)]), 'unknown')
  // A changed external pin or a copied list without the new nested case.
  assert.equal(verdict(proof, [pass(proof, { checkRef: 'cases+inputs@1' })]), 'stale')
  assert.equal(verdict(proof, [pass(proof, { kind: 'model', checkRef: 'cases+inputs@2' })]), 'missing')
})

test('a screenshot needs its own route and a real digest', () => {
  assert.equal(verdict(visual, [pass(visual, { context: '/login desktop' })]), 'missing')
  for (const bad of [undefined, '', 'sha256:123', digest + '0', 'x' + digest]) assert.equal(verdict(visual, [pass(visual, { digest: bad })]), 'unknown')
  assert.equal(verdict(visual, [pass(visual, { digest: undefined, result: 'failure' })]), 'failed')
})

test('unread pages and results without a verdict stay unknown', () => {
  for (const evidence of [[pass(tests)], [pass(tests, { result: 'failure' })], []])
    assert.equal(verdict(tests, evidence, { checksComplete: false }), 'unknown')
  for (const result of ['skipped', 'timed_out', 'neutral', 'passed', '']) assert.equal(verdict(tests, [pass(tests, { result })]), 'unknown')
})

test('conflicting records and an ambiguous request give no partial verdict', () => {
  const invalid = (more: Partial<Input>) => assert.equal(verify({ ...input, evidence: [pass(tests)], ...more }), 'invalidEvidence', JSON.stringify(more))
  for (const more of [{ result: 'failure' }, { sha: A }, { order: 2 }, { digest }, { pr: 9 }, { scopeHash: 's0' }, { policyRev: 'p0' }, { checkRef: 'c' }])
    invalid({ evidence: [pass(tests), pass(tests, more)] })
  invalid({ evidence: [pass(tests, { attempt: ' ' })] })
  for (const more of [{ repo: '' }, { scopeHash: '' }, { policyRev: ' ' }, { pr: NaN }, { head: 'main' }, { head: B + '0' }, { required: [] }, { required: [tests, tests] }]) invalid(more)
  for (const more of [{ id: '' }, { kind: '' }, { context: '' }, { producer: '' }, { checkRef: '' }, { scope: 'branch' as 'pr' }]) invalid({ required: [{ ...tests, ...more }] })
  // The same attempt name from another producer or repository is a different record.
  assert.equal(verdict(tests, [pass(tests), pass(tests, { producer: 'other', result: 'failure' }), pass(tests, { repo: 'team/fork', result: 'failure' })]), 'satisfied')
})
